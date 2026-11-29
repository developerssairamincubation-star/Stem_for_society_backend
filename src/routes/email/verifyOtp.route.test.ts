import request from "supertest";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../app";
import { db } from "../../db/connection";
import { userOtp } from "../../db/schema";
import { freshIp, resetDb, storeOtp } from "../../test/helpers";

const verify = (payload: object) =>
  request(app).post("/email/verifyOTP").set("X-Forwarded-For", freshIp()).send(payload);

describe("POST /email/verifyOTP keeps its responses", () => {
  beforeEach(resetDb);
  afterAll(resetDb);

  it("400 when email or OTP is missing", async () => {
    expect((await verify({ email: "a@test.local" })).body).toEqual({
      error: "Email and OTP are required",
    });
    const res = await verify({ otp: "123456" });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Email and OTP are required" });
  });

  it("400 Invalid OTP for a wrong code", async () => {
    await storeOtp("a@test.local", 123456);
    const res = await verify({ email: "a@test.local", otp: "111111" });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Invalid OTP" });
  });

  it("400 OTP has expired for an expired code", async () => {
    await storeOtp("a@test.local", 123456, -60);
    const res = await verify({ email: "a@test.local", otp: "123456" });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "OTP has expired" });
  });

  it("verifies a right code (any email case), returns a reset token and spends the code", async () => {
    await storeOtp("a@test.local", 123456);
    const res = await verify({ email: "A@Test.Local", otp: 123456 });
    expect(res.status).toBe(200);
    expect(res.body.message).toBe("OTP verified successfully");
    expect(typeof res.body.resetToken).toBe("string");
    expect(await db.select().from(userOtp).where(eq(userOtp.email, "a@test.local"))).toHaveLength(0);
  });
});
