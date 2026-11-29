import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { app } from "../../app";
import { db } from "../../db/connection";
import { inquiryTable, instructorTable } from "../../db/schema";
import {
  adminToken,
  createAdmin,
  createPartner,
  createTraining,
  partnerToken,
  resetDb,
} from "../../test/helpers";

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

async function rowOf(id: string) {
  const [row] = await db.select().from(instructorTable).where(eq(instructorTable.id, id));
  return row;
}

describe("POST /admin/partners/:partnerId/decision", () => {
  beforeEach(resetDb);
  afterAll(resetDb);

  it("rejects with a reason, then approve clears the rejection", async () => {
    const admin = await createAdmin();
    const partner = await createPartner({ approvedBy: admin.id });
    const auth = `Bearer ${await adminToken(admin)}`;

    const deny = await request(app)
      .post(`/admin/partners/${partner.id}/decision`)
      .set("Authorization", auth)
      .send({ decision: "deny", reason: " Missing credentials " });
    expect(deny.status).toBe(200);
    expect(deny.body.message).toBe("Partner request denied");

    const denied = await rowOf(partner.id);
    expect(denied.approvedBy).toBeNull();
    expect(denied.rejectedAt).toBeInstanceOf(Date);
    expect(denied.rejectedBy).toBe(admin.id);
    expect(denied.rejectionReason).toBe("Missing credentials");

    const detail = await request(app).get(`/admin/partners/${partner.id}`).set("Authorization", auth);
    expect(detail.status).toBe(200);
    expect(detail.body.data).toMatchObject({
      id: partner.id,
      approvalStatus: "rejected",
      rejectionReason: "Missing credentials",
      rejectedAt: expect.any(String),
      payoutEligibility: "no-data",
    });
    expect(detail.body.data.hash).toBeUndefined();

    const list = await request(app).get("/admin/partners").set("Authorization", auth);
    expect(list.status).toBe(200);
    const listed = list.body.data.find((p: { id: string }) => p.id === partner.id);
    expect(listed).toMatchObject({
      approvalStatus: "rejected",
      rejectionReason: "Missing credentials",
      rejectedAt: expect.any(String),
      trainings: [],
    });
    expect(listed.hash).toBeUndefined();

    const approve = await request(app)
      .post(`/admin/partners/${partner.id}/decision`)
      .set("Authorization", auth)
      .send({ decision: "approve" });
    expect(approve.status).toBe(200);
    expect(approve.body.message).toBe("Partner approval successful!");

    const approved = await rowOf(partner.id);
    expect(approved.approvedBy).toBe(admin.id);
    expect(approved.rejectedAt).toBeNull();
    expect(approved.rejectedBy).toBeNull();
    expect(approved.rejectionReason).toBeNull();

    const detail2 = await request(app).get(`/admin/partners/${partner.id}`).set("Authorization", auth);
    expect(detail2.body.data).toMatchObject({
      approvalStatus: "approved",
      rejectionReason: null,
      rejectedAt: null,
    });
  });

  it("denies a pending partner without a reason", async () => {
    const admin = await createAdmin();
    const partner = await createPartner();
    const res = await request(app)
      .post(`/admin/partners/${partner.id}/decision`)
      .set("Authorization", `Bearer ${await adminToken(admin)}`)
      .send({ decision: "deny" });
    expect(res.status).toBe(200);
    const row = await rowOf(partner.id);
    expect(row.rejectedAt).toBeInstanceOf(Date);
    expect(row.rejectedBy).toBe(admin.id);
    expect(row.rejectionReason).toBeNull();
  });

  it("400 for a bad decision or an over-long reason, keeping the old error field", async () => {
    const admin = await createAdmin();
    const partner = await createPartner();
    const auth = `Bearer ${await adminToken(admin)}`;
    const bad = await request(app)
      .post(`/admin/partners/${partner.id}/decision`)
      .set("Authorization", auth)
      .send({ decision: "maybe" });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe("Invalid choice!");
    const long = await request(app)
      .post(`/admin/partners/${partner.id}/decision`)
      .set("Authorization", auth)
      .send({ decision: "deny", reason: "x".repeat(1001) });
    expect(long.status).toBe(400);
    expect(long.body.errors[0].path).toBe("reason");
    expect((await rowOf(partner.id)).rejectedAt).toBeNull();
  });

  it("404 for an unknown id", async () => {
    const admin = await createAdmin();
    const res = await request(app)
      .post(`/admin/partners/${UNKNOWN_ID}/decision`)
      .set("Authorization", `Bearer ${await adminToken(admin)}`)
      .send({ decision: "approve" });
    expect(res.status).toBe(404);
  });

  it("401 without a token, 403 with a partner token", async () => {
    const partner = await createPartner();
    const none = await request(app).post(`/admin/partners/${partner.id}/decision`).send({ decision: "approve" });
    expect(none.status).toBe(401);
    const wrong = await request(app)
      .post(`/admin/partners/${partner.id}/decision`)
      .set("Authorization", `Bearer ${await partnerToken(partner)}`)
      .send({ decision: "approve" });
    expect(wrong.status).toBe(403);
    expect((await rowOf(partner.id)).approvedBy).toBeNull();
  });
});

describe("GET /admin/partners/:partnerId", () => {
  beforeEach(resetDb);
  afterAll(resetDb);

  it("inquiryId is null when no inquiry was converted to this partner", async () => {
    const admin = await createAdmin();
    const partner = await createPartner();
    const other = await createPartner();
    await db.insert(inquiryTable).values({
      kind: "partner",
      email: "someone@test.local",
      phone: "9000000000",
      convertedPartnerId: other.id,
    });
    const res = await request(app)
      .get(`/admin/partners/${partner.id}`)
      .set("Authorization", `Bearer ${await adminToken(admin)}`);
    expect(res.status).toBe(200);
    expect(res.body.data.inquiryId).toBeNull();
  });

  it("inquiryId is the newest linked inquiry", async () => {
    const admin = await createAdmin();
    const partner = await createPartner();
    const [older] = await db
      .insert(inquiryTable)
      .values({
        kind: "partner",
        email: "a@test.local",
        phone: "9000000001",
        convertedPartnerId: partner.id,
        createdAt: new Date(Date.now() - 86400000),
      })
      .returning();
    const [newer] = await db
      .insert(inquiryTable)
      .values({
        kind: "institution",
        email: "b@test.local",
        phone: "9000000002",
        convertedPartnerId: partner.id,
        createdAt: new Date(),
      })
      .returning();
    expect(older.id).not.toBe(newer.id);
    const res = await request(app)
      .get(`/admin/partners/${partner.id}`)
      .set("Authorization", `Bearer ${await adminToken(admin)}`);
    expect(res.status).toBe(200);
    expect(res.body.data.inquiryId).toBe(newer.id);
  });

  it("nested trainings carry approvalStatus", async () => {
    const admin = await createAdmin();
    const partner = await createPartner({ approvedBy: admin.id });
    const approved = await createTraining(partner.id, { approvedBy: admin.id });
    const rejected = await createTraining(partner.id, { rejectedAt: new Date(), rejectedBy: admin.id });
    const pending = await createTraining(partner.id);
    const res = await request(app)
      .get(`/admin/partners/${partner.id}`)
      .set("Authorization", `Bearer ${await adminToken(admin)}`);
    expect(res.status).toBe(200);
    expect(res.body.data.approvalStatus).toBe("approved");
    const status = Object.fromEntries(
      res.body.data.trainings.map((t: { id: string; approvalStatus: string }) => [t.id, t.approvalStatus]),
    );
    expect(status).toEqual({
      [approved.id]: "approved",
      [rejected.id]: "rejected",
      [pending.id]: "pending",
    });
    expect(res.body.data.trainings[0].enrolments).toEqual([]);
  });

  it("404 for an unknown partner", async () => {
    const admin = await createAdmin();
    const res = await request(app)
      .get(`/admin/partners/${UNKNOWN_ID}`)
      .set("Authorization", `Bearer ${await adminToken(admin)}`);
    expect(res.status).toBe(404);
  });
});
