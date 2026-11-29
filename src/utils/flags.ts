/**
 * Behaviour switches read from the environment on every call, so tests and a
 * redeploy can change them without a code change. Defaults are the safe ones.
 */

/** Old paid Individual / Institution bookings. Off unless exactly "true". */
export function legacyBookingsEnabled(): boolean {
  return process.env.LEGACY_BOOKINGS_ENABLED?.trim().toLowerCase() === "true";
}

/** Editing price, dates, title or course type of an approved course re-queues it. On unless exactly "false". */
export function courseReapprovalOnEdit(): boolean {
  return process.env.COURSE_REAPPROVAL_ON_EDIT?.trim().toLowerCase() !== "false";
}

/** Where new inquiries are announced. */
export function inquiryNotifyEmail(): string {
  return process.env.INQUIRY_NOTIFY_EMAIL?.trim() || "info@stemforsociety.org";
}
