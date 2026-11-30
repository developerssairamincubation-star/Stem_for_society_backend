import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Pre-launch fixes: OTP recipient validation, unapproved courses not being for
 * sale, "already enrolled" surviving a price change, the webhook body cap and
 * Google sign-in requiring a Google identity.
 *
 * Nothing here may reach Gmail, Razorpay or Supabase, so all three are mocked.
 */
const sendMail = vi.hoisted(() => vi.fn().mockResolvedValue({}));
const createOrder = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ id: "order_test_1" }),
);
const getUser = vi.hoisted(() => vi.fn());

vi.mock("../utils/mailer", () => ({ transporter: { sendMail } }));
vi.mock("../razporpay", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../razporpay")>()),
  razorpay: { orders: { create: createOrder } },
}));
vi.mock("../supabase", () => ({ supabase: { auth: { getUser } } }));

import { app } from "../app";
import { db } from "../db/connection";
import { trainingEnrolmentTable, transactionTable } from "../db/schema";
import {
  createAdmin,
  createPartner,
  createStudent,
  createTraining,
  freshIp,
  resetDb,
  studentToken,
} from "./helpers";

beforeEach(async () => {
  await resetDb();
  sendMail.mockClear();
  createOrder.mockClear();
  getUser.mockReset();
});
afterAll(resetDb);

describe("POST /email/sendOTP only mails one valid address", () => {
  const send = (body: object) =>
    request(app).post("/email/sendOTP").set("X-Forwarded-For", freshIp()).send(body);

  it.each([
    "a@test.local, b@test.local",
    "Someone <a@test.local>",
    "not an email",
    "",
  ])("rejects %j without sending mail", async (email) => {
    const res = await send({ email });
    expect(res.status).toBe(400);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("still sends for a normal address, with the extra fields the forms send", async () => {
    const res = await send({
      email: "Person@Test.Local",
      mobile: 9876543210,
      institutionName: null,
    });
    expect(res.status).toBe(200);
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0].to).toBe("person@test.local");
  });

  it("resetOTP rejects a list too", async () => {
    const res = await request(app)
      .post("/email/resetOTP")
      .set("X-Forwarded-For", freshIp())
      .send({ email: "a@test.local,b@test.local" });
    expect(res.status).toBe(400);
    expect(sendMail).not.toHaveBeenCalled();
  });
});

describe("POST /payments/create", () => {
  const create = async (trainingId: string) => {
    const student = await createStudent();
    return {
      student,
      res: await request(app)
        .post("/payments/create")
        .set("X-Forwarded-For", freshIp())
        .set("Authorization", `Bearer ${await studentToken(student)}`)
        .send({ trainingId }),
    };
  };

  it("will not sell a course that is not approved", async () => {
    const partner = await createPartner();
    const draft = await createTraining(partner.id);
    const { res } = await create(draft.id);
    expect(res.status).toBe(404);
    expect(createOrder).not.toHaveBeenCalled();
  });

  it("will not sell a rejected course", async () => {
    const partner = await createPartner();
    const admin = await createAdmin();
    const rejected = await createTraining(partner.id, {
      approvedBy: admin.id,
      rejectedAt: new Date(),
    });
    const { res } = await create(rejected.id);
    expect(res.status).toBe(404);
    expect(createOrder).not.toHaveBeenCalled();
  });

  it("sells an approved course", async () => {
    const partner = await createPartner();
    const admin = await createAdmin();
    const course = await createTraining(partner.id, { approvedBy: admin.id });
    const { res } = await create(course.id);
    expect(res.status).toBe(200);
    expect(res.body.data.orderId).toBe("order_test_1");
  });

  it("does not charge again after the price changes", async () => {
    const partner = await createPartner();
    const admin = await createAdmin();
    const course = await createTraining(partner.id, {
      approvedBy: admin.id,
      cost: "2000.00",
    });
    const student = await createStudent();
    const [enrolment] = await db
      .insert(trainingEnrolmentTable)
      .values({ trainingId: course.id, userId: student.id })
      .returning();
    // Paid the old price of 1500.
    await db.insert(transactionTable).values({
      amount: "1500.00",
      enrolmentId: enrolment.id,
      status: "success",
      txnNo: "txn_old_price",
      orderId: "order_old",
    });
    const res = await request(app)
      .post("/payments/create")
      .set("X-Forwarded-For", freshIp())
      .set("Authorization", `Bearer ${await studentToken(student)}`)
      .send({ trainingId: course.id });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Already enrolled in the training");
    expect(createOrder).not.toHaveBeenCalled();
  });
});

describe("POST /payments/verify body cap", () => {
  it("refuses a 2 MB body before doing any work", async () => {
    const res = await request(app)
      .post("/payments/verify")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ pad: "x".repeat(2 * 1024 * 1024) }));
    expect(res.status).toBe(413);
  });
});

describe("POST /auth/google requires a Google identity", () => {
  const signIn = () =>
    request(app)
      .post("/auth/google")
      .set("X-Forwarded-For", freshIp())
      .send({ accessToken: "token", mobile: "9876500000" });

  const supabaseUser = (email: string, identities: unknown[]) => ({
    data: { user: { id: "sb-1", email, user_metadata: { full_name: "Gita Rao" }, identities } },
    error: null,
  });

  it("rejects a Supabase email/password account", async () => {
    getUser.mockResolvedValue(
      supabaseUser("victim@test.local", [
        { provider: "email", identity_data: { email: "victim@test.local" } },
      ]),
    );
    const res = await signIn();
    expect(res.status).toBe(401);
  });

  it("rejects a Google identity for a different address", async () => {
    getUser.mockResolvedValue(
      supabaseUser("victim@test.local", [
        { provider: "google", identity_data: { email: "attacker@test.local" } },
      ]),
    );
    expect((await signIn()).status).toBe(401);
  });

  it("signs in a real Google account", async () => {
    getUser.mockResolvedValue(
      supabaseUser("gita@test.local", [
        { provider: "google", identity_data: { email: "Gita@Test.Local" } },
      ]),
    );
    const res = await signIn();
    expect(res.status).toBe(200);
    expect(res.body.data.user.email).toBe("gita@test.local");
  });
});

describe("course pages and free enrolment follow approval", () => {
  it("hides an unapproved course but keeps it for students who already paid", async () => {
    const partner = await createPartner();
    const course = await createTraining(partner.id); // never approved
    const outsider = await createStudent();
    const hidden = await request(app)
      .get(`/trainings/${course.id}`)
      .set("Authorization", `Bearer ${await studentToken(outsider)}`);
    expect(hidden.status).toBe(404);

    const paid = await createStudent();
    const [enrolment] = await db
      .insert(trainingEnrolmentTable)
      .values({ trainingId: course.id, userId: paid.id })
      .returning();
    // Paid an older price: still enrolled.
    await db.insert(transactionTable).values({
      amount: "999.00",
      enrolmentId: enrolment.id,
      status: "success",
      txnNo: "txn_paid",
      orderId: "order_paid",
    });
    const kept = await request(app)
      .get(`/trainings/${course.id}`)
      .set("Authorization", `Bearer ${await studentToken(paid)}`);
    expect(kept.status).toBe(200);
    expect(kept.body.data.isEnrolled).toBe(true);
    expect(kept.body.data.link).toBe("https://meet.example.org/abc");
  });

  it("will not enrol anyone in an unapproved free course", async () => {
    const partner = await createPartner();
    const course = await createTraining(partner.id, { cost: "0" });
    const student = await createStudent();
    const res = await request(app)
      .post(`/trainings/${course.id}/enroll`)
      .set("X-Forwarded-For", freshIp())
      .set("Authorization", `Bearer ${await studentToken(student)}`);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Could not find the training");
  });
});

describe("POST /email/verifyOTP per-address cap", () => {
  it("stops guessing one address from many IPs", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const res = await request(app)
        .post("/email/verifyOTP")
        .set("X-Forwarded-For", freshIp())
        .send({ email: "target@test.local", otp: String(100000 + i) });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 400)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});
