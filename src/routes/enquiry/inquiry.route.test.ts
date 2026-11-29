import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../../app";
import { db } from "../../db/connection";
import { inquiryActivityTable, inquiryTable } from "../../db/schema";
import { freshIp, resetDb } from "../../test/helpers";
import { transporter } from "../../utils/mailer";
import { todayInKolkata } from "./validation";

const sendMail = vi.mocked(transporter.sendMail);

function inDays(days: number): string {
  const d = new Date(`${todayInKolkata()}T00:00:00Z`);
  return new Date(d.getTime() + days * 86400000).toISOString().slice(0, 10);
}

const institutionBody = () => ({
  plan: "career-launch",
  name: "Asha Rao",
  designation: "Principal",
  institute: "Green Valley School",
  department: "",
  phone: "+91 98765 43210",
  email: "Asha.Rao@Example.org",
  address: "12 MG Road",
  state: "Karnataka",
  city: "Bengaluru",
  preferredDate: inDays(5),
  preferredTime: "11:30 AM",
  message: "Grade 11 & 12 <b>students</b>",
  sourcePage: "https://stemforsociety.org/institution",
  faxNumber: "",
});

const partnerBody = () => ({
  organisationName: "Acme Labs",
  organisationType: "Startup",
  email: "hello@acme.example",
  countryCode: "+91",
  phone: "98765-43210",
  website: "acme.example",
  collaborationInterest: "Mentorship and expert sessions",
  activities: "Robotics workshops",
  location: "Kerala",
  details: "We would like to mentor students.",
  sourcePage: "/partner-with-us",
});

const post = (path: string, body: unknown, ip = freshIp()) =>
  request(app).post(path).set("X-Forwarded-For", ip).send(body as object);

describe("public inquiries", () => {
  beforeEach(async () => {
    await resetDb();
    sendMail.mockClear();
  });
  afterAll(resetDb);

  it("POST /enquiry/institution stores the inquiry and a received activity, then emails team and submitter", async () => {
    const res = await post("/enquiry/institution", institutionBody());
    expect(res.status).toBe(201);
    expect(typeof res.body.message).toBe("string");
    const id = res.body.data.id;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);

    const [row] = await db.select().from(inquiryTable).where(eq(inquiryTable.id, id));
    expect(row).toMatchObject({
      kind: "institution",
      plan: "career-launch",
      status: "new",
      name: "Asha Rao",
      organisationName: "Green Valley School",
      email: "asha.rao@example.org",
      phone: "+91 98765 43210",
      department: null,
      preferredDate: inDays(5),
      preferredTime: "11:30 AM",
    });
    const activity = await db
      .select()
      .from(inquiryActivityTable)
      .where(eq(inquiryActivityTable.inquiryId, id));
    expect(activity).toHaveLength(1);
    expect(activity[0]).toMatchObject({ action: "received", adminId: null });

    await vi.waitFor(() => expect(sendMail).toHaveBeenCalledTimes(2));
    const recipients = sendMail.mock.calls.map((c) => c[0].to);
    expect(recipients).toEqual(
      expect.arrayContaining(["info@stemforsociety.org", "asha.rao@example.org"]),
    );
    const team = sendMail.mock.calls.find((c) => c[0].to === "info@stemforsociety.org")![0];
    // User values are escaped in the HTML.
    expect(team.html).toContain("&lt;b&gt;students&lt;/b&gt;");
    expect(team.html).not.toContain("<b>students</b>");
  });

  it("POST /enquiry/partner stores the partner inquiry with normalised fields", async () => {
    const res = await post("/enquiry/partner", partnerBody());
    expect(res.status).toBe(201);
    const [row] = await db.select().from(inquiryTable).where(eq(inquiryTable.id, res.body.data.id));
    expect(row).toMatchObject({
      kind: "partner",
      plan: null,
      organisationName: "Acme Labs",
      organisationType: "Startup",
      countryCode: "+91",
      phone: "9876543210",
      website: "https://acme.example",
      state: "Kerala",
      message: "We would like to mentor students.",
      activities: "Robotics workshops",
      collaborationInterest: "Mentorship and expert sessions",
    });
    const activity = await db
      .select()
      .from(inquiryActivityTable)
      .where(eq(inquiryActivityTable.inquiryId, row.id));
    expect(activity.map((a) => a.action)).toEqual(["received"]);
    await vi.waitFor(() => expect(sendMail).toHaveBeenCalledTimes(2));
  });

  it.each([
    ["/enquiry/institution", { ...institutionBody(), plan: "Premium", email: "nope" }, ["plan", "email"]],
    ["/enquiry/partner", { ...partnerBody(), phone: "12345", organisationType: "x" }, ["phone", "organisationType"]],
  ])("%s answers 400 with the validation shape", async (path, body, fields) => {
    const res = await post(path, body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Validation Error");
    expect(Array.isArray(res.body.errors)).toBe(true);
    for (const e of res.body.errors) {
      expect(typeof e.path).toBe("string");
      expect(typeof e.message).toBe("string");
    }
    const paths = res.body.errors.map((e: { path: string }) => e.path);
    for (const f of fields) expect(paths).toContain(f);
    expect(await db.select().from(inquiryTable)).toHaveLength(0);
  });

  it.each([
    ["/enquiry/institution", institutionBody],
    ["/enquiry/partner", partnerBody],
  ])("%s honeypot: 201 with an id, nothing stored or sent", async (path, body) => {
    const res = await post(path, { ...body(), faxNumber: "555 0100" });
    expect(res.status).toBe(201);
    expect(res.body.data.id).toMatch(/^[0-9a-f-]{36}$/);
    // Even an otherwise invalid bot submission looks like a success.
    const junk = await post(path, { faxNumber: "x", email: "bad" });
    expect(junk.status).toBe(201);
    expect(await db.select().from(inquiryTable)).toHaveLength(0);
    expect(await db.select().from(inquiryActivityTable)).toHaveLength(0);
    await new Promise((r) => setTimeout(r, 50));
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("an email failure does not fail the submission", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    sendMail.mockRejectedValueOnce(new Error("SMTP unavailable"));
    try {
      const res = await post("/enquiry/institution", institutionBody());
      expect(res.status).toBe(201);
      await vi.waitFor(() => expect(sendMail).toHaveBeenCalledTimes(2));
      const rows = await db.select().from(inquiryTable);
      expect(rows.map((r) => r.id)).toEqual([res.body.data.id]);
      await vi.waitFor(() =>
        expect(errorSpy.mock.calls.some((c) => String(c[0]).includes("inquiryTeamNotification"))).toBe(true),
      );
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("the /enquiry rate limit (20/hour per IP) applies", async () => {
    const ip = freshIp();
    for (let i = 0; i < 20; i++) {
      const res = await post("/enquiry/institution", {}, ip);
      expect(res.status).toBe(400);
    }
    const limited = await post("/enquiry/partner", {}, ip);
    expect(limited.status).toBe(429);
  });
});

describe("retired paid bookings", () => {
  const original = process.env.LEGACY_BOOKINGS_ENABLED;
  beforeEach(resetDb);
  afterEach(() => {
    if (original === undefined) delete process.env.LEGACY_BOOKINGS_ENABLED;
    else process.env.LEGACY_BOOKINGS_ENABLED = original;
  });
  afterAll(resetDb);

  const plansBody = {
    schoolName: "Green Valley School",
    contactName: "Asha Rao",
    contactMobile: "9876543210",
    contactEmail: "asha@example.org",
    studentsCount: 120,
    addressLine1: "12 MG Road, Indiranagar",
    city: "Bengaluru",
    state: "Karnataka",
    pincode: "560038",
    plan: "Basics",
    selectedDate: inDays(5),
    selectedTime: "10:30 AM",
  };
  const indInstBody = {
    name: "Asha Rao",
    mobile: "9876543210",
    email: "asha@example.org",
    type: "individual",
    serviceInterest: "career-counselling-full",
    selectedDate: inDays(5),
    selectedTime: "10:30 AM",
  };

  it.each([
    ["/enquiry/plans", plansBody],
    ["/enquiry/ind_inst", indInstBody],
  ])("%s answers 410 by default", async (path, body) => {
    delete process.env.LEGACY_BOOKINGS_ENABLED;
    const res = await post(path, body);
    expect(res.status).toBe(410);
    expect(res.body).toEqual({ error: "This service is no longer available." });
  });

  it.each([
    ["/enquiry/plans", plansBody],
    ["/enquiry/ind_inst", indInstBody],
  ])("%s works again with LEGACY_BOOKINGS_ENABLED=true", async (path, body) => {
    process.env.LEGACY_BOOKINGS_ENABLED = "true";
    const res = await post(path, body);
    expect(res.status).not.toBe(410);
    expect(res.status).toBe(200);
    expect(res.body.data.orderId).toBe("order_test");
  });

  it("/enquiry/ca is not gated", async () => {
    delete process.env.LEGACY_BOOKINGS_ENABLED;
    const res = await post("/enquiry/ca", {});
    expect(res.status).toBe(400);
  });
});
