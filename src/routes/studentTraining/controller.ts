import { debugLog } from "../../utils/logger";
import { and, asc, eq, gte, isNotNull, isNull, or, sql } from "drizzle-orm";
import { Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { db } from "../../db/connection";
import {
  studentTrainingFeedbackSchema,
  upcomingTrainingsQuerySchema,
} from "./validation";
import { academySkillOf, withAcademySkill } from "../../utils/courseCategories";
import { academySkillCondition } from "../../utils/academySkillFilter";
import { createValidationError } from "../../utils/validation";
import { INVALID_SESSION_MSG } from "../../utils/constants";
import {
  trainingEnrolmentTable,
  trainingRatingTable,
  trainingTable,
  transactionTable,
} from "../../db/schema";
import { nanoid } from "nanoid";
import { reportServerError } from "../../utils/reportError";

export const getTrainings: RequestHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const studentAuth = req.auth?.["STUDENT"];
    const trainings = await db.query.trainingTable.findMany({
      with: {
        instructor: {
          columns: {
            firstName: true,
            lastName: true,
          },
        },
        enrolments: {
          where(fields, operators) {
            return studentAuth
              ? operators.eq(fields.userId, studentAuth?.id)
              : sql`false`;
          },
          with: {
            transactions: {
              columns: {
                amount: true,
                status: true,
              },
            },
          },
        },
      },
      where(fields, operators) {
        return operators.isNotNull(fields.approvedBy);
      },
      orderBy(fields, operators) {
        return operators.desc(fields.startDate);
      },
      columns: {
        id: true,
        title: true,
        coverImg: true,
        startDate: true,
        endDate: true,
        description: true,
        location: true,
        cost: true,
        type: true,
        courseType: true,
        createdAt: true,
        category: true,
      },
    });
    res.json({ data: trainings.map(withAcademySkill) });
  } catch (error) {
    debugLog("🚀 ~ getTrainings ~ error:", error);
    reportServerError(error, "getTrainings");
    res.status(500).json({
      error: "Server error in fetching training details",
    });
  }
};

/**
 * Upcoming Our Academy courses for the home page: approved, a valid
 * Industry Skills / Professional Skills / Finishing School pair, and not yet
 * ended. Each row carries its programme as academySkill.
 */
export const getUpcomingTrainings: RequestHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const query = upcomingTrainingsQuerySchema.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({
        errors: createValidationError(query),
      });
      return;
    }
    const { skill, limit } = query.data;
    const studentAuth = req.auth?.["STUDENT"];
    const now = new Date();
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);

    const trainings = await db.query.trainingTable.findMany({
      with: {
        instructor: {
          columns: {
            firstName: true,
            lastName: true,
            institutionName: true,
          },
        },
        enrolments: {
          where(fields, operators) {
            return studentAuth
              ? operators.eq(fields.userId, studentAuth?.id)
              : sql`false`;
          },
          with: {
            transactions: {
              columns: {
                amount: true,
                status: true,
              },
            },
          },
        },
      },
      where: and(
        isNotNull(trainingTable.approvedBy),
        academySkillCondition(skill),
        or(
          gte(trainingTable.endDate, now),
          and(
            isNull(trainingTable.endDate),
            gte(trainingTable.startDate, startOfToday),
          ),
        ),
      ),
      orderBy: [asc(trainingTable.startDate), asc(trainingTable.title)],
      limit,
      columns: {
        id: true,
        title: true,
        coverImg: true,
        startDate: true,
        endDate: true,
        description: true,
        location: true,
        cost: true,
        type: true,
        courseType: true,
        createdAt: true,
        category: true,
      },
    });
    res.json({ data: trainings.map(withAcademySkill) });
  } catch (error) {
    debugLog("🚀 ~ getUpcomingTrainings ~ error:", error);
    reportServerError(error, "getUpcomingTrainings");
    res.status(500).json({
      error: "Server error in fetching training details",
    });
  }
};

export const getskillDevelopments: RequestHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const studentAuth = req.auth?.["STUDENT"];
    const trainings = await db.query.trainingTable.findMany({
      with: {
        instructor: {
          columns: {
            firstName: true,
            lastName: true,
          },
        },
        enrolments: {
          where(fields, operators) {
            return studentAuth
              ? operators.eq(fields.userId, studentAuth?.id)
              : sql`false`;
          },
          with: {
            transactions: {
              columns: {
                amount: true,
                status: true,
              },
            },
          },
        },
      },
      where(fields, operators) {
        return operators.and(
          operators.eq(fields.courseType, "Skill Development"),
          operators.isNotNull(fields.approvedBy),
          operators.gte(fields.endDate, new Date()) 
        );
      },
      orderBy(fields, operators) {
        return operators.desc(fields.startDate);
      },
      columns: {
        id: true,
        title: true,
        coverImg: true,
        startDate: true,
        endDate: true,
        description: true,
        whoIsItFor:true,
        whatYouWillLearn:true,
        location: true,
        cost: true,
        type: true,
        courseType:true,
        createdAt: true,
        category: true,
      },
    });
    res.json({ data: trainings.map(withAcademySkill) });
  } catch (error) {
    debugLog("🚀 ~ getTrainings ~ error:", error);
    reportServerError(error, "getskillDevelopments");
    res.status(500).json({
      error: "Server error in fetching training details",
    });
  }
};


export const getFinishingSchools: RequestHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const studentAuth = req.auth?.["STUDENT"];
    const trainings = await db.query.trainingTable.findMany({
      with: {
        instructor: {
          columns: {
            firstName: true,
            lastName: true,
          },
        },
        enrolments: {
          where(fields, operators) {
            return studentAuth
              ? operators.eq(fields.userId, studentAuth?.id)
              : sql`false`;
          },
          with: {
            transactions: {
              columns: {
                amount: true,
                status: true,
              },
            },
          },
        },
      },
      where(fields, operators) {
        return operators.and(
          operators.eq(fields.courseType, "Finishing School"),
          operators.isNotNull(fields.approvedBy)
        )
       
      },
      orderBy(fields, operators) {
        return operators.desc(fields.startDate);
      },
      columns: {
        id: true,
        title: true,
        coverImg: true,
        startDate: true,
        endDate: true,
        description: true,
        location: true,
        courseType: true,
        whoIsItFor:true,
        whatYouWillLearn:true,
        cost: true,
        type: true,
        createdAt: true,
        category: true,
      },
    });
    res.json({ data: trainings.map(withAcademySkill) });
  } catch (error) {
    debugLog("🚀 ~ getTrainings ~ error:", error);
    reportServerError(error, "getFinishingSchools");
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
    const studentAuth = req.auth?.["STUDENT"];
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
          },
        },
        lessons: true,
        enrolments: {
          where(fields, operators) {
            return operators.and(
              operators.eq(fields.trainingId, trainingId.data),
              studentAuth
                ? operators.eq(fields.userId, studentAuth?.id)
                : sql`false`,
            );
          },
          limit: 1,
          with: {
            transactions: {
              columns: {
                amount: true,
                status: true,
                txnNo: true,
              },
            },
          },
        },
        ratings: {
          columns: {
            rating: true,
            feedback: true,
            completedOn: true,
          },
          where(fields, operators) {
            return studentAuth
              ? operators.eq(fields.userId, studentAuth.id)
              : sql`false`;
          },
        },
      },
      where(fields, operators) {
        return operators.eq(fields.id, trainingId.data);
      },
    });

    if (!training) {
      res.status(404).json({
        error: "Could not find such course!",
      });
      return;
    }

    /**
     * Enrolled means any successful payment for this course. Comparing the
     * amount with the course's current price meant a later price change took
     * the joining link and lessons away from students who had already paid.
     */
    const isEnrolled =
      training?.enrolments?.[0]?.transactions?.some(
        (transaction) => transaction.status === "success",
      ) ?? false;

    /**
     * Unapproved, rejected or sent-back-for-re-approval courses are not public.
     * Students already enrolled keep their access, so editing a course (which
     * can clear its approval) never locks out people who have paid.
     */
    if ((!training.approvedBy || training.rejectedAt) && !isEnrolled) {
      res.status(404).json({
        error: "Could not find such course!",
      });
      return;
    }

    // Create response object with proper fields
    const responseData = {
      id: training.id,
      title: training.title,
      coverImg: training.coverImg,
      startDate: training.startDate,
      endDate: training.endDate,
      description: training.description,
      location: training.location,
      cost: training.cost,
      createdAt: training.createdAt,
      type: training.type,
      courseType: training.courseType,
      whoIsItFor: training.whoIsItFor,
      whatYouWillLearn: training.whatYouWillLearn,
      category: training.category,
      academySkill: academySkillOf(training),
      instructor: training.instructor,
      enrolments: training.enrolments,
      ratings: training.ratings,
      isEnrolled,
      displayFeedback: training?.endDate
        ? new Date(training?.endDate) < new Date()
          ? true
          : false
        : false,
      /**
       * Enrolled callers only.
       *
       * `isEnrolled` was computed here but never consulted, so the joining
       * link and the lesson bodies went out to every caller - and this route
       * is deliberately reachable without a token
       * (requireAuthToken("STUDENT", false)), which meant the meeting link for
       * a paid course was readable by anyone who knew the training id.
       */
      ...(isEnrolled && training.link ? { link: training.link } : {}),
      lessons: isEnrolled ? training.lessons : [],
    };
    res.json({
      data: responseData,
    });
  } catch (error) {
    debugLog("🚀 ~ getTraining ~ error:", error);
    reportServerError(error, "getTraining");
    res.status(500).json({
      error: "Server error in fetching training details",
    });
  }
};

export const captureFeedback: RequestHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const { trainingId: trainingIdUnsafe } = req.params;
    const trainingId = z.string().uuid().safeParse(trainingIdUnsafe);
    if (!trainingId.success) {
      res.status(400).json({
        error: "Invalid training ID",
      });
      return;
    }
    const studentAuth = req.auth?.["STUDENT"];
    if (!studentAuth) {
      res.status(401).json({
        error: INVALID_SESSION_MSG,
      });
      return;
    }
    const feedbackParsed = studentTrainingFeedbackSchema.safeParse(req.body);
    if (!feedbackParsed.success) {
      res.status(400).json(createValidationError(feedbackParsed));
      return;
    }

    /**
     * Only students who actually took the course may rate it.
     *
     * Enrolment was never checked here, so any signed-in account could post
     * ratings for any training, as many times as it liked. That is not only
     * review inflation: generateCertificates decides who is certifiable by
     * looking for a row in this exact table, so an unenrolled caller could
     * satisfy the feedback gate on someone else's course.
     */
    const enrolment = await db.query.trainingEnrolmentTable.findFirst({
      where: (fields, operators) =>
        operators.and(
          operators.eq(fields.trainingId, trainingId.data),
          operators.eq(fields.userId, studentAuth.id),
        ),
      columns: { id: true },
    });

    if (!enrolment) {
      res.status(403).json({
        error: "Only students enrolled in this training can leave feedback.",
      });
      return;
    }

    // One rating per student per training: a second submission updates the
    // first rather than stacking another row.
    const existingRating = await db.query.trainingRatingTable.findFirst({
      where: (fields, operators) =>
        operators.and(
          operators.eq(fields.trainingId, trainingId.data),
          operators.eq(fields.userId, studentAuth.id),
        ),
      columns: { id: true },
    });

    if (existingRating) {
      await db
        .update(trainingRatingTable)
        .set({
          rating: feedbackParsed.data.rating,
          feedback: feedbackParsed.data.feedback,
          completedOn: new Date(),
        })
        .where(eq(trainingRatingTable.id, existingRating.id));
      res.json({ message: "Feedback was updated successfully!" });
      return;
    }

    await db.insert(trainingRatingTable).values({
      rating: feedbackParsed.data.rating,
      feedback: feedbackParsed.data.feedback,
      userId: studentAuth.id,
      trainingId: trainingId.data,
      completedOn: new Date(),
    });
    res.json({ message: "Feedback was shared successfully!" });
  } catch (error) {
    debugLog("🚀 ~ captureFeedback ~ error:", error);
    reportServerError(error, "captureFeedback");
    res.status(500).json({
      error: "Server error in saving feedback",
    });
  }
};

/**
 * Enrols the signed-in student in a zero-cost training.
 *
 * The frontend has always called this endpoint for free courses, but it did
 * not exist - every attempt fell through to the catch-all 404 and surfaced as
 * "Failed to enroll", so free courses could not be taken at all.
 *
 * Whether a course is free is decided here from the stored cost, never from
 * the client: the paid path must stay reachable only through /payments.
 */
export const enrolFreeTraining: RequestHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const studentAuth = req.auth?.["STUDENT"];
    if (!studentAuth) {
      res.status(401).json({ error: INVALID_SESSION_MSG });
      return;
    }

    const trainingId = z.string().uuid().safeParse(req.params.trainingId);
    if (!trainingId.success) {
      res.status(400).json({ error: "Invalid training ID" });
      return;
    }

    const [alreadyEnrolled, training] = await Promise.all([
      db.query.trainingEnrolmentTable.findFirst({
        where: (fields, operators) =>
          operators.and(
            operators.eq(fields.trainingId, trainingId.data),
            operators.eq(fields.userId, studentAuth.id),
          ),
        with: { transactions: { columns: { status: true } } },
      }),
      db.query.trainingTable.findFirst({
        where: (fields, operators) => operators.eq(fields.id, trainingId.data),
        columns: {
          id: true,
          cost: true,
          startDate: true,
          endDate: true,
          approvedBy: true,
          rejectedAt: true,
        },
      }),
    ]);

    // Only approved courses can be joined, the same rule as /payments/create.
    if (!training || !training.approvedBy || training.rejectedAt) {
      res.status(404).json({ error: "Could not find the training" });
      return;
    }

    // A paid course must not be obtainable through the free path.
    if (Number(training.cost ?? 0) !== 0) {
      res.status(400).json({
        error: "This training is not free. Complete the payment to enroll.",
      });
      return;
    }

    if (
      new Date(training.startDate!) < new Date() ||
      new Date(training.endDate!) < new Date()
    ) {
      res.status(400).json({
        error: "Could not enroll because training has already started",
      });
      return;
    }

    if (
      alreadyEnrolled?.transactions.some((txn) => txn.status === "success")
    ) {
      res.status(400).json({ error: "Already enrolled in the training" });
      return;
    }

    await db.transaction(async (tx) => {
      const [enrolment] = await tx
        .insert(trainingEnrolmentTable)
        .values({
          trainingId: trainingId.data,
          userId: studentAuth.id,
        })
        .onConflictDoUpdate({
          target: [
            trainingEnrolmentTable.userId,
            trainingEnrolmentTable.trainingId,
          ],
          set: {
            userId: trainingEnrolmentTable.userId,
            trainingId: trainingEnrolmentTable.trainingId,
          },
        })
        .returning();

      /**
       * The UI treats a student as enrolled only when a successful
       * transaction exists, so a free enrolment still needs one. The FREE-
       * prefix on the order id (there is no gateway order behind it) is what
       * lets revenue queries exclude these rows.
       */
      await tx.insert(transactionTable).values({
        amount: "0",
        orderId: "FREE-" + nanoid(21),
        status: "success",
        enrolmentId: enrolment.id,
      });
    });

    res.json({ data: { message: "Enrolled successfully" } });
  } catch (error) {
    debugLog("🚀 ~ enrolFreeTraining ~ error:", error);
    reportServerError(error, "enrolFreeTraining");
    res.status(500).json({ error: "Server error in enrolling" });
  }
};
