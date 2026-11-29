import { and, eq } from "drizzle-orm";
import { db } from "../db/connection";
import { userOtp } from "../db/schema/users";
import { normaliseEmail } from "./email";

export type OtpCheck = "ok" | "invalid" | "expired";

/** The pool or an open transaction: both expose select/delete. */
type Executor = Pick<typeof db, "select" | "delete">;

function parse(emailUnsafe: string, otpUnsafe: string | number) {
  const email = normaliseEmail(emailUnsafe ?? "");
  const otp = Number(otpUnsafe);
  return { email, otp, usable: Boolean(email) && Number.isInteger(otp) };
}

/**
 * Checks an emailed one-time code WITHOUT spending it: the record for the
 * normalised address and code must exist and be unexpired.
 */
export async function checkEmailOtp(
  emailUnsafe: string,
  otpUnsafe: string | number,
  executor: Executor = db,
): Promise<OtpCheck> {
  const { email, otp, usable } = parse(emailUnsafe, otpUnsafe);
  if (!usable) return "invalid";

  const [record] = await executor
    .select()
    .from(userOtp)
    .where(and(eq(userOtp.email, email), eq(userOtp.otp, otp)));
  if (!record) return "invalid";

  const now = Math.floor(Date.now() / 1000);
  return now > record.expiresAt ? "expired" : "ok";
}

/**
 * Spends a code that was just checked. Returns false when it is already gone,
 * which means a concurrent request used it first.
 */
export async function spendEmailOtp(
  emailUnsafe: string,
  otpUnsafe: string | number,
  executor: Executor = db,
): Promise<boolean> {
  const { email, otp, usable } = parse(emailUnsafe, otpUnsafe);
  if (!usable) return false;
  const deleted = await executor
    .delete(userOtp)
    .where(and(eq(userOtp.email, email), eq(userOtp.otp, otp)))
    .returning({ id: userOtp.id });
  return deleted.length > 0;
}

/**
 * Checks a code and spends it in one step (used by /email/verifyOTP).
 *
 * Partner registration uses checkEmailOtp up front and spendEmailOtp inside
 * its transaction instead, so a registration that fails for another reason
 * (a duplicate mobile, say) does not burn the code. A wrong code leaves the
 * record alone; attempts are capped by the route's rate limiter.
 */
export async function consumeEmailOtp(
  emailUnsafe: string,
  otpUnsafe: string | number,
): Promise<OtpCheck> {
  const check = await checkEmailOtp(emailUnsafe, otpUnsafe);
  if (check !== "ok") return check;
  await db.delete(userOtp).where(eq(userOtp.email, normaliseEmail(emailUnsafe)));
  return "ok";
}
