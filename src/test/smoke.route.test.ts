import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../app";
import { createAdmin, createPartner, adminToken, partnerToken, resetDb } from "./helpers";

describe("route test harness", () => {
  beforeEach(resetDb);
  afterAll(resetDb);

  it("serves the app and enforces roles", async () => {
    const admin = await createAdmin();
    const partner = await createPartner();
    const ok = await request(app).get("/admin/partners").set("Authorization", `Bearer ${await adminToken(admin)}`);
    expect(ok.status).toBe(200);
    const none = await request(app).get("/admin/partners");
    expect(none.status).toBe(401);
    // A real session for another role is 403, not 401.
    const wrong = await request(app).get("/admin/partners").set("Authorization", `Bearer ${await partnerToken(partner)}`);
    expect(wrong.status).toBe(403);
    const forged = await request(app).get("/admin/partners").set("Authorization", "Bearer not-a-token");
    expect(forged.status).toBe(401);
  });
});
