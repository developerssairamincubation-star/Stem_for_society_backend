import { z } from "zod";

const PASSWORD_REGEX =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;
const PASSWORD_RULE_MESSAGE =
  "Password must be at least 8 characters long and include an uppercase letter, a lowercase letter, a number and one of @$!%*?&";

export const registerUserSchema = z
  .object({
    firstName: z
      .string({ error: (issue) => (issue.input === undefined ? "First name is required!" : undefined) })
      .min(3, "First name must be at least 3 characters"),
    email: z.string({ error: (issue) => (issue.input === undefined ? "Email is required!" : undefined) }).trim().toLowerCase().email(),
    mobile: z
      .string({ error: (issue) => (issue.input === undefined ? "Mobile is required!" : undefined) })
      .regex(/^[6789]\d{9}$/, "Mobile number is invalid"),
    password: z
      .string({ error: (issue) => (issue.input === undefined ? "Password is required!" : undefined) })
      .regex(PASSWORD_REGEX, PASSWORD_RULE_MESSAGE),
    confirmPassword: z
      .string({ error: (issue) => (issue.input === undefined ? "Please confirm same password!" : undefined) })
      .min(8),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
  });

export const signInUserSchema = z.object({
  email: z.string().trim().toLowerCase().email("Invalid email"),
  // Sign-in must not enforce the registration policy: accounts created before
  // the current rule would be permanently locked out, and echoing the policy
  // to unauthenticated callers leaks it. Credentials are checked below.
  password: z.string().min(1, "Password is required"),
});

export const getUserInfoSchema = z
  .string({ error: (issue) => (issue.input === undefined ? "Invalid request" : undefined) })
  .uuid("Invalid user id");


export const resetPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email("Invalid email address"),
  // Issued by /email/verifyOTP. Without it this endpoint reset any account
  // from an email address alone.
  resetToken: z.string({ error: (issue) => (issue.input === undefined ? "Reset token is required" : undefined) }).min(1),
  newPassword: z
    .string()
    .max(100, "Password too long")
    .regex(PASSWORD_REGEX, PASSWORD_RULE_MESSAGE),
});

/**
 * Google sign-in / sign-up.
 *
 * The caller sends the Supabase access token it just received from the OAuth
 * redirect; the server verifies that token with Supabase rather than trusting
 * any identity claim in the body. `mobile` is only needed the first time, when
 * the account is being created - every user needs one, and Google does not
 * supply it.
 */
export const googleAuthSchema = z.object({
  accessToken: z.string({ error: (issue) => (issue.input === undefined ? "Missing Google session" : undefined) }).min(1),
  mobile: z
    .string()
    .regex(/^[6789]\d{9}$/, "Mobile number is invalid")
    .optional(),
});
