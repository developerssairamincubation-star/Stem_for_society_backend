import { describe, expect, it } from "vitest";
import {
  parseTrainingTopics,
  registerUserSchema,
  resolveGst,
} from "./validation";

const valid = {
  email: "  New.Partner@Example.com ",
  instructorName: "Priya Raman",
  phone: "9876543210",
  password: "secret12",
  signUpAs: "individual",
  city: "Chennai",
  state: "Tamil Nadu",
  pincode: "600001",
  trainingTopics: ["Robotics"],
  otp: "123456",
};

const paths = (r: ReturnType<typeof registerUserSchema.safeParse>) =>
  r.success ? [] : r.error.issues.map((i) => i.path.join("."));

describe("registerUserSchema", () => {
  it("accepts a complete sign-up and normalises the email", () => {
    const r = registerUserSchema.safeParse(valid);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.email).toBe("new.partner@example.com");
      expect(r.data.otp).toBe("123456");
    }
  });

  it.each([
    "email",
    "instructorName",
    "phone",
    "password",
    "signUpAs",
    "city",
    "state",
    "pincode",
    "trainingTopics",
    "otp",
  ])("rejects a sign-up without %s", (field) => {
    const body: Record<string, unknown> = { ...valid };
    delete body[field];
    const r = registerUserSchema.safeParse(body);
    expect(r.success).toBe(false);
    expect(paths(r)).toContain(field);
  });

  it.each(["12345", "1234567", "12a456", "", "abcdef"])(
    "rejects an OTP that is not exactly 6 digits (%j)",
    (otp) => {
      const r = registerUserSchema.safeParse({ ...valid, otp });
      expect(r.success).toBe(false);
      expect(paths(r)).toEqual(["otp"]);
    },
  );

  it("rejects a numeric OTP (it must be a string)", () => {
    const r = registerUserSchema.safeParse({ ...valid, otp: 123456 });
    expect(paths(r)).toEqual(["otp"]);
  });

  it("rejects an instructor name over 50 characters", () => {
    const r = registerUserSchema.safeParse({ ...valid, instructorName: "a".repeat(51) });
    expect(paths(r)).toEqual(["instructorName"]);
  });

  it.each(["12345", "5876543210", "98765432101", "98765abcde"])(
    "rejects a bad phone (%s)",
    (phone) => {
      const r = registerUserSchema.safeParse({ ...valid, phone });
      expect(paths(r)).toEqual(["phone"]);
    },
  );

  it("rejects more than 10 topics", () => {
    const r = registerUserSchema.safeParse({
      ...valid,
      trainingTopics: Array.from({ length: 11 }, (_, i) => `t${i}`),
    });
    expect(paths(r)).toEqual(["trainingTopics"]);
  });

  it("requires a GST number when hasGst is set", () => {
    const r = registerUserSchema.safeParse({ ...valid, hasGst: "true" });
    expect(paths(r)).toEqual(["gst"]);
  });
});

describe("parseTrainingTopics", () => {
  it("takes a real array (JSON signup page)", () => {
    expect(parseTrainingTopics(["A", "B"])).toEqual({ ok: true, value: ["A", "B"] });
  });
  it("takes a JSON string (multipart signup page)", () => {
    expect(parseTrainingTopics('["A","B"]')).toEqual({ ok: true, value: ["A", "B"] });
  });
  it("treats absent as no topics", () => {
    expect(parseTrainingTopics(undefined)).toEqual({ ok: true, value: [] });
    expect(parseTrainingTopics("")).toEqual({ ok: true, value: [] });
  });
  it("reports unreadable input", () => {
    expect(parseTrainingTopics("[not json")).toEqual({ ok: false });
    expect(parseTrainingTopics(42)).toEqual({ ok: false });
  });
});

describe("resolveGst", () => {
  it("uses cinOrGst when gst is absent", () => {
    expect(resolveGst({ cinOrGst: "22AAAAA0000A1Z5" })).toBe("22AAAAA0000A1Z5");
    expect(resolveGst({ gst: "", cinOrGst: "22AAAAA0000A1Z5" })).toBe("22AAAAA0000A1Z5");
  });
  it("prefers gst when both are sent", () => {
    expect(resolveGst({ gst: "27BBBBB1111B1Z5", cinOrGst: "22AAAAA0000A1Z5" })).toBe(
      "27BBBBB1111B1Z5",
    );
  });
  it("leaves gst alone when cinOrGst is not sent", () => {
    expect(resolveGst({ gst: "" })).toBe("");
    expect(resolveGst({})).toBeUndefined();
  });
});
