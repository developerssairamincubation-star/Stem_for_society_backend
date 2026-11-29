import { describe, expect, it } from "vitest";
import {
  escapeLike,
  inquiryListQuerySchema,
  inquiryNoteSchema,
  inquiryPatchSchema,
  inquiryScheduleQuerySchema,
} from "./validation";

const ADMIN_ID = "3f0c1c7e-8a1b-4c2d-9e3f-0a1b2c3d4e5f";

describe("inquiryListQuerySchema", () => {
  it("defaults page and pageSize", () => {
    const r = inquiryListQuerySchema.parse({});
    expect(r).toMatchObject({ page: 1, pageSize: 20 });
  });

  it("parses query-string values", () => {
    const r = inquiryListQuerySchema.parse({
      kind: "institution",
      plan: "career-launch",
      status: "in_progress",
      owner: ADMIN_ID,
      from: "2026-01-01",
      to: "2026-01-31",
      q: "  acme ",
      page: "3",
      pageSize: "10",
    });
    expect(r).toMatchObject({ page: 3, pageSize: 10, q: "acme", owner: ADMIN_ID });
  });

  it("accepts owner=none and treats blank values as no filter", () => {
    expect(inquiryListQuerySchema.parse({ owner: "none" }).owner).toBe("none");
    expect(inquiryListQuerySchema.parse({ kind: "", owner: "", q: "" })).toMatchObject({
      kind: undefined,
      owner: undefined,
      q: undefined,
    });
  });

  it.each([
    [{ kind: "school" }],
    [{ plan: "Premium" }],
    [{ status: "done" }],
    [{ owner: "someone" }],
    [{ from: "2026-02-30" }],
    [{ to: "yesterday" }],
    [{ page: "0" }],
    [{ page: "1.5" }],
    [{ pageSize: "101" }],
    [{ pageSize: "abc" }],
    [{ from: "2026-02-01", to: "2026-01-01" }],
    [{ q: "x".repeat(201) }],
    [{ kind: ["institution", "partner"] }],
  ])("rejects %j", (query) => {
    expect(inquiryListQuerySchema.safeParse(query).success).toBe(false);
  });
});

describe("inquiryScheduleQuerySchema", () => {
  it("accepts an empty or a valid range", () => {
    expect(inquiryScheduleQuerySchema.safeParse({}).success).toBe(true);
    expect(inquiryScheduleQuerySchema.safeParse({ from: "2026-01-01", to: "2026-01-31" }).success).toBe(true);
  });
  it("rejects bad dates and reversed ranges", () => {
    expect(inquiryScheduleQuerySchema.safeParse({ from: "2026-13-01" }).success).toBe(false);
    expect(inquiryScheduleQuerySchema.safeParse({ from: "2026-02-01", to: "2026-01-01" }).success).toBe(false);
  });
});

describe("inquiryPatchSchema", () => {
  it("accepts each field alone and nulls for clearing", () => {
    expect(inquiryPatchSchema.safeParse({ status: "contacted" }).success).toBe(true);
    expect(inquiryPatchSchema.safeParse({ assignedAdminId: ADMIN_ID }).success).toBe(true);
    expect(inquiryPatchSchema.safeParse({ assignedAdminId: null }).success).toBe(true);
    expect(inquiryPatchSchema.safeParse({ followUpAt: "2026-12-01T10:00:00Z" }).success).toBe(true);
    expect(inquiryPatchSchema.safeParse({ followUpAt: "2026-12-01T10:00:00.000+05:30" }).success).toBe(true);
    expect(inquiryPatchSchema.safeParse({ followUpAt: null }).success).toBe(true);
  });

  it("rejects an empty body or one with only unknown fields", () => {
    expect(inquiryPatchSchema.safeParse({}).success).toBe(false);
    expect(inquiryPatchSchema.safeParse({ notes: "x" }).success).toBe(false);
  });

  it("rejects bad values", () => {
    expect(inquiryPatchSchema.safeParse({ status: "done" }).success).toBe(false);
    expect(inquiryPatchSchema.safeParse({ assignedAdminId: "admin-1" }).success).toBe(false);
    expect(inquiryPatchSchema.safeParse({ followUpAt: "2026-12-01" }).success).toBe(false);
    expect(inquiryPatchSchema.safeParse({ followUpAt: "tomorrow" }).success).toBe(false);
  });
});

describe("inquiryNoteSchema", () => {
  it("trims the note", () => {
    expect(inquiryNoteSchema.parse({ note: "  Called, will follow up.  " }).note).toBe("Called, will follow up.");
  });
  it("rejects missing, blank and too-long notes", () => {
    expect(inquiryNoteSchema.safeParse({}).success).toBe(false);
    expect(inquiryNoteSchema.safeParse({ note: "   " }).success).toBe(false);
    expect(inquiryNoteSchema.safeParse({ note: "x".repeat(2001) }).success).toBe(false);
    expect(inquiryNoteSchema.safeParse({ note: "x".repeat(2000) }).success).toBe(true);
  });
});

describe("escapeLike", () => {
  it("escapes LIKE wildcards and the escape character", () => {
    expect(escapeLike("50%_off\\")).toBe("50\\%\\_off\\\\");
  });
});
