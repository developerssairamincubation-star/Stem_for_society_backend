import { asc, eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../app";
import { db } from "../../db/connection";
import { inquiryActivityTable, inquiryTable } from "../../db/schema";
import {
  adminToken,
  createAdmin,
  createPartner,
  partnerToken,
  resetDb,
} from "../../test/helpers";
import { todayInKolkata } from "../enquiry/validation";

type Admin = Awaited<ReturnType<typeof createAdmin>>;

const DAY = 86400000;
const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

function inDays(days: number): string {
  const d = new Date(`${todayInKolkata()}T00:00:00Z`);
  return new Date(d.getTime() + days * DAY).toISOString().slice(0, 10);
}

let seq = 0;
async function insertInquiry(overrides: Partial<typeof inquiryTable.$inferInsert> = {}) {
  seq += 1;
  const [row] = await db
    .insert(inquiryTable)
    .values({
      kind: "institution",
      plan: "foundation",
      name: `Person ${seq}`,
      organisationName: `Org ${seq}`,
      email: `person${seq}@example.org`,
      phone: "9876543210",
      ...overrides,
    })
    .returning();
  return row;
}

describe("admin inquiries", () => {
  let admin: Admin;
  let other: Admin;
  let auth: string;

  beforeEach(async () => {
    await resetDb();
    admin = await createAdmin("Asha", "Admin");
    other = await createAdmin("Bala", "Ops");
    auth = `Bearer ${await adminToken(admin)}`;
  });
  afterAll(resetDb);

  const get = (path: string) => request(app).get(`/admin/inquiries${path}`).set("Authorization", auth);

  describe("access", () => {
    it("401 without a token and 403 for a partner on every route", async () => {
      const partner = await createPartner();
      const partnerAuth = `Bearer ${await partnerToken(partner)}`;
      const inquiry = await insertInquiry();
      const calls = [
        () => request(app).get("/admin/inquiries"),
        () => request(app).get("/admin/inquiries/summary"),
        () => request(app).get("/admin/inquiries/schedule"),
        () => request(app).get("/admin/inquiries/owners"),
        () => request(app).get(`/admin/inquiries/${inquiry.id}`),
        () => request(app).patch(`/admin/inquiries/${inquiry.id}`).send({ status: "closed" }),
        () => request(app).post(`/admin/inquiries/${inquiry.id}/notes`).send({ note: "x" }),
      ];
      for (const call of calls) {
        const none = await call();
        expect(none.status).toBe(401);
        const wrong = await call().set("Authorization", partnerAuth);
        expect(wrong.status).toBe(403);
      }
      const [row] = await db.select().from(inquiryTable).where(eq(inquiryTable.id, inquiry.id));
      expect(row.status).toBe("new");
      expect(await db.select().from(inquiryActivityTable)).toHaveLength(0);
    });
  });

  describe("GET /", () => {
    it("pages newest first with a total", async () => {
      const base = Date.now() - 100 * 60000;
      for (let i = 0; i < 25; i++) {
        await insertInquiry({ name: `Paged ${i}`, createdAt: new Date(base + i * 60000) });
      }
      const page3 = await get("/?pageSize=10&page=3");
      expect(page3.status).toBe(200);
      expect(page3.body).toMatchObject({ page: 3, pageSize: 10, total: 25 });
      expect(page3.body.data).toHaveLength(5);
      expect(page3.body.data.map((r: { name: string }) => r.name)).toEqual([
        "Paged 4",
        "Paged 3",
        "Paged 2",
        "Paged 1",
        "Paged 0",
      ]);

      const first = await get("/");
      expect(first.body).toMatchObject({ page: 1, pageSize: 20, total: 25 });
      expect(first.body.data).toHaveLength(20);
      expect(first.body.data[0].name).toBe("Paged 24");
    });

    it("returns the full inquiry shape with the owner's name", async () => {
      await insertInquiry({ assignedAdminId: admin.id });
      const res = await get("/");
      const [item] = res.body.data;
      expect(Object.keys(item).sort()).toEqual(
        [
          "id", "kind", "plan", "status", "name", "designation", "department", "organisationName",
          "organisationType", "website", "email", "phone", "countryCode", "address", "city", "state",
          "collaborationInterest", "activities", "preferredDate", "preferredTime", "message", "sourcePage",
          "assignedAdminId", "assignedAdminName", "convertedPartnerId", "followUpAt", "createdAt", "updatedAt",
        ].sort(),
      );
      expect(item.assignedAdminId).toBe(admin.id);
      expect(item.assignedAdminName).toBe("Asha Admin");
      expect(item.designation).toBeNull();
      expect(item.followUpAt).toBeNull();
    });

    it("filters by kind, plan, status and owner", async () => {
      const a = await insertInquiry({ plan: "foundation", status: "new", assignedAdminId: admin.id });
      const b = await insertInquiry({ plan: "custom", status: "contacted", assignedAdminId: other.id });
      const c = await insertInquiry({ kind: "partner", plan: null, status: "contacted" });

      const ids = async (qs: string) => {
        const res = await get(`/?${qs}`);
        expect(res.status).toBe(200);
        return res.body.data.map((r: { id: string }) => r.id).sort();
      };
      expect(await ids("kind=partner")).toEqual([c.id]);
      expect(await ids("kind=institution")).toEqual([a.id, b.id].sort());
      expect(await ids("plan=custom")).toEqual([b.id]);
      expect(await ids("status=contacted")).toEqual([b.id, c.id].sort());
      expect(await ids(`owner=${admin.id}`)).toEqual([a.id]);
      expect(await ids("owner=none")).toEqual([c.id]);
      expect(await ids("kind=institution&status=contacted")).toEqual([b.id]);
    });

    it("filters by created date range, inclusive of the whole 'to' day (India time)", async () => {
      // 2026-03-10 23:00 IST and 2026-03-11 00:30 IST.
      const late = await insertInquiry({ createdAt: new Date("2026-03-10T17:30:00Z") });
      const early = await insertInquiry({ createdAt: new Date("2026-03-10T19:00:00Z") });
      const later = await insertInquiry({ createdAt: new Date("2026-03-15T06:00:00Z") });

      const ids = async (qs: string) =>
        (await get(`/?${qs}`)).body.data.map((r: { id: string }) => r.id).sort();
      expect(await ids("from=2026-03-10&to=2026-03-10")).toEqual([late.id]);
      expect(await ids("from=2026-03-11")).toEqual([early.id, later.id].sort());
      expect(await ids("to=2026-03-11")).toEqual([late.id, early.id].sort());
      expect(await ids("from=2026-03-12&to=2026-03-15")).toEqual([later.id]);
    });

    it("searches name, email and organisation case-insensitively, with wildcards escaped", async () => {
      const byName = await insertInquiry({ name: "Meera Krishnan", organisationName: "Alpha" });
      const byEmail = await insertInquiry({ email: "contact@zenith.example", organisationName: "Beta" });
      const byOrg = await insertInquiry({ organisationName: "Krishna Institute of Science" });
      const percent = await insertInquiry({ organisationName: "100% Science" });

      const ids = async (q: string) =>
        (await get(`/?q=${encodeURIComponent(q)}`)).body.data.map((r: { id: string }) => r.id).sort();
      expect(await ids("MEERA")).toEqual([byName.id]);
      expect(await ids("Zenith")).toEqual([byEmail.id]);
      expect(await ids("krishna")).toEqual([byName.id, byOrg.id].sort());
      expect(await ids("100%")).toEqual([percent.id]);
      expect(await ids("%")).toEqual([percent.id]);
      expect(await ids("_")).toEqual([]);
    });

    it("rejects bad query values with the validation shape", async () => {
      for (const qs of ["kind=x", "status=done", "owner=abc", "pageSize=101", "page=0", "from=2026-02-30"]) {
        const res = await get(`/?${qs}`);
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Validation Error");
        expect(res.body.errors[0]).toEqual({ path: expect.any(String), message: expect.any(String) });
      }
    });
  });

  it("GET /summary has every key and counts overdue follow-ups", async () => {
    const empty = await get("/summary");
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({
      byKind: { institution: 0, partner: 0 },
      byPlan: {
        foundation: 0,
        "career-launch": 0,
        "leadership-thinking": 0,
        "innovator-entrepreneur": 0,
        custom: 0,
      },
      byStatus: { new: 0, in_progress: 0, contacted: 0, completed: 0, closed: 0 },
      overdueFollowUps: 0,
      byKindStatus: {
        institution: { new: 0, in_progress: 0, contacted: 0, completed: 0, closed: 0 },
        partner: { new: 0, in_progress: 0, contacted: 0, completed: 0, closed: 0 },
      },
      overdueByKind: { institution: 0, partner: 0 },
      last30DaysByKind: { institution: 0, partner: 0 },
      convertedPartners: 0,
    });

    const past = new Date(Date.now() - DAY);
    const future = new Date(Date.now() + DAY);
    await insertInquiry({ plan: "foundation", followUpAt: past }); // overdue
    await insertInquiry({ plan: "foundation", status: "in_progress", followUpAt: past }); // overdue
    await insertInquiry({ plan: "custom", status: "completed", followUpAt: past }); // done: not overdue
    await insertInquiry({ plan: "career-launch", status: "closed", followUpAt: past }); // closed: not overdue
    await insertInquiry({ plan: "custom", followUpAt: future }); // not yet due
    await insertInquiry({ kind: "partner", plan: null, status: "contacted" });

    const res = await get("/summary");
    expect(res.body).toEqual({
      byKind: { institution: 5, partner: 1 },
      byPlan: {
        foundation: 2,
        "career-launch": 1,
        "leadership-thinking": 0,
        "innovator-entrepreneur": 0,
        custom: 2,
      },
      byStatus: { new: 2, in_progress: 1, contacted: 1, completed: 1, closed: 1 },
      overdueFollowUps: 2,
      byKindStatus: {
        institution: { new: 2, in_progress: 1, contacted: 0, completed: 1, closed: 1 },
        partner: { new: 0, in_progress: 0, contacted: 1, completed: 0, closed: 0 },
      },
      overdueByKind: { institution: 2, partner: 0 },
      last30DaysByKind: { institution: 5, partner: 1 },
      convertedPartners: 0,
    });
  });

  it("GET /summary breaks counts down by kind: status, overdue, last 30 days, converted partners", async () => {
    const past = new Date(Date.now() - DAY);
    const future = new Date(Date.now() + DAY);
    const partnerUser = await createPartner();

    // Institution
    await insertInquiry({ plan: "foundation", followUpAt: past }); // overdue
    await insertInquiry({ plan: "custom", status: "contacted", followUpAt: future }); // not yet due
    await insertInquiry({ plan: "custom", status: "closed", followUpAt: past }); // closed: not overdue
    await insertInquiry({ plan: "career-launch", createdAt: new Date(Date.now() - 40 * DAY) }); // old
    // Partner
    const partnerBase = { kind: "partner" as const, plan: null };
    await insertInquiry({ ...partnerBase, status: "in_progress", followUpAt: past }); // overdue
    await insertInquiry({ ...partnerBase, status: "contacted", followUpAt: past }); // overdue
    await insertInquiry({ ...partnerBase, status: "completed", followUpAt: past }); // done: not overdue
    await insertInquiry({
      ...partnerBase,
      status: "completed",
      convertedPartnerId: partnerUser.id,
      createdAt: new Date(Date.now() - 40 * DAY), // old, but converted still counts
    });
    await insertInquiry({ ...partnerBase }); // new, no follow-up

    const res = await get("/summary");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      byKind: { institution: 4, partner: 5 },
      byPlan: {
        foundation: 1,
        "career-launch": 1,
        "leadership-thinking": 0,
        "innovator-entrepreneur": 0,
        custom: 2,
      },
      byStatus: { new: 3, in_progress: 1, contacted: 2, completed: 2, closed: 1 },
      overdueFollowUps: 3,
      byKindStatus: {
        institution: { new: 2, in_progress: 0, contacted: 1, completed: 0, closed: 1 },
        partner: { new: 1, in_progress: 1, contacted: 1, completed: 2, closed: 0 },
      },
      overdueByKind: { institution: 1, partner: 2 },
      last30DaysByKind: { institution: 3, partner: 4 },
      convertedPartners: 1,
    });
  });

  it("GET /schedule returns preferred dates and follow-ups in range, earliest first", async () => {
    const meetingIn3 = await insertInquiry({ preferredDate: inDays(3), name: "Meeting in 3" });
    const followIn1 = await insertInquiry({
      followUpAt: new Date(`${inDays(1)}T10:00:00+05:30`),
      name: "Follow-up in 1",
    });
    const both = await insertInquiry({
      preferredDate: inDays(40), // out of the default range
      followUpAt: new Date(`${inDays(2)}T09:00:00+05:30`),
      name: "Follow-up in 2",
    });
    await insertInquiry({ preferredDate: inDays(-2), name: "Past meeting" });
    await insertInquiry({ preferredDate: inDays(45), name: "Far meeting" });
    await insertInquiry({ name: "No dates" });

    const res = await get("/schedule");
    expect(res.status).toBe(200);
    expect(res.body.data.map((r: { id: string }) => r.id)).toEqual([followIn1.id, both.id, meetingIn3.id]);

    const custom = await get(`/schedule?from=${inDays(-3)}&to=${inDays(45)}`);
    expect(custom.body.data.map((r: { name: string }) => r.name)).toEqual([
      "Past meeting",
      "Follow-up in 1",
      "Follow-up in 2",
      "Meeting in 3",
      "Far meeting",
    ]);

    const oneDay = await get(`/schedule?from=${inDays(3)}&to=${inDays(3)}`);
    expect(oneDay.body.data.map((r: { id: string }) => r.id)).toEqual([meetingIn3.id]);

    expect((await get("/schedule?from=nope")).status).toBe(400);
    expect((await get(`/schedule?from=${inDays(5)}&to=${inDays(1)}`)).status).toBe(400);
  });

  it("GET /owners lists every admin by name, without emails", async () => {
    const res = await get("/owners");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      { id: admin.id, name: "Asha Admin" },
      { id: other.id, name: "Bala Ops" },
    ]);
    expect(JSON.stringify(res.body)).not.toContain("@");
  });

  describe("GET /:id", () => {
    it("returns the inquiry with its activity oldest first", async () => {
      const inquiry = await insertInquiry({ assignedAdminId: other.id });
      const t = Date.now();
      await db.insert(inquiryActivityTable).values([
        { inquiryId: inquiry.id, action: "note", note: "second", adminId: admin.id, createdAt: new Date(t - 1000) },
        { inquiryId: inquiry.id, action: "received", toValue: "new", createdAt: new Date(t - 5000) },
        { inquiryId: inquiry.id, action: "note", note: "third", adminId: other.id, createdAt: new Date(t) },
      ]);
      const res = await get(`/${inquiry.id}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ id: inquiry.id, assignedAdminName: "Bala Ops" });
      expect(res.body.data.activity.map((a: { action: string; note: string | null }) => [a.action, a.note])).toEqual([
        ["received", null],
        ["note", "second"],
        ["note", "third"],
      ]);
      expect(res.body.data.activity[0]).toEqual({
        id: expect.any(String),
        action: "received",
        fromValue: null,
        toValue: "new",
        note: null,
        adminId: null,
        adminName: null,
        createdAt: expect.any(String),
      });
      expect(res.body.data.activity[1]).toMatchObject({ adminId: admin.id, adminName: "Asha Admin" });
    });

    it("400 for a bad id, 404 for an unknown one", async () => {
      const bad = await get("/not-a-uuid");
      expect(bad.status).toBe(400);
      expect(bad.body.error).toBe("Validation Error");
      expect((await get(`/${UNKNOWN_ID}`)).status).toBe(404);
    });
  });

  describe("PATCH /:id", () => {
    const patch = (id: string, body: unknown) =>
      request(app).patch(`/admin/inquiries/${id}`).set("Authorization", auth).send(body as object);

    const activityOf = (id: string) =>
      db
        .select()
        .from(inquiryActivityTable)
        .where(eq(inquiryActivityTable.inquiryId, id))
        .orderBy(asc(inquiryActivityTable.createdAt));

    it("writes one activity row per changed field, attributed to the acting admin", async () => {
      const inquiry = await insertInquiry();
      const followUpAt = "2026-12-15T04:30:00.000Z";
      const res = await patch(inquiry.id, { status: "in_progress", assignedAdminId: other.id, followUpAt });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        id: inquiry.id,
        status: "in_progress",
        assignedAdminId: other.id,
        assignedAdminName: "Bala Ops",
        followUpAt,
      });

      const rows = await activityOf(inquiry.id);
      expect(rows.map((r) => [r.action, r.fromValue, r.toValue, r.adminId])).toEqual([
        ["status", "new", "in_progress", admin.id],
        ["assigned", null, other.id, admin.id],
        ["follow_up", null, followUpAt, admin.id],
      ]);

      // Same values again (follow-up in another offset): nothing changes, nothing logged.
      const same = await patch(inquiry.id, {
        status: "in_progress",
        assignedAdminId: other.id,
        followUpAt: "2026-12-15T10:00:00+05:30",
      });
      expect(same.status).toBe(200);
      expect(await activityOf(inquiry.id)).toHaveLength(3);

      // Only the status differs: one row.
      const one = await patch(inquiry.id, { status: "contacted", assignedAdminId: other.id });
      expect(one.status).toBe(200);
      const after = await activityOf(inquiry.id);
      expect(after).toHaveLength(4);
      expect(after[3]).toMatchObject({ action: "status", fromValue: "in_progress", toValue: "contacted" });

      // Clearing owner and follow-up.
      const cleared = await patch(inquiry.id, { assignedAdminId: null, followUpAt: null });
      expect(cleared.body.data).toMatchObject({ assignedAdminId: null, assignedAdminName: null, followUpAt: null });
      const final = await activityOf(inquiry.id);
      expect(final.slice(4).map((r) => [r.action, r.fromValue, r.toValue])).toEqual([
        ["assigned", other.id, null],
        ["follow_up", followUpAt, null],
      ]);
    });

    it("404 for an unknown inquiry, 400 for an unknown admin, an empty body or a bad value", async () => {
      const inquiry = await insertInquiry();
      expect((await patch(UNKNOWN_ID, { status: "closed" })).status).toBe(404);

      const unknownAdmin = await patch(inquiry.id, { assignedAdminId: UNKNOWN_ID });
      expect(unknownAdmin.status).toBe(400);
      expect(unknownAdmin.body.errors[0].path).toBe("assignedAdminId");

      const empty = await patch(inquiry.id, {});
      expect(empty.status).toBe(400);
      expect(empty.body.error).toBe("Validation Error");

      expect((await patch(inquiry.id, { status: "done" })).status).toBe(400);
      expect((await patch("nope", { status: "closed" })).status).toBe(400);

      const [row] = await db.select().from(inquiryTable).where(eq(inquiryTable.id, inquiry.id));
      expect(row.assignedAdminId).toBeNull();
      expect(await activityOf(inquiry.id)).toHaveLength(0);
    });
  });

  describe("POST /:id/notes", () => {
    const note = (id: string, body: unknown) =>
      request(app).post(`/admin/inquiries/${id}/notes`).set("Authorization", auth).send(body as object);

    it("adds a note activity", async () => {
      const inquiry = await insertInquiry();
      const res = await note(inquiry.id, { note: "  Called the principal.  " });
      expect(res.status).toBe(201);
      expect(res.body.data).toEqual({
        id: expect.any(String),
        action: "note",
        fromValue: null,
        toValue: null,
        note: "Called the principal.",
        adminId: admin.id,
        adminName: "Asha Admin",
        createdAt: expect.any(String),
      });
      const rows = await db
        .select()
        .from(inquiryActivityTable)
        .where(eq(inquiryActivityTable.inquiryId, inquiry.id));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ action: "note", note: "Called the principal.", adminId: admin.id });
    });

    it("404 for an unknown inquiry, 400 for a blank note", async () => {
      const inquiry = await insertInquiry();
      expect((await note(UNKNOWN_ID, { note: "x" })).status).toBe(404);
      const blank = await note(inquiry.id, { note: "   " });
      expect(blank.status).toBe(400);
      expect(blank.body.error).toBe("Validation Error");
      expect((await note(inquiry.id, { note: "x".repeat(2001) })).status).toBe(400);
    });
  });
});
