import { z } from "zod";
import "./zodConfig";

/** Any safeParse result; only a failed one carries issues. */
type ParseResult = { success: boolean; error?: z.ZodError };

export const createValidationError = (schema: ParseResult) => {
  return schema.error?.issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
  }));
};

export const authRoleEnum = z.enum(["STUDENT", "PARTNER", "ADMIN"]);
export type AuthRole = z.infer<typeof authRoleEnum>;

export const commonAuthCookieSchema = z.object({
  id: z.string(),
  firstName: z.string(),
  lastName: z.string().nullish(),
  email: z.string(),
  mobile: z.string(),
  createdAt: z.coerce.date().nullish(),
  role: authRoleEnum,
});

export type AuthCookieType = z.infer<typeof commonAuthCookieSchema>;

export const slugify = (str: string) =>
  str
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
