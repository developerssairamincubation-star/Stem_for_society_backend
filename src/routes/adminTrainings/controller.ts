import { debugLog } from "../../utils/logger";
import { Request, RequestHandler, Response } from "express";
import { INVALID_SESSION_MSG } from "../../utils/constants";
import { db } from "../../db/connection";
import { z } from "zod";
import { createValidationError } from "../../utils/validation";
import { trainingTable } from "../../db/schema";
import { and, eq, isNotNull, isNull, SQL } from "drizzle-orm";
import {
  adminTrainingsQuerySchema,
  approveTrainingSchema,
  trainingCategorySchema,
} from "./validation";
import { sendTrainingCancellationNotice } from "../email/controller";
import { reportServerError } from "../../utils/reportError";
import { withApprovalStatus } from "../../utils/approvalStatus";
import { withAcademySkill } from "../../utils/courseCategories";
import { academySkillCondition } from "../../utils/academySkillFilter";

export const getTrainings: RequestHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const partnerAuth = req.auth["ADMIN"];
    if (!partnerAuth) {
      res.status(401).json({
        error: INVALID_SESSION_MSG,
      });
      return;
    }
    const query = adminTrainingsQuerySchema.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({
        errors: createValidationError(query),
      });
      return;
    }
    const { courseType, category, approvalStatus, skill } = query.data;
    const conditions: SQL[] = [];
    if (courseType) conditions.push(eq(trainingTable.courseType, courseType));
    if (category) conditions.push(eq(trainingTable.category, category));
    if (skill) conditions.push(academySkillCondition(skill));
    if (approvalStatus === "approved") {
      conditions.push(isNotNull(trainingTable.approvedBy));
    } else if (approvalStatus === "rejected") {
      conditions.push(
        isNull(trainingTable.approvedBy),
        isNotNull(trainingTable.rejectedAt),
      );
    } else if (approvalStatus === "pending") {
      conditions.push(
        isNull(trainingTable.approvedBy),
        isNull(trainingTable.rejectedAt),
      );
    }

    const trainings = await db.query.trainingTable.findMany({
      where: conditions.length ? and(...conditions) : undefined,
      with: {
        instructor: {
          columns: {
            firstName: true,
            lastName: true,
            institutionName: true,
            mobile: true,
            email: true,
          },
          with: {
            address: true,
          },
        },
        enrolments: {
          columns: {
            id: true,
          },
        },
      },
      orderBy(fields, operators) {
        return operators.desc(fields.createdAt);
      },
    });

    res.json({
      data: trainings.map((t) => withAcademySkill(withApprovalStatus(t))),
    });
  } catch (error) {
    debugLog("🚀 ~ getTrainings ~ error:", error);
    reportServerError(error, "getTrainings");
    res.status(500).json({
      error: "Server error in fetching training details",
    });
  }
};

export const getTraining: RequestHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const adminAuth = req.auth["ADMIN"];
    if (!adminAuth) {
      res.status(401).json({
        error: INVALID_SESSION_MSG,
      });
      return;
    }
    const { trainingId: trainingIdUnsafe } = req.params;
    const trainingId = z.string().uuid().safeParse(trainingIdUnsafe);
    if (!trainingId.success) {
      res.status(400).json({
        error: "Invalid training ID",
      });
      return;
    }

    const training = await db.query.trainingTable.findFirst({
      with: {
        instructor: {
          columns: {
            firstName: true,
            lastName: true,
            institutionName: true,
            mobile: true,
            email: true,
          },
          with: {
            address: true,
          },
        },
        lessons: true,
        ratings: true,
        enrolments: {
          columns: {
            id: true,
            completedOn: true,
            createdAt: true,
            certificate: true,
            paidOn: true,
          },
          with: {
            user: {
              columns: {
                firstName: true,
                lastName: true,
                mobile: true,
                email: true,
                id: true,
              },
            },
          },
        },
      },
      where(fields, operators) {
        return operators.eq(fields.id, trainingId.data);
      },
    });
    res.json({
      data: training ? withAcademySkill(withApprovalStatus(training)) : {},
    });
  } catch (error) {
    debugLog("🚀 ~ getTrainings ~ error:", error);
    reportServerError(error, "getTraining");
    res.status(500).json({
      error: "Server error in fetching training details",
    });
  }
};

export const approveTraining: RequestHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const adminAuth = req.auth["ADMIN"];
    if (!adminAuth) {
      res.status(401).json({
        error: INVALID_SESSION_MSG,
      });
      return;
    }
    const { trainingId: trainingIdUnsafe } = req.params;
    const trainingId = z.string().uuid().safeParse(trainingIdUnsafe);
    if (!trainingId.success) {
      res.status(400).json({
        error: "Invalid training ID",
      });
      return;
    }
    const decision = approveTrainingSchema.safeParse(req.body);
    if (!decision.success) {
      res.status(400).json({
        errors: createValidationError(decision),
      });
      return;
    }
    const existing = await db.query.trainingTable.findFirst({
      columns: { id: true },
      where(fields, operators) {
        return operators.eq(fields.id, trainingId.data);
      },
    });
    if (!existing) {
      res.status(404).json({
        error: "Training not found",
      });
      return;
    }
    if (decision.data.decision === "approve") {
      await db
        .update(trainingTable)
        .set({
          startDate: decision.data.startDate,
          endDate: decision.data.endDate,
          approvedBy: adminAuth.id,
          cut: decision.data.cut,
          rejectedAt: null,
          rejectedBy: null,
          rejectionReason: null,
        })
        .where(eq(trainingTable.id, trainingId.data));
    } else if (decision.data.decision === "deny") {
      /**
       * Rejected is its own state (same pattern as blog): approvedBy cleared,
       * rejectedAt/rejectedBy/rejectionReason set. Denying a pending course
       * works the same way.
       *
       * Paid students are told the course is cancelled only when this deny
       * takes an approved course down. The first update only matches a row
       * that is approved right now, so a repeated deny (or a deny racing
       * another) cannot email the same students twice.
       */
      const rejection = {
        approvedBy: null,
        rejectedAt: new Date(),
        rejectedBy: adminAuth.id,
        rejectionReason: decision.data.reason || null,
      };
      const unapproved = await db
        .update(trainingTable)
        .set(rejection)
        .where(
          and(
            eq(trainingTable.id, trainingId.data),
            isNotNull(trainingTable.approvedBy),
          ),
        )
        .returning({ id: trainingTable.id });
      const wasApproved = unapproved.length > 0;
      if (!wasApproved) {
        await db
          .update(trainingTable)
          .set(rejection)
          .where(eq(trainingTable.id, trainingId.data));
      }

      if (wasApproved) {
        await notifyPaidStudentsOfCancellation(trainingId.data);
      }
    }
    res.json({
      message:
        decision.data.decision === "approve"
          ? "Training is approved!"
          : "Training approval was rejected ",
    });
  } catch (error) {
    debugLog("🚀 ~ approveTraining ~ error:", error);
    reportServerError(error, "approveTraining");
    res.status(500).json({
      error: "Server error in approving training",
    });
  }
};

/**
 * Emails every paid student of a course that it has been cancelled. Failures
 * are reported but never fail the decision that triggered it.
 */
async function notifyPaidStudentsOfCancellation(trainingId: string) {
  try {
    const trainingForNotice = await db.query.trainingTable.findFirst({
      columns: {
        title: true,
        startDate: true,
      },
      with: {
        enrolments: {
          columns: {
            id: true,
          },
          with: {
            user: {
              columns: {
                firstName: true,
                lastName: true,
                email: true,
              },
            },
            transactions: {
              columns: {
                status: true,
              },
            },
          },
        },
      },
      where(fields, operators) {
        return operators.eq(fields.id, trainingId);
      },
    });

    if (trainingForNotice?.enrolments?.length) {
      const paidRecipients = new Map<string, { name: string | null }>();

      for (const enrolment of trainingForNotice.enrolments) {
        const hasPaid = enrolment.transactions?.some(
          (txn) => txn.status === "success",
        );
        const userEmail = enrolment.user?.email;

        if (!hasPaid || !userEmail) {
          continue;
        }

        const fullName =
          `${enrolment.user?.firstName ?? ""} ${enrolment.user?.lastName ?? ""}`.trim();
        paidRecipients.set(userEmail, { name: fullName || null });
      }

      if (paidRecipients.size > 0) {
        await Promise.all(
          Array.from(paidRecipients.entries()).map(([email, meta]) =>
            sendTrainingCancellationNotice({
              userEmail: email,
              userName: meta.name,
              courseName: trainingForNotice.title || "Training",
              startDate: trainingForNotice.startDate,
            }),
          ),
        );
        debugLog("🚀 ~ approveTraining ~ cancellation email sent:", {
          trainingId,
          recipients: paidRecipients.size,
        });
      }
    }
  } catch (noticeError) {
    // describeError-based: never the raw error, which can carry addresses.
    reportServerError(noticeError, "approveTraining.cancellationNotice");
  }
}

export const updateTrainingCategory: RequestHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const adminAuth = req.auth["ADMIN"];
    if (!adminAuth) {
      res.status(401).json({
        error: INVALID_SESSION_MSG,
      });
      return;
    }
    const { trainingId: trainingIdUnsafe } = req.params;
    const trainingId = z.string().uuid().safeParse(trainingIdUnsafe);
    if (!trainingId.success) {
      res.status(400).json({
        error: "Invalid training ID",
      });
      return;
    }
    const body = trainingCategorySchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({
        errors: createValidationError(body),
      });
      return;
    }
    // Placement only: approval state is left exactly as it was.
    const [updated] = await db
      .update(trainingTable)
      .set({
        courseType: body.data.courseType,
        category: body.data.category,
      })
      .where(eq(trainingTable.id, trainingId.data))
      .returning({
        id: trainingTable.id,
        courseType: trainingTable.courseType,
        category: trainingTable.category,
      });
    if (!updated) {
      res.status(404).json({
        error: "Training not found",
      });
      return;
    }
    debugLog("🚀 ~ updateTrainingCategory ~ updated:", {
      trainingId: updated.id,
      adminId: adminAuth.id,
    });
    res.json({ message: "Category updated", data: updated });
  } catch (error) {
    debugLog("🚀 ~ updateTrainingCategory ~ error:", error);
    reportServerError(error, "updateTrainingCategory");
    res.status(500).json({
      error: "Server error in updating training category",
    });
  }
};
