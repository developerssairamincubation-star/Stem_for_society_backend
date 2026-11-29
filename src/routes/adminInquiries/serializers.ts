import { inquiryActivityTable, inquiryTable } from "../../db/schema";

type InquiryRow = typeof inquiryTable.$inferSelect;
type ActivityRow = typeof inquiryActivityTable.$inferSelect;

/** "First Last", trimmed; null when there is no admin. */
export function adminDisplayName(
  firstName: string | null | undefined,
  lastName: string | null | undefined,
): string | null {
  if (!firstName && !lastName) return null;
  return `${firstName ?? ""} ${lastName ?? ""}`.trim() || null;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function serializeInquiry(row: InquiryRow, assignedAdminName: string | null) {
  return {
    id: row.id,
    kind: row.kind,
    plan: row.plan ?? null,
    status: row.status,
    name: row.name ?? null,
    designation: row.designation ?? null,
    department: row.department ?? null,
    organisationName: row.organisationName ?? null,
    organisationType: row.organisationType ?? null,
    website: row.website ?? null,
    email: row.email,
    phone: row.phone,
    countryCode: row.countryCode ?? null,
    address: row.address ?? null,
    city: row.city ?? null,
    state: row.state ?? null,
    collaborationInterest: row.collaborationInterest ?? null,
    activities: row.activities ?? null,
    preferredDate: row.preferredDate ?? null,
    preferredTime: row.preferredTime ?? null,
    message: row.message ?? null,
    sourcePage: row.sourcePage ?? null,
    assignedAdminId: row.assignedAdminId ?? null,
    assignedAdminName: row.assignedAdminId ? assignedAdminName : null,
    convertedPartnerId: row.convertedPartnerId ?? null,
    followUpAt: iso(row.followUpAt),
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export type InquiryJson = ReturnType<typeof serializeInquiry>;

export function serializeActivity(row: ActivityRow, adminName: string | null) {
  return {
    id: row.id,
    action: row.action,
    fromValue: row.fromValue ?? null,
    toValue: row.toValue ?? null,
    note: row.note ?? null,
    adminId: row.adminId ?? null,
    adminName: row.adminId ? adminName : null,
    createdAt: iso(row.createdAt),
  };
}

export type ActivityJson = ReturnType<typeof serializeActivity>;
