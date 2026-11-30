import { debugLog } from "../../utils/logger";
import { Request, RequestHandler, Response } from "express";
import { db } from "../../db/connection";
import {
  changesApprovedTerms,
  courseCategoryError,
  newCourseFormSchema,
  updateCourseFormSchema,
} from "./validation";
import { withApprovalStatus } from "../../utils/approvalStatus";
import { withAcademySkill } from "../../utils/courseCategories";
import { courseReapprovalOnEdit } from "../../utils/flags";
import { createValidationError } from "../../utils/validation";
import { trainingLessonTable, trainingTable } from "../../db/schema";
import { INVALID_SESSION_MSG } from "../../utils/constants";
import { z } from "zod";
import { supabase, SUPABASE_PROJECT_URL } from "../../supabase";
import { nanoid } from "nanoid";
import { trainingEnrolmentTable } from "../../db/schema";
import { eq } from "drizzle-orm";
import { generateCertificate } from "../../utils/pdf";
import {
  reportServerError,
  wrapReturnedError,
} from "../../utils/reportError";

// Add this helper function at the top of the file
const formatDateToString = (date: Date | null): string => {
  if (!date) return new Date().toISOString();
  return date instanceof Date ? date.toISOString() : new Date(date).toISOString();
};

export const getTrainings: RequestHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const partnerAuth = req.auth["PARTNER"];
    if (!partnerAuth) {
      res.status(401).json({
        error: INVALID_SESSION_MSG,
      });
      return;
    }
    const trainings = await db.query.trainingTable.findMany({
      with: {
        instructor: {
          columns: {
            firstName: true,
            lastName: true,
          },
        },
        enrolments: {
          columns: {
            id: true,
          },
        },
      },
      where(fields, operators) {
        return operators.eq(fields.createdBy, partnerAuth.id);
      },
      orderBy(fields, operators) {
        return operators.desc(fields.updatedAt);
      },
    });
    // Every existing field, plus approvalStatus and academySkill (null for a
    // legacy pair). rejectionReason and rejectedAt are columns, so they are
    // already on each row.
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
    const partnerAuth = req.auth["PARTNER"];
    if (!partnerAuth) {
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
        enrolments: {
          columns: {
            id: true,
            paidOn: true,
            certificate: true,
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
        lessons: true,
        ratings: {
          columns: {
            feedback: true,
            rating: true,
            userId: true,
          },
        },
      },
      where(fields, operators) {
        return operators.and(
          operators.eq(fields.createdBy, partnerAuth.id),
          operators.eq(fields.id, trainingId.data),
        );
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

export const createTraining: RequestHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const partnerAuth = req.auth["PARTNER"];
    if (!partnerAuth) {
      res.status(401).json({
        error: INVALID_SESSION_MSG,
      });
      return;
    }
    const rawData = req.body;

    const courseCreationParsed = newCourseFormSchema.safeParse({
      ...rawData,
      cost: Number(rawData.cost),
      cover:
        !req.file || !req.file.buffer
          ? null
          : new File([new Uint8Array(req.file!.buffer)], req.file!.filename, {
              type: req.file!.mimetype,
            }),
    });

    if (!courseCreationParsed.success) {
      res.status(400).json({
        errors: createValidationError(courseCreationParsed),
      });
      return;
    }

    const instructor = await db.query.instructorTable.findFirst({
      where(fields, ops) {
        return ops.and(
          ops.eq(fields.id, partnerAuth.id),
          ops.isNotNull(fields.approvedBy),
        );
      },
    });

    if (!instructor) {
      res.status(403).json({
        error: "You have not been approved and cannot create course yet!",
      });
      return;
    }

    const { data } = courseCreationParsed;
    
    let coverImageURL = null;
    if (data.cover) {
      const { data: uploadResult, error } = await supabase.storage
        .from("s4s-media")
        // A fresh path per upload. Naming the file after the course title (with
        // upsert) let one partner overwrite another's cover by reusing a title
        // that slugifies the same - every non-Latin title slugified to "".
        .upload(`public/photos/${partnerAuth.id}/${nanoid()}.jpg`, data.cover, {
          upsert: false,
        });

      if (error) {
        debugLog("🚀 ~ createTraining ~ supabase upload error:", error);
        reportServerError(wrapReturnedError(error, "Cover upload failed"), "createTraining");
        res.status(500).json({
          error: "Server error in uploading file!",
        });
        return;
      }
      coverImageURL = SUPABASE_PROJECT_URL + "/storage/v1/object/public/" + uploadResult.fullPath;
    }

    await db.transaction(async (tx) => {
      const [training] = await tx
        .insert(trainingTable)
        .values({
          title: data.title,
          cost: data.cost.toFixed(2),
          createdBy: partnerAuth.id,
          description: data.description,
          endDate: data.endDate,
          startDate: data.startDate,
          location: data.location || null,
          type: data.type,
          link: data.trainingLink || null,
          courseType: data.course_type,
          whoIsItFor: data.whoIsItFor,
          whatYouWillLearn: data.whatYouWillLearn,
          coverImg: coverImageURL,
          category: data.category,
        })
        .returning();

      // if (data.type !== "OFFLINE" && data.lessons && data.lessons.length > 0) {
      //   await tx.insert(trainingLessonTable).values(
      //     data.lessons.map((lesson, index) => {
      //       const currDate = new Date(data.startDate);
      //       currDate.setDate(currDate.getDate() + index);
            
      //       return {
      //         type: lesson.type,
      //         title: lesson.title,
      //         content: lesson.type === "ONLINE" ? lesson.content : undefined,
      //         video: lesson.type === "ONLINE" ? lesson.video : undefined,
      //         location: lesson.type === "OFFLINE" ? lesson.location : undefined,
      //         trainingId: training.id,
      //         lastDate: currDate,
      //       };
      //     }),
      //   );
      // }
    });
    
    res.json({ message: "Course module created successfully!" });
  } catch (error) {
    debugLog("🚀 ~ createTraining ~ error:", error);
    reportServerError(error, "createTraining");
    res.status(500).json({
      error: "Server error in creating training course",
    });
  }
};

export const updateTraining: RequestHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const partnerAuth = req.auth["PARTNER"];
    if (!partnerAuth) {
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

    const rawData = req.body;
    const updateParsed = updateCourseFormSchema.safeParse({
      ...rawData,
      cost: rawData.cost ? Number(rawData.cost) : undefined,
      cover:
        !req.file || !req.file.buffer
          ? null
          : new File([new Uint8Array(req.file!.buffer)], req.file!.filename, {
              type: req.file!.mimetype,
            }),
    });

    if (!updateParsed.success) {
      res.status(400).json({
        errors: createValidationError(updateParsed),
      });
      return;
    }

    const existingTraining = await db.query.trainingTable.findFirst({
      where(fields, operators) {
        return operators.and(
          operators.eq(fields.createdBy, partnerAuth.id),
          operators.eq(fields.id, trainingId.data),
        );
      },
    });

    if (!existingTraining) {
      res.status(404).json({
        error: "Training not found or you don't have permission to edit it",
      });
      return;
    }

    const { data } = updateParsed;

    // One half of the pair sent: check it against the stored other half.
    // (Both halves sent were checked by the schema.)
    const categoryError = courseCategoryError(
      { courseType: data.course_type, category: data.category },
      { courseType: existingTraining.courseType, category: existingTraining.category },
    );
    if (categoryError) {
      res.status(400).json({
        errors: [{ path: "category", message: categoryError }],
      });
      return;
    }

    /**
     * An approved course whose price, dates, title or course type change goes
     * back to the admin queue, so students never see terms nobody reviewed.
     * Enrolments and payments are untouched. COURSE_REAPPROVAL_ON_EDIT=false
     * restores the old behaviour (edits keep the approval).
     */
    const requiresReapproval =
      courseReapprovalOnEdit() &&
      Boolean(existingTraining.approvedBy) &&
      changesApprovedTerms(existingTraining, data);

    let coverImageURL = existingTraining.coverImg;

    if (data.cover) {
      const { data: uploadResult, error } = await supabase.storage
        .from("s4s-media")
        // See createTraining: never a title-derived, overwritable path.
        .upload(`public/photos/${partnerAuth.id}/${nanoid()}.jpg`, data.cover, {
          upsert: false,
        });

      if (error) {
        debugLog("🚀 ~ updateTraining ~ supabase upload error:", error);
        reportServerError(wrapReturnedError(error, "Cover upload failed"), "updateTraining");
        res.status(500).json({
          error: "Server error in uploading profile file!",
        });
        return;
      }
      coverImageURL = SUPABASE_PROJECT_URL + "/storage/v1/object/public/" + uploadResult.fullPath;
    }

    await db
      .update(trainingTable)
      .set({
        title: data.title,
        cost: data.cost ? data.cost.toFixed(2) : undefined,
        description: data.description,
        endDate: data.endDate,
        startDate: data.startDate,
        location: data.location,
        type: data.type,
        // Absent leaves the stored link; "" (or null) clears it.
        link: data.trainingLink === undefined ? undefined : data.trainingLink || null,
        courseType: data.course_type,
        whoIsItFor: data.whoIsItFor,
        whatYouWillLearn: data.whatYouWillLearn,
        coverImg: coverImageURL,
        category: data.category,
        ...(requiresReapproval ? { approvedBy: null } : {}),
        updatedAt: new Date(),
      })
      .where(eq(trainingTable.id, trainingId.data));

    if (requiresReapproval) {
      debugLog(`[training] ${trainingId.data} sent back for approval after edit`);
    }

    res.json({
      message: requiresReapproval
        ? "Training updated successfully! The changes need admin approval before the course is listed again."
        : "Training updated successfully!",
      requiresReapproval,
    });
  } catch (error) {
    debugLog("🚀 ~ updateTraining ~ error:", error);
    reportServerError(error, "updateTraining");
    res.status(500).json({
      error: "Server error in updating training",
    });
  }
};

export const deleteTraining: RequestHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const partnerAuth = req.auth["PARTNER"];
    if (!partnerAuth) {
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

    const existingTraining = await db.query.trainingTable.findFirst({
      where(fields, operators) {
        return operators.and(
          operators.eq(fields.createdBy, partnerAuth.id),
          operators.eq(fields.id, trainingId.data),
        );
      },
    });

    if (!existingTraining) {
      res.status(404).json({
        error: "Training not found or you don't have permission to delete it",
      });
      return;
    }

    // Check for enrolments
    const enrolments = await db.query.trainingEnrolmentTable.findFirst({
      where(fields, operators) {
        return operators.eq(fields.trainingId, trainingId.data);
      },
    });

    if (enrolments) {
      res.status(400).json({
        error: "Cannot delete training with existing enrolments. Please contact admin for archiving.",
      });
      return;
    }

    await db.delete(trainingTable).where(eq(trainingTable.id, trainingId.data));

    res.json({ message: "Training deleted successfully!" });
  } catch (error) {
    debugLog("🚀 ~ deleteTraining ~ error:", error);
    reportServerError(error, "deleteTraining");
    res.status(500).json({
      error: "Server error in deleting training",
    });
  }
};


export const generateCertificates: RequestHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const partnerAuth = req.auth["PARTNER"];
    if (!partnerAuth) {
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
    /**
     * Accepts the original bare array of enrolment ids, or an object that also
     * says what to do about students who have not left feedback yet:
     *   "abort"   - refuse and report them (default, so old callers are safe)
     *   "include" - certify them anyway
     *   "skip"    - certify everyone else
     */
    const idList = z
      .array(z.string().uuid("Invalid IDs"))
      .min(1, "Atleast one enrolment need to be selected");
    const bodyParsed = z
      .union([
        idList.transform((enrolmentIds) => ({
          enrolmentIds,
          missingFeedback: "abort" as const,
        })),
        z.object({
          enrolmentIds: idList,
          missingFeedback: z.enum(["abort", "include", "skip"]).default("abort"),
        }),
      ])
      .safeParse(req.body);
    if (!bodyParsed.success) {
      res.status(400).json({ errors: createValidationError(bodyParsed) });
      return;
    }
    const enrolmentIdsParsed = { data: bodyParsed.data.enrolmentIds };
    const missingFeedbackMode = bodyParsed.data.missingFeedback;
    
    const trainingEnrolments = await db.query.trainingTable.findFirst({
      columns: {
        id: true,
        title: true,
        cost: true,       // decides whether payment is required
        startDate: true,  // Add these fields
        endDate: true,    // Add these fields
      },
      with: {
        enrolments: {
          columns: {
            id: true,
            paidOn: true,
            completedOn: true,
            certificate: true,
            userId: true,
          },
          with: {
            user: {
              columns: {
                firstName: true,
                lastName: true,
                mobile: true,
                email: true,
              },
            },
          },
          where(fields, operators) {
            return operators.inArray(fields.id, enrolmentIdsParsed.data);
          },
        },
        ratings: {
          columns: {
            feedback: true,
            rating: true,
            userId: true,
            completedOn: true,
          },
        },
        instructor: {
          columns: {
            firstName: true,
            lastName: true,
            logo: true, // Instructor logo URL
            digitalSign: true, // Digital signature URL
          },
        },
      },
      where(fields, operators) {
        return operators.and(
          operators.eq(fields.createdBy, partnerAuth.id),
          operators.eq(fields.id, trainingId.data),
        );
      },
    });
    
    if (!trainingEnrolments || !(trainingEnrolments.enrolments.length > 0)) {
      res.status(404).json({
        error: "Could not find such course or course has no enrolments!",
      });
      return;
    }
    
    const displayName = (enr: (typeof trainingEnrolments.enrolments)[number]) =>
      [enr.user?.firstName, enr.user?.lastName].filter(Boolean).join(" ").trim() ||
      enr.user?.email ||
      "an enrolled student";

    const hasFeedback = (enr: (typeof trainingEnrolments.enrolments)[number]) => {
      const ratingByUser = trainingEnrolments.ratings.find(
        (rat) => rat.userId === enr.userId,
      );
      return Boolean(ratingByUser?.feedback && ratingByUser.rating);
    };

    const summarise = (list: typeof trainingEnrolments.enrolments) => ({
      count: list.length,
      students: list.map((enr) => ({ enrolmentId: enr.id, name: displayName(enr) })),
    });

    /**
     * A paid course must actually be paid for before it is certified. A free
     * course has nothing to settle, and free enrolments never carry a paidOn
     * date, so requiring one there would block every legitimate free
     * certificate.
     */
    const isPaidCourse = Number(trainingEnrolments.cost ?? 0) > 0;
    const selected = trainingEnrolments.enrolments.filter((enr) => !enr.certificate);

    // Unpaid students are never certified, whatever the partner decides about
    // feedback - the money has not arrived.
    const unpaid = isPaidCourse ? selected.filter((enr) => !enr.paidOn) : [];
    const payable = selected.filter((enr) => !unpaid.includes(enr));
    const awaitingFeedback = payable.filter((enr) => !hasFeedback(enr));

    if (awaitingFeedback.length > 0 && missingFeedbackMode === "abort") {
      /**
       * 422, not 403: the partner is permitted, the selection just is not
       * certifiable as-is. The payload is machine-readable so the UI can offer
       * to include or skip these students instead of dead-ending.
       */
      res.status(422).json({
        code: "FEEDBACK_PENDING",
        error: `${awaitingFeedback.length} selected student(s) have not submitted a rating and feedback yet.`,
        pendingFeedback: summarise(awaitingFeedback),
        unpaidSkipped: summarise(unpaid),
      });
      return;
    }

    const certifiable =
      missingFeedbackMode === "include"
        ? payable
        : payable.filter((enr) => hasFeedback(enr));

    if (certifiable.length === 0) {
      res.status(422).json({
        code: "NOTHING_TO_CERTIFY",
        error: unpaid.length
          ? `No certificates could be issued: ${unpaid.length} selected student(s) have not completed payment for this paid course.`
          : "No certificates could be issued for the selected students.",
        unpaidSkipped: summarise(unpaid),
      });
      return;
    }

    // Already filtered above: no existing certificate, paid (when the course
    // costs money) and feedback handled per the partner's choice.
    const enrolmentsToProcess = certifiable;

    if (selected.length === 0) {
      res.status(400).json({
        error: "All selected students already have certificates generated!",
      });
      return;
    }

    console.log(`🚀 Generating ${enrolmentsToProcess.length} certificates directly...`);

    // First, update database to show "generating" status
    await Promise.all(
      enrolmentsToProcess.map(async (enr) => {
        await db
          .update(trainingEnrolmentTable)
          .set({ certificate: "generating" })
          .where(eq(trainingEnrolmentTable.id, enr.id));
      })
    );

    // Generate certificates directly (no Redis)
    const results = await Promise.allSettled(
      enrolmentsToProcess.map(async (enr) => {
        const certificateId = nanoid(30);
        // May be absent: "include" mode certifies students who never rated.
        const ratingByUser = trainingEnrolments.ratings.find(
          (rat) => rat.userId === enr.userId,
        );

        const certificateData = {
          name: enr.user?.firstName + " " + (enr.user?.lastName ?? ""),
          courseName: trainingEnrolments.title,
          completedOn: formatDateToString(
            ratingByUser?.completedOn ??
              enr.completedOn ??
              trainingEnrolments.endDate,
          ), // Convert Date to string
          certificateId,
          enrolmentId: enr.id,
          instructor:
            trainingEnrolments.instructor?.firstName +
            " " +
            (trainingEnrolments.instructor?.lastName ?? ""),
          startDate: formatDateToString(trainingEnrolments.startDate), // Convert Date to string
          endDate: formatDateToString(trainingEnrolments.endDate),     // Convert Date to string
          digitalSignUrl: trainingEnrolments.instructor?.digitalSign || null,
          logo : trainingEnrolments.instructor?.logo || null,
        };
        
        debugLog(`[cert]: generating for enrolment ${enr.id}`);

        // Call your existing generateCertificate function directly
        const success = await generateCertificate(certificateData);
        
        if (!success) {
          // Reset certificate status on failure
          await db
            .update(trainingEnrolmentTable)
            .set({ certificate: null })
            .where(eq(trainingEnrolmentTable.id, enr.id));
          // The enrolment id, not the student's name: this message is logged.
          throw new Error(`Failed to generate certificate for enrolment ${enr.id}`);
        }
        
        return { success: true, name: certificateData.name };
      })
    );

    // Count successes and failures
    const successful = results.filter(r => r.status === 'fulfilled').length;
    const failed = results.filter(r => r.status === 'rejected').length;

    if (failed > 0) {
      console.error(`❌ ${failed} certificates failed to generate`);
      results.forEach((result, index) => {
        if (result.status === 'rejected') {
          console.error(`Failed certificate ${index + 1}:`, result.reason);
        }
      });
    }

    console.log(`✅ Successfully generated ${successful} certificates`);
    
    res.json({
      message: `Successfully generated ${successful} certificates${failed > 0 ? `. ${failed} failed.` : '.'}`,
      successful,
      failed,
    });
    return;
  } catch (error) {
    debugLog("🚀 ~ generateCertificates ~ error:", error);
    reportServerError(error, "generateCertificates");
    res.status(500).json({
      error: "Server error in generating certificates",
    });
  }
};


