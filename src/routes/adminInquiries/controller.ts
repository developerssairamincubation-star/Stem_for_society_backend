import { and, asc, count, desc, eq, gte, ilike, isNull, lt, or, SQL, sql } from "drizzle-orm";
import { Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { db } from "../../db/connection";
import { adminTable, inquiryActivityTable, inquiryTable } from "../../db/schema";
import { debugLog } from "../../utils/logger";
import { reportServerError } from "../../utils/reportError";
import { createValidationError } from "../../utils/validation";
import { INSTITUTION_PLANS, todayInKolkata } from "../enquiry/validation";
import {
  adminDisplayName,
  serializeActivity,
  serializeInquiry,
} from "./serializers";
import {
  escapeLike,
  INQUIRY_KINDS,
  INQUIRY_STATUSES,
  inquiryIdParamSchema,
  inquiryListQuerySchema,
  inquiryNoteSchema,
  inquiryPatchSchema,
  inquiryScheduleQuerySchema,
} from "./validation";

/**
 * Admin side of the v3 inquiries: a paged, filtered list, counts for the
 * dashboard, a schedule of meetings and follow-ups, and per-inquiry status,
 * owner, follow-up and notes. Every change is written to inquiry_activity in
 * the same transaction as the change itself.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const SCHEDULE_DEFAULT_DAYS = 30;
const SCHEDULE_MAX_ROWS = 500;
/** "Last 30 days" on the dashboard summary. */
const RECENT_DAYS = 30;

type InquiryKind = (typeof INQUIRY_KINDS)[number];
type InquiryStatus = (typeof INQUIRY_STATUSES)[number];

/** Midnight at the start of a YYYY-MM-DD day in India (no DST, so fixed +05:30). */
function startOfDayIst(date: string): Date {
  return new Date(`${date}T00:00:00+05:30`);
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  return new Date(d.getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

function validationError(res: Response, result: { success: false; error: z.ZodError }) {
  res.status(400).json({ error: "Validation Error", errors: createValidationError(result) });
}

function serverError(res: Response, error: unknown, handler: string, message: string) {
  reportServerError(error, handler);
  res.status(500).json({ error: message });
}

/** Columns for an inquiry plus its owner's name, in one query (no N+1). */
const inquiryWithOwner = {
  inquiry: inquiryTable,
  ownerFirstName: adminTable.firstName,
  ownerLastName: adminTable.lastName,
};

type InquiryWithOwner = {
  inquiry: typeof inquiryTable.$inferSelect;
  ownerFirstName: string | null;
  ownerLastName: string | null;
};

const toInquiryJson = (r: InquiryWithOwner) =>
  serializeInquiry(r.inquiry, adminDisplayName(r.ownerFirstName, r.ownerLastName));

async function loadInquiry(id: string) {
  const [row] = await db
    .select(inquiryWithOwner)
    .from(inquiryTable)
    .leftJoin(adminTable, eq(adminTable.id, inquiryTable.assignedAdminId))
    .where(eq(inquiryTable.id, id))
    .limit(1);
  return row ? toInquiryJson(row) : null;
}

/** GET /admin/inquiries */
export const listInquiries: RequestHandler = async (req: Request, res: Response) => {
  const parsed = inquiryListQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    validationError(res, parsed);
    return;
  }
  const { kind, plan, status, owner, from, to, q, page, pageSize } = parsed.data;

  const conditions: (SQL | undefined)[] = [];
  if (kind) conditions.push(eq(inquiryTable.kind, kind));
  if (plan) conditions.push(eq(inquiryTable.plan, plan));
  if (status) conditions.push(eq(inquiryTable.status, status));
  if (owner === "none") conditions.push(isNull(inquiryTable.assignedAdminId));
  else if (owner) conditions.push(eq(inquiryTable.assignedAdminId, owner));
  if (from) conditions.push(gte(inquiryTable.createdAt, startOfDayIst(from)));
  if (to) conditions.push(lt(inquiryTable.createdAt, startOfDayIst(addDays(to, 1))));
  if (q) {
    const pattern = `%${escapeLike(q)}%`;
    conditions.push(
      or(
        ilike(inquiryTable.name, pattern),
        ilike(inquiryTable.email, pattern),
        ilike(inquiryTable.organisationName, pattern),
      ),
    );
  }
  const where = conditions.length ? and(...conditions) : undefined;

  try {
    const [rows, [{ total }]] = await Promise.all([
      db
        .select(inquiryWithOwner)
        .from(inquiryTable)
        .leftJoin(adminTable, eq(adminTable.id, inquiryTable.assignedAdminId))
        .where(where)
        .orderBy(desc(inquiryTable.createdAt), desc(inquiryTable.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      db.select({ total: count() }).from(inquiryTable).where(where),
    ]);
    res.json({ data: rows.map(toInquiryJson), page, pageSize, total: Number(total) });
  } catch (error) {
    serverError(res, error, "listInquiries", "Could not load inquiries");
  }
};

/** GET /admin/inquiries/summary */
export const getInquirySummary: RequestHandler = async (_req: Request, res: Response) => {
  // Open follow-ups whose time has passed; finished inquiries never count.
  const overdue = sql`${inquiryTable.followUpAt} < now() and ${inquiryTable.status} not in ('completed', 'closed')`;
  const recent = sql`${inquiryTable.createdAt} >= now() - interval '${sql.raw(String(RECENT_DAYS))} days'`;

  try {
    // Two queries: everything keyed by kind and status comes from one grouped
    // scan with FILTER counts; plan needs its own grouping.
    const [kindStatusRows, byPlanRows] = await Promise.all([
      db
        .select({
          kind: inquiryTable.kind,
          status: inquiryTable.status,
          n: count(),
          overdue: sql<number>`count(*) filter (where ${overdue})`.mapWith(Number),
          recent: sql<number>`count(*) filter (where ${recent})`.mapWith(Number),
          converted: sql<number>`count(*) filter (where ${inquiryTable.convertedPartnerId} is not null)`.mapWith(Number),
        })
        .from(inquiryTable)
        .groupBy(inquiryTable.kind, inquiryTable.status),
      db
        .select({ key: inquiryTable.plan, n: count() })
        .from(inquiryTable)
        .groupBy(inquiryTable.plan),
    ]);

    const zeros = <K extends string>(keys: readonly K[]) =>
      Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;

    const tally = <K extends string>(keys: readonly K[], rows: { key: string | null; n: number }[]) => {
      const out = zeros(keys);
      for (const r of rows) {
        if (r.key !== null && (keys as readonly string[]).includes(r.key)) {
          out[r.key as K] = Number(r.n);
        }
      }
      return out;
    };

    const byKind = zeros(INQUIRY_KINDS);
    const byStatus = zeros(INQUIRY_STATUSES);
    const byKindStatus = Object.fromEntries(
      INQUIRY_KINDS.map((k) => [k, zeros(INQUIRY_STATUSES)]),
    ) as Record<InquiryKind, Record<InquiryStatus, number>>;
    const overdueByKind = zeros(INQUIRY_KINDS);
    const last30DaysByKind = zeros(INQUIRY_KINDS);
    let overdueFollowUps = 0;
    let convertedPartners = 0;

    for (const r of kindStatusRows) {
      const n = Number(r.n);
      byKind[r.kind] += n;
      byStatus[r.status] += n;
      byKindStatus[r.kind][r.status] = n;
      overdueByKind[r.kind] += r.overdue;
      last30DaysByKind[r.kind] += r.recent;
      overdueFollowUps += r.overdue;
      if (r.kind === "partner") convertedPartners += r.converted;
    }

    res.json({
      byKind,
      byPlan: tally(INSTITUTION_PLANS, byPlanRows),
      byStatus,
      overdueFollowUps,
      byKindStatus,
      overdueByKind,
      last30DaysByKind,
      convertedPartners,
    });
  } catch (error) {
    serverError(res, error, "getInquirySummary", "Could not load the inquiry summary");
  }
};

/** GET /admin/inquiries/schedule */
export const getInquirySchedule: RequestHandler = async (req: Request, res: Response) => {
  const parsed = inquiryScheduleQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    validationError(res, parsed);
    return;
  }
  const from = parsed.data.from ?? todayInKolkata();
  const to = parsed.data.to ?? addDays(from, SCHEDULE_DEFAULT_DAYS);
  if (from > to) {
    res.status(400).json({
      error: "Validation Error",
      errors: [{ path: "from", message: "from must not be after to" }],
    });
    return;
  }
  const rangeStart = startOfDayIst(from).toISOString();
  const rangeEnd = startOfDayIst(addDays(to, 1)).toISOString();

  // preferred_date is free text in the column, so only well-formed values are
  // compared (as strings, which order correctly for YYYY-MM-DD) or cast.
  const preferredInRange = sql`(${inquiryTable.preferredDate} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' and ${inquiryTable.preferredDate} >= ${from} and ${inquiryTable.preferredDate} <= ${to})`;
  const followUpInRange = sql`(${inquiryTable.followUpAt} >= ${rangeStart}::timestamptz and ${inquiryTable.followUpAt} < ${rangeEnd}::timestamptz)`;
  // Earliest in-range date of the two; least() ignores the null branch.
  const firstInRange = sql`least(
    case when ${preferredInRange} then (${inquiryTable.preferredDate}::date::timestamp at time zone 'Asia/Kolkata') end,
    case when ${followUpInRange} then ${inquiryTable.followUpAt} end
  )`;

  try {
    const rows = await db
      .select(inquiryWithOwner)
      .from(inquiryTable)
      .leftJoin(adminTable, eq(adminTable.id, inquiryTable.assignedAdminId))
      .where(or(preferredInRange, followUpInRange))
      .orderBy(asc(firstInRange), desc(inquiryTable.createdAt))
      .limit(SCHEDULE_MAX_ROWS);
    res.json({ data: rows.map(toInquiryJson) });
  } catch (error) {
    serverError(res, error, "getInquirySchedule", "Could not load the inquiry schedule");
  }
};

/** GET /admin/inquiries/owners - who an inquiry can be assigned to. Names only. */
export const getInquiryOwners: RequestHandler = async (_req: Request, res: Response) => {
  try {
    const admins = await db
      .select({ id: adminTable.id, firstName: adminTable.firstName, lastName: adminTable.lastName })
      .from(adminTable)
      .orderBy(asc(adminTable.firstName), asc(adminTable.lastName));
    res.json({
      data: admins.map((a) => ({ id: a.id, name: adminDisplayName(a.firstName, a.lastName) ?? "" })),
    });
  } catch (error) {
    serverError(res, error, "getInquiryOwners", "Could not load admins");
  }
};

/** GET /admin/inquiries/:id - the inquiry and its history, oldest first. */
export const getInquiry: RequestHandler = async (req: Request, res: Response) => {
  const params = inquiryIdParamSchema.safeParse(req.params);
  if (!params.success) {
    validationError(res, params);
    return;
  }
  try {
    const [inquiry, activity] = await Promise.all([
      loadInquiry(params.data.id),
      db
        .select({
          activity: inquiryActivityTable,
          adminFirstName: adminTable.firstName,
          adminLastName: adminTable.lastName,
        })
        .from(inquiryActivityTable)
        .leftJoin(adminTable, eq(adminTable.id, inquiryActivityTable.adminId))
        .where(eq(inquiryActivityTable.inquiryId, params.data.id))
        .orderBy(asc(inquiryActivityTable.createdAt), asc(inquiryActivityTable.id)),
    ]);
    if (!inquiry) {
      res.status(404).json({ error: "Inquiry not found" });
      return;
    }
    res.json({
      data: {
        ...inquiry,
        activity: activity.map((a) =>
          serializeActivity(a.activity, adminDisplayName(a.adminFirstName, a.adminLastName)),
        ),
      },
    });
  } catch (error) {
    serverError(res, error, "getInquiry", "Could not load the inquiry");
  }
};

type PatchOutcome = "not_found" | "unknown_admin" | "ok";

/** PATCH /admin/inquiries/:id - status, owner and follow-up, each change logged. */
export const updateInquiry: RequestHandler = async (req: Request, res: Response) => {
  const params = inquiryIdParamSchema.safeParse(req.params);
  if (!params.success) {
    validationError(res, params);
    return;
  }
  const body = inquiryPatchSchema.safeParse(req.body ?? {});
  if (!body.success) {
    validationError(res, body);
    return;
  }
  const actingAdminId = req.auth!["ADMIN"]!.id;
  const id = params.data.id;
  const patch = body.data;

  try {
    const outcome = await db.transaction(async (tx): Promise<PatchOutcome> => {
      const [current] = await tx
        .select()
        .from(inquiryTable)
        .where(eq(inquiryTable.id, id))
        .for("update");
      if (!current) return "not_found";

      if (patch.assignedAdminId) {
        const [admin] = await tx
          .select({ id: adminTable.id })
          .from(adminTable)
          .where(eq(adminTable.id, patch.assignedAdminId));
        if (!admin) return "unknown_admin";
      }

      const set: Partial<typeof inquiryTable.$inferInsert> = {};
      const changes: { action: string; fromValue: string | null; toValue: string | null }[] = [];

      if (patch.status !== undefined && patch.status !== current.status) {
        set.status = patch.status;
        changes.push({ action: "status", fromValue: current.status, toValue: patch.status });
      }
      if (
        patch.assignedAdminId !== undefined &&
        patch.assignedAdminId !== (current.assignedAdminId ?? null)
      ) {
        set.assignedAdminId = patch.assignedAdminId;
        changes.push({
          action: "assigned",
          fromValue: current.assignedAdminId ?? null,
          toValue: patch.assignedAdminId,
        });
      }
      if (patch.followUpAt !== undefined) {
        const next = patch.followUpAt === null ? null : new Date(patch.followUpAt);
        const before = current.followUpAt ?? null;
        if ((next?.getTime() ?? null) !== (before?.getTime() ?? null)) {
          set.followUpAt = next;
          changes.push({
            action: "follow_up",
            fromValue: before ? before.toISOString() : null,
            toValue: next ? next.toISOString() : null,
          });
        }
      }

      if (changes.length === 0) return "ok";

      await tx.update(inquiryTable).set(set).where(eq(inquiryTable.id, id));
      // Explicit, strictly increasing times keep "oldest first" stable for
      // rows written in one transaction (now() would give them all one time).
      const base = Date.now();
      await tx.insert(inquiryActivityTable).values(
        changes.map((c, i) => ({
          inquiryId: id,
          adminId: actingAdminId,
          action: c.action,
          fromValue: c.fromValue,
          toValue: c.toValue,
          createdAt: new Date(base + i),
        })),
      );
      return "ok";
    });

    if (outcome === "not_found") {
      res.status(404).json({ error: "Inquiry not found" });
      return;
    }
    if (outcome === "unknown_admin") {
      res.status(400).json({
        error: "Validation Error",
        errors: [{ path: "assignedAdminId", message: "No admin with that id" }],
      });
      return;
    }
    debugLog("[updateInquiry] updated:", id);
    const updated = await loadInquiry(id);
    res.json({ data: updated });
  } catch (error) {
    serverError(res, error, "updateInquiry", "Could not update the inquiry");
  }
};

/** POST /admin/inquiries/:id/notes */
export const addInquiryNote: RequestHandler = async (req: Request, res: Response) => {
  const params = inquiryIdParamSchema.safeParse(req.params);
  if (!params.success) {
    validationError(res, params);
    return;
  }
  const body = inquiryNoteSchema.safeParse(req.body ?? {});
  if (!body.success) {
    validationError(res, body);
    return;
  }
  const actingAdminId = req.auth!["ADMIN"]!.id;

  try {
    const [inquiry] = await db
      .select({ id: inquiryTable.id })
      .from(inquiryTable)
      .where(eq(inquiryTable.id, params.data.id));
    if (!inquiry) {
      res.status(404).json({ error: "Inquiry not found" });
      return;
    }
    const [activity] = await db
      .insert(inquiryActivityTable)
      .values({
        inquiryId: inquiry.id,
        adminId: actingAdminId,
        action: "note",
        note: body.data.note,
        createdAt: new Date(),
      })
      .returning();
    const [admin] = await db
      .select({ firstName: adminTable.firstName, lastName: adminTable.lastName })
      .from(adminTable)
      .where(eq(adminTable.id, actingAdminId));
    debugLog("[addInquiryNote] note added:", activity.id);
    res.status(201).json({
      data: serializeActivity(activity, admin ? adminDisplayName(admin.firstName, admin.lastName) : null),
    });
  } catch (error) {
    serverError(res, error, "addInquiryNote", "Could not add the note");
  }
};
