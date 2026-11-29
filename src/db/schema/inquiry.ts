import { relations, sql } from "drizzle-orm";
import {
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { timestamps } from "./helper";
import { adminTable, instructorTable } from "./users";

/**
 * Inquiries from the Institution page (4 inquiry-only plans plus "custom") and
 * the Partner With Us page. Nothing here is paid; the admin works each one
 * through a status, an owner and a follow-up date, and every change is kept in
 * inquiry_activity.
 */

export const inquiryKindEnum = pgEnum("inquiry_kind", ["institution", "partner"]);

export const inquiryStatusEnum = pgEnum("inquiry_status", [
  "new",
  "in_progress",
  "contacted",
  "completed",
  "closed",
]);

export const inquiryTable = pgTable(
  "inquiry",
  {
    id: uuid().primaryKey().defaultRandom(),
    kind: inquiryKindEnum("kind").notNull(),
    /** Institution only: foundation | career-launch | leadership-thinking | innovator-entrepreneur | custom. */
    plan: varchar("plan", { length: 50 }),
    status: inquiryStatusEnum("status").notNull().default("new"),
    name: varchar("name", { length: 100 }),
    designation: varchar("designation", { length: 100 }),
    department: varchar("department", { length: 100 }),
    organisationName: varchar("organisation_name", { length: 200 }),
    organisationType: varchar("organisation_type", { length: 100 }),
    website: varchar("website", { length: 300 }),
    email: varchar("email", { length: 200 }).notNull(),
    phone: varchar("phone", { length: 20 }).notNull(),
    countryCode: varchar("country_code", { length: 6 }),
    address: varchar("address", { length: 300 }),
    city: varchar("city", { length: 100 }),
    state: varchar("state", { length: 100 }),
    collaborationInterest: varchar("collaboration_interest", { length: 100 }),
    activities: text("activities"),
    preferredDate: varchar("preferred_date", { length: 20 }),
    preferredTime: varchar("preferred_time", { length: 20 }),
    message: text("message"),
    sourcePage: varchar("source_page", { length: 500 }),
    assignedAdminId: uuid("assigned_admin_id").references(() => adminTable.id),
    convertedPartnerId: uuid("converted_partner_id").references(
      () => instructorTable.id,
    ),
    followUpAt: timestamp("follow_up_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => ({
    byKindStatus: index("inquiry_kind_status_idx").on(t.kind, t.status),
    byPlan: index("inquiry_plan_idx").on(t.plan),
    byCreatedAt: index("inquiry_created_at_idx").on(t.createdAt),
    byFollowUpAt: index("inquiry_follow_up_at_idx").on(t.followUpAt),
    byLowerEmail: index("inquiry_lower_email_idx").on(sql`lower(${t.email})`),
  }),
);

export const inquiryActivityTable = pgTable(
  "inquiry_activity",
  {
    id: uuid().primaryKey().defaultRandom(),
    inquiryId: uuid("inquiry_id")
      .notNull()
      .references(() => inquiryTable.id),
    adminId: uuid("admin_id").references(() => adminTable.id),
    /** received | status | assigned | follow_up | note */
    action: varchar("action", { length: 30 }).notNull(),
    fromValue: varchar("from_value", { length: 200 }),
    toValue: varchar("to_value", { length: 200 }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => ({
    byInquiryCreatedAt: index("inquiry_activity_inquiry_created_idx").on(
      t.inquiryId,
      t.createdAt,
    ),
  }),
);

export const inquiryTableRelations = relations(inquiryTable, ({ one, many }) => ({
  assignedAdmin: one(adminTable, {
    fields: [inquiryTable.assignedAdminId],
    references: [adminTable.id],
  }),
  convertedPartner: one(instructorTable, {
    fields: [inquiryTable.convertedPartnerId],
    references: [instructorTable.id],
  }),
  activity: many(inquiryActivityTable),
}));

export const inquiryActivityTableRelations = relations(
  inquiryActivityTable,
  ({ one }) => ({
    inquiry: one(inquiryTable, {
      fields: [inquiryActivityTable.inquiryId],
      references: [inquiryTable.id],
    }),
    admin: one(adminTable, {
      fields: [inquiryActivityTable.adminId],
      references: [adminTable.id],
    }),
  }),
);
