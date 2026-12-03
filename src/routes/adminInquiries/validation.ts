import { z } from "zod";
import { INSTITUTION_PLANS, isRealDate } from "../enquiry/validation";

export const INQUIRY_KINDS = ["institution", "partner"] as const;
export const INQUIRY_STATUSES = [
  "new",
  "in_progress",
  "contacted",
  "completed",
  "closed",
] as const;

/** An absent or blank query value means "no filter". */
const blankToUndefined = (v: unknown) =>
  v === null || (typeof v === "string" && v.trim() === "") ? undefined : v;

const optionalQuery = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess(blankToUndefined, schema.optional());

const dateParam = (label: string) =>
  z
    .string()
    .trim()
    .refine(isRealDate, `${label} must be a valid date (YYYY-MM-DD)`);

const intParam = (label: string, min: number, max?: number) => {
  let n = z.coerce
    .number({ error: (issue) => (issue.input === undefined ? undefined : `${label} must be a number`) })
    .int(`${label} must be a whole number`)
    .min(min, `${label} must be at least ${min}`);
  if (max !== undefined) n = n.max(max, `${label} must be at most ${max}`);
  return n;
};

export const inquiryListQuerySchema = z
  .object({
    kind: optionalQuery(z.enum(INQUIRY_KINDS)),
    plan: optionalQuery(z.enum(INSTITUTION_PLANS)),
    status: optionalQuery(z.enum(INQUIRY_STATUSES)),
    /** An admin id, or "none" for unassigned. */
    owner: optionalQuery(
      z.union([z.literal("none"), z.string().uuid()], {
        error: () => 'owner must be an admin id or "none"',
      }),
    ),
    from: optionalQuery(dateParam("from")),
    to: optionalQuery(dateParam("to")),
    q: optionalQuery(z.string().trim().max(200, "q must be at most 200 characters")),
    page: z.preprocess(blankToUndefined, intParam("page", 1).default(1)),
    pageSize: z.preprocess(blankToUndefined, intParam("pageSize", 1, 100).default(20)),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    message: "from must not be after to",
    path: ["from"],
  });

export type InquiryListQuery = z.infer<typeof inquiryListQuerySchema>;

export const inquiryScheduleQuerySchema = z
  .object({
    from: optionalQuery(dateParam("from")),
    to: optionalQuery(dateParam("to")),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    message: "from must not be after to",
    path: ["from"],
  });

export const inquiryIdParamSchema = z.object({
  id: z.string().uuid("Invalid inquiry id"),
});

export const inquiryPatchSchema = z
  .object({
    status: z.enum(INQUIRY_STATUSES).optional(),
    assignedAdminId: z.string().uuid("assignedAdminId must be an admin id").nullable().optional(),
    followUpAt: z
      .string()
      .datetime({ offset: true, message: "followUpAt must be an ISO date-time" })
      .nullable()
      .optional(),
  })
  .refine(
    (v) => v.status !== undefined || v.assignedAdminId !== undefined || v.followUpAt !== undefined,
    { message: "Nothing to update" },
  );

export type InquiryPatch = z.infer<typeof inquiryPatchSchema>;

export const inquiryNoteSchema = z.object({
  note: z
    .string({ error: (issue) => (issue.input === undefined ? "Note is required" : "Note must be text") })
    .trim()
    .min(1, "Note is required")
    .max(2000, "Note must be at most 2000 characters"),
});

/** Escapes LIKE wildcards so a search for "50%" matches the text "50%". */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}
