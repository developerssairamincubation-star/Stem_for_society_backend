import { z } from "zod";
import {
  categoryErrorMessage,
  isValidCategory,
} from "../../utils/courseCategories";

/**
 * The meeting link arrives as trainingLink (create/edit pages) or link (the
 * name of the column, which the edit page reads back). When both are sent,
 * trainingLink wins. An absent field stays absent, so an edit that does not
 * mention the link leaves the stored one alone; "" is a deliberate clear.
 */
function resolveLinkAlias(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const { link, ...rest } = raw as Record<string, unknown>;
  if (rest.trainingLink === undefined && link !== undefined) {
    rest.trainingLink = link;
  }
  return rest;
}

/**
 * The course type / category pair after a write must be one of the Our
 * Academics combinations. `sent` is what this request changes; anything not
 * sent is taken from `stored` (the row being edited, or nothing on create).
 * Returns the error message, or null when the pair is fine or untouched.
 *
 * Only new writes are checked: an edit that sends neither field passes even
 * when an older row carries free-text values.
 */
export function courseCategoryError(
  sent: { courseType?: string | null; category?: string | null },
  stored: { courseType?: string | null; category?: string | null } = {},
): string | null {
  if (sent.courseType === undefined && sent.category === undefined) return null;
  const courseType = sent.courseType !== undefined ? sent.courseType : stored.courseType;
  const category = sent.category !== undefined ? sent.category : stored.category;
  return isValidCategory(courseType, category) ? null : categoryErrorMessage(courseType);
}

/*
 * Neither schema has a `cut` field and z.object strips unknown keys, so a
 * partner can never set their revenue share through create or edit - only an
 * admin can. Do not add `cut` here or switch these objects to passthrough().
 */

const newCourseFormObject = z
  .object({
    title: z.string().min(1, "Title is required"),
    description: z.string().min(1, "Description is required"),
    cover: z
      .instanceof(File, { message: "Image required!" })
      .refine((file) => file.size <= 5 * 1024 * 1024, {
        message: "Cover image size must be less than 5MB",
      })
      .refine((file) => file.type.includes("image/"), {
        message: "Not valid image format",
      }),
    trainingLink: z
      .string()
      .url("Training link must be a valid URL")
      .nullish()
      .or(z.literal("")),
    type: z.enum(["ONLINE", "OFFLINE", "HYBRID"]),
    course_type: z.enum(["Skill Development", "Finishing School"]),
    location: z
      .string()
      .min(1, "Location is required")
      .nullish()
      .or(z.literal("")),
    startDate: z.coerce
      .date({ error: (issue) => (issue.input === undefined ? "Start date is required" : undefined) })
      .refine((date) => date >= new Date(), {
        message: "Start date must be in the future",
      }),
    category: z.string().min(1, "Category is required"),
    endDate: z.coerce
      .date({ error: (issue) => (issue.input === undefined ? "End date is required" : undefined) })
      .refine((endDate) => endDate >= new Date(), {
        message: "End date must be in the future",
      }),
    cost: z.coerce
      .number({ error: (issue) => (issue.input === undefined ? "Cost is required" : undefined) })
      .min(10, "Cost must be a non-negative number"),
    whoIsItFor: z
      .string()
      .transform((val) => {
        try {
          return typeof val === "string" ? JSON.parse(val) : val;
        } catch {
          return val;
        }
      })
      .pipe(
        z
          .array(
            z
              .string()
              .min(
                1,
                "Each 'Who is it for' entry must be at least 1 character long",
              ),
          )
          .min(1, "At least one 'Who is it for' entry is required"),
      ),
    whatYouWillLearn: z
      .string()
      .transform((val) => {
        try {
          return typeof val === "string" ? JSON.parse(val) : val;
        } catch {
          return val;
        }
      })
      .pipe(
        z
          .array(
            z
              .string()
              .min(
                1,
                "Each 'What you will learn' entry must be at least 1 character long",
              ),
          )
          .min(1, "At least one 'What you will learn' entry is required"),
      ),
  })
  .refine(({ endDate, startDate }) => endDate > startDate, {
    message: "End date should be greater than start date!",
  })
  /**
   * A course delivered online has to say where to join it. Without this an
   * ONLINE course could be created, approved and shown as live with no link at
   * all, leaving enrolled students with no way to attend.
   */
  .refine(
    ({ type, trainingLink }) =>
      type === "OFFLINE" || Boolean(trainingLink && trainingLink.trim()),
    {
      path: ["trainingLink"],
      message: "A meeting link is required for online and hybrid courses",
    },
  )
  .superRefine(({ course_type, category }, ctx) => {
    const message = courseCategoryError({ courseType: course_type, category });
    if (message) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["category"], message });
  });

export const newCourseFormSchema = z.preprocess(resolveLinkAlias, newCourseFormObject);

const updateCourseFormObject = z
  .object({
    title: z.string().min(1, "Title is required").optional(),
    description: z.string().min(1, "Description is required").optional(),
    cover: z
      .instanceof(File, { message: "Image required!" })
      .refine((file) => file.size <= 5 * 1024 * 1024, {
        message: "Cover image size must be less than 5MB",
      })
      .refine((file) => file.type.includes("image/"), {
        message: "Not valid image format",
      })
      .optional()
      .nullable(),
    trainingLink: z
      .string()
      .url("Training link must be a valid URL")
      .nullish()
      .or(z.literal(""))
      .optional(),
    type: z.enum(["ONLINE", "OFFLINE", "HYBRID"]).optional(),
    course_type: z.enum(["Skill Development", "Finishing School"]).optional(),
    location: z
      .string()
      .min(1, "Location is required")
      .nullish()
      .or(z.literal(""))
      .optional(),
    startDate: z.coerce.date().optional(),
    category: z.string().min(1, "Category is required").optional(),
    endDate: z.coerce.date().optional(),
    cost: z.coerce
      .number({ error: (issue) => (issue.input === undefined ? "Cost is required" : undefined) })
      .min(10, "Cost must be a non-negative number")
      .optional(),
    whoIsItFor: z
      .string()
      .transform((val) => {
        try {
          return typeof val === "string" ? JSON.parse(val) : val;
        } catch {
          return val;
        }
      })
      .pipe(
        z
          .array(
            z
              .string()
              .min(
                1,
                "Each 'Who is it for' entry must be at least 1 character long",
              ),
          )
          .min(1, "At least one 'Who is it for' entry is required"),
      )
      .optional(),
    whatYouWillLearn: z
      .string()
      .transform((val) => {
        try {
          return typeof val === "string" ? JSON.parse(val) : val;
        } catch {
          return val;
        }
      })
      .pipe(
        z
          .array(
            z
              .string()
              .min(
                1,
                "Each 'What you will learn' entry must be at least 1 character long",
              ),
          )
          .min(1, "At least one 'What you will learn' entry is required"),
      )
      .optional(),
  })
  .refine(
    ({ endDate, startDate }) => {
      if (endDate && startDate) return endDate > startDate;
      return true;
    },
    {
      message: "End date should be greater than start date!",
    },
  )
  /**
   * Both halves sent: the pair is checked here. One half sent: the controller
   * checks it against the stored other half (courseCategoryError).
   */
  .superRefine(({ course_type, category }, ctx) => {
    if (course_type === undefined || category === undefined) return;
    const message = courseCategoryError({ courseType: course_type, category });
    if (message) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["category"], message });
  });

export const updateCourseFormSchema = z.preprocess(resolveLinkAlias, updateCourseFormObject);

/**
 * Whether an edit changes something students were sold on: price, dates,
 * title or course type. Values are compared, not presence - the edit page
 * resends every field, so "sent" alone would re-queue every save.
 *  - cost: numerically, to the paisa ("1500.00" equals 1500)
 *  - dates: to the minute (the form has no seconds)
 *  - title: trimmed
 */
export function changesApprovedTerms(
  stored: {
    cost: string | null;
    startDate: Date | null;
    endDate: Date | null;
    title: string;
    courseType: string | null;
  },
  next: {
    cost?: number;
    startDate?: Date;
    endDate?: Date;
    title?: string;
    course_type?: string;
  },
): boolean {
  const toMinute = (d: Date | null) =>
    d ? Math.floor(new Date(d).getTime() / 60000) : null;
  const toPaise = (v: string | number | null) =>
    v === null || v === "" || Number.isNaN(Number(v)) ? null : Math.round(Number(v) * 100);

  if (next.cost !== undefined && toPaise(next.cost) !== toPaise(stored.cost)) return true;
  if (next.startDate !== undefined && toMinute(next.startDate) !== toMinute(stored.startDate)) return true;
  if (next.endDate !== undefined && toMinute(next.endDate) !== toMinute(stored.endDate)) return true;
  if (next.title !== undefined && next.title.trim() !== (stored.title ?? "").trim()) return true;
  if (next.course_type !== undefined && next.course_type !== stored.courseType) return true;
  return false;
}
