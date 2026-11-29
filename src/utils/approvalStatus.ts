/**
 * One rule for the approval state of partners and courses, used by every
 * response that reports it. Approved wins over a stale rejection (approving
 * clears the rejection fields, but older rows could carry both).
 */
export type ApprovalStatus = "pending" | "approved" | "rejected";

export function approvalStatusOf(row: {
  approvedBy?: string | null;
  rejectedAt?: Date | string | null;
}): ApprovalStatus {
  if (row.approvedBy) return "approved";
  if (row.rejectedAt) return "rejected";
  return "pending";
}

/** Adds approvalStatus to a row; keeps every existing field. */
export function withApprovalStatus<
  T extends { approvedBy?: string | null; rejectedAt?: Date | string | null },
>(row: T): T & { approvalStatus: ApprovalStatus } {
  return { ...row, approvalStatus: approvalStatusOf(row) };
}
