import { z } from "zod";
import {
  ACADEMY_SKILLS,
  CATEGORIES_BY_COURSE_TYPE,
  COURSE_TYPES,
  categoryErrorMessage,
  isCourseType,
  isValidCategory,
} from "../../utils/courseCategories";

/**
 * Optional note an admin gives when rejecting a partner or a course. Blank
 * (after trimming) is treated as no reason by the controllers.
 */
export const rejectionReasonSchema = z
  .string()
  .trim()
  .max(1000, "Reason must be at most 1000 characters")
  .nullish();

export const approveTrainingSchema = z
  .object({
    decision: z.literal("approve"),
    startDate: z.coerce.date({
      required_error: "Start date is required",
    }),
    endDate: z.coerce.date({
      required_error: "End date is required",
    }),
    cut: z
      .number()
      .positive("Percentage cannot be 0 or below 0")
      .int(
        "Only whole numbers allowed. Percentage in decimal places are prohibited",
      )
      .min(10)
      .max(90),
  })
  .refine(({ endDate, startDate }) => endDate > startDate, {
    message: "End date should be greated than start date!",
  })
  .or(z.object({ decision: z.literal("deny"), reason: rejectionReasonSchema }));

/** Admin sets (or corrects) a course's Our Academics placement. */
export const trainingCategorySchema = z
  .object({
    courseType: z.string({ required_error: "Course type is required" }).trim(),
    category: z.string({ required_error: "Category is required" }).trim(),
  })
  .superRefine(({ courseType, category }, ctx) => {
    if (!isCourseType(courseType)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["courseType"],
        message: categoryErrorMessage(courseType),
      });
      return;
    }
    if (!isValidCategory(courseType, category)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["category"],
        message: categoryErrorMessage(courseType),
      });
    }
  });

const ALL_CATEGORIES = Array.from(
  new Set(Object.values(CATEGORIES_BY_COURSE_TYPE).flat()),
) as [string, ...string[]];

export const APPROVAL_STATUSES = ["pending", "approved", "rejected"] as const;

/**
 * Filters for GET /admin/trainings. Every filter is optional; none given means
 * the full list. Unknown query keys are ignored, unknown values are a 400.
 */
export const adminTrainingsQuerySchema = z.object({
  courseType: z
    .enum(COURSE_TYPES, {
      errorMap: () => ({ message: categoryErrorMessage(null) }),
    })
    .optional(),
  category: z
    .enum(ALL_CATEGORIES, {
      errorMap: () => ({
        message: `Category must be one of: ${ALL_CATEGORIES.join(", ")}`,
      }),
    })
    .optional(),
  approvalStatus: z
    .enum(APPROVAL_STATUSES, {
      errorMap: () => ({
        message: `Approval status must be one of: ${APPROVAL_STATUSES.join(", ")}`,
      }),
    })
    .optional(),
  /** Our Academy programme; matches its valid (courseType, category) pairs. */
  skill: z
    .enum(ACADEMY_SKILLS, {
      errorMap: () => ({
        message: `Skill must be one of: ${ACADEMY_SKILLS.join(", ")}`,
      }),
    })
    .optional(),
});
