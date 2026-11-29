import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { app } from "../../app";
import { db } from "../../db/connection";
import {
  trainingEnrolmentTable,
  trainingTable,
  transactionTable,
} from "../../db/schema";
import { transporter } from "../../utils/mailer";
import {
  adminToken,
  createAdmin,
  createPartner,
  createStudent,
  createTraining,
  partnerToken,
  resetDb,
} from "../../test/helpers";

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

const approveBody = () => ({
  decision: "approve",
  startDate: new Date(Date.now() + 7 * 86400000).toISOString(),
  endDate: new Date(Date.now() + 30 * 86400000).toISOString(),
  cut: 20,
});

async function setup() {
  const admin = await createAdmin();
  const partner = await createPartner({ approvedBy: admin.id });
  const auth = `Bearer ${await adminToken(admin)}`;
  return { admin, partner, auth };
}

async function rowOf(id: string) {
  const [row] = await db.select().from(trainingTable).where(eq(trainingTable.id, id));
  return row;
}

describe("POST /admin/trainings/:trainingId/decision", () => {
  beforeEach(async () => {
    await resetDb();
    vi.mocked(transporter.sendMail).mockClear();
  });
  afterAll(resetDb);

  it("rejects with a reason, then approve clears the rejection", async () => {
    const { admin, partner, auth } = await setup();
    const training = await createTraining(partner.id, { approvedBy: admin.id, cut: 20 });

    const deny = await request(app)
      .post(`/admin/trainings/${training.id}/decision`)
      .set("Authorization", auth)
      .send({ decision: "deny", reason: "  Syllabus is incomplete  " });
    expect(deny.status).toBe(200);
    expect(deny.body.message).toBe("Training approval was rejected ");

    const denied = await rowOf(training.id);
    expect(denied.approvedBy).toBeNull();
    expect(denied.rejectedAt).toBeInstanceOf(Date);
    expect(denied.rejectedBy).toBe(admin.id);
    expect(denied.rejectionReason).toBe("Syllabus is incomplete");

    const detail = await request(app).get(`/admin/trainings/${training.id}`).set("Authorization", auth);
    expect(detail.status).toBe(200);
    expect(detail.body.data.approvalStatus).toBe("rejected");
    expect(detail.body.data.rejectionReason).toBe("Syllabus is incomplete");
    expect(detail.body.data.rejectedAt).toEqual(expect.any(String));
    expect(detail.body.data.title).toBe(training.title);

    const list = await request(app).get("/admin/trainings").set("Authorization", auth);
    expect(list.status).toBe(200);
    const listed = list.body.data.find((t: { id: string }) => t.id === training.id);
    expect(listed.approvalStatus).toBe("rejected");
    expect(listed.rejectionReason).toBe("Syllabus is incomplete");
    expect(listed.rejectedAt).toEqual(expect.any(String));

    const body = approveBody();
    const approve = await request(app)
      .post(`/admin/trainings/${training.id}/decision`)
      .set("Authorization", auth)
      .send(body);
    expect(approve.status).toBe(200);
    expect(approve.body.message).toBe("Training is approved!");

    const approved = await rowOf(training.id);
    expect(approved.approvedBy).toBe(admin.id);
    expect(approved.rejectedAt).toBeNull();
    expect(approved.rejectedBy).toBeNull();
    expect(approved.rejectionReason).toBeNull();
    expect(approved.cut).toBe(20);
    expect(approved.startDate?.toISOString()).toBe(body.startDate);
    expect(approved.endDate?.toISOString()).toBe(body.endDate);

    const detail2 = await request(app).get(`/admin/trainings/${training.id}`).set("Authorization", auth);
    expect(detail2.body.data.approvalStatus).toBe("approved");
    expect(detail2.body.data.rejectionReason).toBeNull();
    expect(detail2.body.data.rejectedAt).toBeNull();
  });

  it("denies a pending course without a reason", async () => {
    const { admin, partner, auth } = await setup();
    const training = await createTraining(partner.id);
    const res = await request(app)
      .post(`/admin/trainings/${training.id}/decision`)
      .set("Authorization", auth)
      .send({ decision: "deny" });
    expect(res.status).toBe(200);
    const row = await rowOf(training.id);
    expect(row.approvedBy).toBeNull();
    expect(row.rejectedBy).toBe(admin.id);
    expect(row.rejectedAt).toBeInstanceOf(Date);
    expect(row.rejectionReason).toBeNull();
  });

  it("400 for a reason over 1000 characters", async () => {
    const { partner, auth } = await setup();
    const training = await createTraining(partner.id);
    const res = await request(app)
      .post(`/admin/trainings/${training.id}/decision`)
      .set("Authorization", auth)
      .send({ decision: "deny", reason: "a".repeat(1001) });
    expect(res.status).toBe(400);
    expect(res.body.errors[0].path).toBe("reason");
    expect((await rowOf(training.id)).rejectedAt).toBeNull();
  });

  it("404 for an unknown id", async () => {
    const { auth } = await setup();
    for (const body of [{ decision: "deny" }, approveBody()]) {
      const res = await request(app)
        .post(`/admin/trainings/${UNKNOWN_ID}/decision`)
        .set("Authorization", auth)
        .send(body);
      expect(res.status).toBe(404);
    }
  });

  it("401 without a token, 403 with a partner token", async () => {
    const { partner } = await setup();
    const training = await createTraining(partner.id);
    const none = await request(app).post(`/admin/trainings/${training.id}/decision`).send({ decision: "deny" });
    expect(none.status).toBe(401);
    const wrong = await request(app)
      .post(`/admin/trainings/${training.id}/decision`)
      .set("Authorization", `Bearer ${await partnerToken(partner)}`)
      .send({ decision: "deny" });
    expect(wrong.status).toBe(403);
    expect((await rowOf(training.id)).rejectedAt).toBeNull();
  });

  it("emails paid students once: only when an approved course is denied", async () => {
    const { admin, partner, auth } = await setup();
    const training = await createTraining(partner.id, { approvedBy: admin.id, cut: 20 });
    const paid = await createStudent();
    const unpaid = await createStudent();
    const [paidEnrolment] = await db
      .insert(trainingEnrolmentTable)
      .values({ userId: paid.id, trainingId: training.id, paidOn: new Date() })
      .returning();
    await db.insert(transactionTable).values({
      orderId: "order_paid",
      amount: "1500",
      status: "success",
      enrolmentId: paidEnrolment.id,
    });
    const [unpaidEnrolment] = await db
      .insert(trainingEnrolmentTable)
      .values({ userId: unpaid.id, trainingId: training.id })
      .returning();
    await db.insert(transactionTable).values({
      orderId: "order_unpaid",
      amount: "1500",
      status: "pending",
      enrolmentId: unpaidEnrolment.id,
    });
    const sendMail = vi.mocked(transporter.sendMail);

    const first = await request(app)
      .post(`/admin/trainings/${training.id}/decision`)
      .set("Authorization", auth)
      .send({ decision: "deny", reason: "Cancelled" });
    expect(first.status).toBe(200);
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0]).toMatchObject({ to: paid.email });

    const second = await request(app)
      .post(`/admin/trainings/${training.id}/decision`)
      .set("Authorization", auth)
      .send({ decision: "deny", reason: "Still cancelled" });
    expect(second.status).toBe(200);
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect((await rowOf(training.id)).rejectionReason).toBe("Still cancelled");
  });

  it("does not email when a pending course with paid students is denied", async () => {
    const { partner, auth } = await setup();
    const training = await createTraining(partner.id);
    const student = await createStudent();
    const [enrolment] = await db
      .insert(trainingEnrolmentTable)
      .values({ userId: student.id, trainingId: training.id, paidOn: new Date() })
      .returning();
    await db.insert(transactionTable).values({
      orderId: "order_paid",
      amount: "1500",
      status: "success",
      enrolmentId: enrolment.id,
    });
    const res = await request(app)
      .post(`/admin/trainings/${training.id}/decision`)
      .set("Authorization", auth)
      .send({ decision: "deny" });
    expect(res.status).toBe(200);
    expect(vi.mocked(transporter.sendMail)).not.toHaveBeenCalled();
  });
});

describe("POST /admin/trainings/:trainingId/category", () => {
  beforeEach(resetDb);
  afterAll(resetDb);

  it("updates the category without touching approval", async () => {
    const { admin, partner, auth } = await setup();
    const training = await createTraining(partner.id, { approvedBy: admin.id, cut: 20 });
    const res = await request(app)
      .post(`/admin/trainings/${training.id}/category`)
      .set("Authorization", auth)
      .send({ courseType: "Finishing School", category: "Class 11 - 12" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      message: "Category updated",
      data: { id: training.id, courseType: "Finishing School", category: "Class 11 - 12" },
    });
    const row = await rowOf(training.id);
    expect(row.courseType).toBe("Finishing School");
    expect(row.category).toBe("Class 11 - 12");
    expect(row.approvedBy).toBe(admin.id);
    expect(row.rejectedAt).toBeNull();
  });

  it("400 for a category that does not belong to the course type", async () => {
    const { partner, auth } = await setup();
    const training = await createTraining(partner.id);
    const res = await request(app)
      .post(`/admin/trainings/${training.id}/category`)
      .set("Authorization", auth)
      .send({ courseType: "Skill Development", category: "Undergraduate" });
    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual([{ path: "category", message: expect.any(String) }]);
    const bad = await request(app)
      .post(`/admin/trainings/${training.id}/category`)
      .set("Authorization", auth)
      .send({ courseType: "Bootcamp", category: "Industry Skills" });
    expect(bad.status).toBe(400);
    expect(bad.body.errors[0].path).toBe("courseType");
    const row = await rowOf(training.id);
    expect(row.courseType).toBe("Skill Development");
    expect(row.category).toBe("Industry Skills");
  });

  it("404 for an unknown id", async () => {
    const { auth } = await setup();
    const res = await request(app)
      .post(`/admin/trainings/${UNKNOWN_ID}/category`)
      .set("Authorization", auth)
      .send({ courseType: "Finishing School", category: "Undergraduate" });
    expect(res.status).toBe(404);
  });

  it("401 without a token, 403 with a partner token", async () => {
    const { partner } = await setup();
    const training = await createTraining(partner.id);
    const body = { courseType: "Finishing School", category: "Undergraduate" };
    const none = await request(app).post(`/admin/trainings/${training.id}/category`).send(body);
    expect(none.status).toBe(401);
    const wrong = await request(app)
      .post(`/admin/trainings/${training.id}/category`)
      .set("Authorization", `Bearer ${await partnerToken(partner)}`)
      .send(body);
    expect(wrong.status).toBe(403);
    expect((await rowOf(training.id)).courseType).toBe("Skill Development");
  });
});

describe("GET /admin/trainings filters", () => {
  beforeEach(resetDb);
  afterAll(resetDb);

  async function seed() {
    const ctx = await setup();
    const { admin, partner } = ctx;
    const approved = await createTraining(partner.id, {
      approvedBy: admin.id,
      courseType: "Skill Development",
      category: "Industry Skills",
    });
    const rejected = await createTraining(partner.id, {
      rejectedAt: new Date(),
      rejectedBy: admin.id,
      rejectionReason: "No",
      courseType: "Skill Development",
      category: "Professional Skills",
    });
    const pending = await createTraining(partner.id, {
      courseType: "Finishing School",
      category: "Undergraduate",
    });
    return { ...ctx, approved, rejected, pending };
  }

  const ids = (res: request.Response) =>
    (res.body.data as { id: string }[]).map((t) => t.id).sort();

  it("returns every course with courseType, category and approvalStatus when unfiltered", async () => {
    const { auth, approved, rejected, pending } = await seed();
    const res = await request(app).get("/admin/trainings").set("Authorization", auth);
    expect(res.status).toBe(200);
    expect(ids(res)).toEqual([approved.id, rejected.id, pending.id].sort());
    const byId = Object.fromEntries(res.body.data.map((t: { id: string }) => [t.id, t]));
    expect(byId[approved.id]).toMatchObject({
      courseType: "Skill Development",
      category: "Industry Skills",
      approvalStatus: "approved",
      rejectionReason: null,
      rejectedAt: null,
    });
    expect(byId[rejected.id]).toMatchObject({ approvalStatus: "rejected", rejectionReason: "No" });
    expect(byId[pending.id]).toMatchObject({ courseType: "Finishing School", approvalStatus: "pending" });
    // Existing fields are still there.
    expect(byId[approved.id].instructor).toMatchObject({ firstName: "Pat" });
    expect(byId[approved.id].enrolments).toEqual([]);
  });

  it("filters by courseType", async () => {
    const { auth, approved, rejected } = await seed();
    const res = await request(app)
      .get("/admin/trainings")
      .query({ courseType: "Skill Development" })
      .set("Authorization", auth);
    expect(res.status).toBe(200);
    expect(ids(res)).toEqual([approved.id, rejected.id].sort());
  });

  it("filters by category", async () => {
    const { auth, pending } = await seed();
    const res = await request(app)
      .get("/admin/trainings")
      .query({ category: "Undergraduate" })
      .set("Authorization", auth);
    expect(ids(res)).toEqual([pending.id]);
  });

  it("filters by approvalStatus", async () => {
    const { auth, approved, rejected, pending } = await seed();
    for (const [status, expected] of [
      ["approved", approved.id],
      ["rejected", rejected.id],
      ["pending", pending.id],
    ] as const) {
      const res = await request(app)
        .get("/admin/trainings")
        .query({ approvalStatus: status })
        .set("Authorization", auth);
      expect(res.status).toBe(200);
      expect(ids(res)).toEqual([expected]);
    }
  });

  it("combines filters", async () => {
    const { auth } = await seed();
    const res = await request(app)
      .get("/admin/trainings")
      .query({ courseType: "Skill Development", approvalStatus: "pending" })
      .set("Authorization", auth);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  it("adds academySkill to list and detail rows (null for a legacy pair)", async () => {
    const { auth, admin, partner, approved, rejected, pending } = await seed();
    const legacy = await createTraining(partner.id, {
      approvedBy: admin.id,
      courseType: "Skill Development",
      category: "Data Science",
    });
    const res = await request(app).get("/admin/trainings").set("Authorization", auth);
    const byId = Object.fromEntries(res.body.data.map((t: { id: string }) => [t.id, t]));
    expect(byId[approved.id].academySkill).toBe("Industry Skills");
    expect(byId[rejected.id].academySkill).toBe("Professional Skills");
    expect(byId[pending.id].academySkill).toBe("Finishing School");
    expect(byId[legacy.id].academySkill).toBeNull();
    expect(byId[legacy.id].approvalStatus).toBe("approved");

    const one = await request(app).get(`/admin/trainings/${pending.id}`).set("Authorization", auth);
    expect(one.status).toBe(200);
    expect(one.body.data).toMatchObject({
      academySkill: "Finishing School",
      approvalStatus: "pending",
      category: "Undergraduate",
    });
  });

  it("filters by skill=Finishing School across all four levels", async () => {
    const { auth, admin, partner, pending } = await seed();
    const pg = await createTraining(partner.id, {
      approvedBy: admin.id,
      courseType: "Finishing School",
      category: "Postgraduate",
    });
    await createTraining(partner.id, { courseType: "Finishing School", category: "Industry Skills" });
    const res = await request(app)
      .get("/admin/trainings")
      .query({ skill: "Finishing School" })
      .set("Authorization", auth);
    expect(res.status).toBe(200);
    expect(ids(res)).toEqual([pending.id, pg.id].sort());
    for (const t of res.body.data) expect(t.academySkill).toBe("Finishing School");
  });

  it("filters by skill for the two Skill Development programmes", async () => {
    const { auth, approved, rejected } = await seed();
    const industry = await request(app)
      .get("/admin/trainings")
      .query({ skill: "Industry Skills" })
      .set("Authorization", auth);
    expect(ids(industry)).toEqual([approved.id]);
    const professional = await request(app)
      .get("/admin/trainings")
      .query({ skill: "Professional Skills" })
      .set("Authorization", auth);
    expect(ids(professional)).toEqual([rejected.id]);
  });

  it("combines skill with approvalStatus", async () => {
    const { auth, admin, partner, pending } = await seed();
    await createTraining(partner.id, {
      approvedBy: admin.id,
      courseType: "Finishing School",
      category: "Class 8 - 10",
    });
    const res = await request(app)
      .get("/admin/trainings")
      .query({ skill: "Finishing School", approvalStatus: "pending" })
      .set("Authorization", auth);
    expect(res.status).toBe(200);
    expect(ids(res)).toEqual([pending.id]);
  });

  it("400 for an unknown skill", async () => {
    const { auth } = await seed();
    const res = await request(app)
      .get("/admin/trainings")
      .query({ skill: "Skill Development" })
      .set("Authorization", auth);
    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual([
      {
        path: "skill",
        message: "Skill must be one of: Industry Skills, Professional Skills, Finishing School",
      },
    ]);
  });

  it("400 for an unknown approvalStatus", async () => {
    const { auth } = await seed();
    const res = await request(app)
      .get("/admin/trainings")
      .query({ approvalStatus: "denied" })
      .set("Authorization", auth);
    expect(res.status).toBe(400);
    expect(res.body.errors[0].path).toBe("approvalStatus");
  });
});
