import request from "supertest";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../app";
import { db } from "../../db/connection";
import { inquiryTable, instructorTable, userOtp } from "../../db/schema";
import { freshIp, resetDb, storeOtp, uniqueMobile } from "../../test/helpers";

let n = 0;
function body(overrides: Record<string, unknown> = {}) {
  n += 1;
  return {
    email: `new-partner-${n}@test.local`,
    instructorName: "Priya Raman",
    phone: uniqueMobile(),
    password: "secret12",
    signUpAs: "individual",
    city: "Chennai",
    state: "Tamil Nadu",
    pincode: "600001",
    trainingTopics: ["Robotics"],
    otp: "123456",
    ...overrides,
  };
}

const register = (payload: object, ip = freshIp()) =>
  request(app).post("/partner/auth/register").set("X-Forwarded-For", ip).send(payload);

const otpRows = (email: string) =>
  db.select().from(userOtp).where(eq(userOtp.email, email.toLowerCase()));

describe("POST /partner/auth/register", () => {
  beforeEach(resetDb);
  afterAll(resetDb);

  it("refuses a sign-up with no OTP as a validation error", async () => {
    const { otp, ...rest } = body();
    const res = await register(rest);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Validation Error");
    expect(res.body.errors.map((e: { path: string }) => e.path)).toContain("otp");
  });

  it("refuses a wrong OTP and creates nothing", async () => {
    const b = body();
    await storeOtp(b.email, 654321);
    const res = await register(b);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Invalid or expired OTP" });
    expect(await db.select().from(instructorTable)).toHaveLength(0);
    // A wrong guess does not spend the real code.
    expect(await otpRows(b.email)).toHaveLength(1);
  });

  it("refuses an expired OTP", async () => {
    const b = body();
    await storeOtp(b.email, 123456, -60);
    const res = await register(b);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Invalid or expired OTP" });
    expect(await db.select().from(instructorTable)).toHaveLength(0);
  });

  it("creates the account with the right OTP and spends the code", async () => {
    const b = body();
    await storeOtp(b.email, 123456);
    const res = await register(b);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Account created successfully!" });
    expect(await otpRows(b.email)).toHaveLength(0);
    const [partner] = await db.select().from(instructorTable);
    expect(partner.email).toBe(b.email);
    expect(partner.topics).toEqual(["Robotics"]);

    // The code works exactly once.
    const again = await register({ ...b, phone: uniqueMobile() });
    expect(again.status).toBe(400);
    expect(again.body).toEqual({ error: "Invalid or expired OTP" });
  });

  it("keeps the code when registration fails for another reason", async () => {
    const first = body();
    await storeOtp(first.email, 123456);
    expect((await register(first)).status).toBe(200);

    // Same mobile as the first partner: refused as a duplicate (409)...
    const second = body({ phone: first.phone });
    await storeOtp(second.email, 222222);
    const dup = await register({ ...second, otp: "222222" });
    expect(dup.status).toBe(409);
    // ...but the code is not burned, so the partner can fix the number and retry.
    expect(await otpRows(second.email)).toHaveLength(1);
    const retry = await register({ ...second, otp: "222222", phone: uniqueMobile() });
    expect(retry.status).toBe(200);
    expect(await otpRows(second.email)).toHaveLength(0);
  });

  it("accepts topics as a JSON string and GST as cinOrGst", async () => {
    const b = body({
      trainingTopics: JSON.stringify(["AI", "IoT"]),
      signUpAs: "institution",
      companyName: "Acme Labs",
      hasGst: true,
      cinOrGst: "22AAAAA0000A1Z5",
    });
    await storeOtp(b.email, 123456);
    const res = await register(b);
    expect(res.status).toBe(200);
    const [partner] = await db.select().from(instructorTable);
    expect(partner.topics).toEqual(["AI", "IoT"]);
    expect(partner.gst).toBe("22AAAAA0000A1Z5");
  });

  it("links the partner to their Partner With Us inquiry, whatever the case of the email", async () => {
    const b = body();
    const [inquiry] = await db
      .insert(inquiryTable)
      .values({ kind: "partner", email: b.email.toUpperCase(), phone: "9876543210" })
      .returning();
    const [institutionInquiry] = await db
      .insert(inquiryTable)
      .values({ kind: "institution", email: b.email, phone: "9876543210" })
      .returning();
    await storeOtp(b.email, 123456);

    const res = await register(b);
    expect(res.status).toBe(200);

    const [partner] = await db.select().from(instructorTable);
    const [linked] = await db.select().from(inquiryTable).where(eq(inquiryTable.id, inquiry.id));
    expect(linked.convertedPartnerId).toBe(partner.id);
    const [untouched] = await db
      .select()
      .from(inquiryTable)
      .where(eq(inquiryTable.id, institutionInquiry.id));
    expect(untouched.convertedPartnerId).toBeNull();
  });

  it("rate limits repeated attempts for one address from one client", async () => {
    const ip = freshIp();
    const { otp, ...b } = body();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      statuses.push((await register(b, ip)).status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 400)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});
