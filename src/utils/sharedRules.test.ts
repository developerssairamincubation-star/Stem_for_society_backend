import { afterEach, describe, expect, it } from "vitest";
import { approvalStatusOf, withApprovalStatus } from "./approvalStatus";
import {
  CATEGORIES_BY_COURSE_TYPE,
  categoryErrorMessage,
  isCourseType,
  isValidCategory,
} from "./courseCategories";
import { courseReapprovalOnEdit, inquiryNotifyEmail, legacyBookingsEnabled } from "./flags";

describe("course categories", () => {
  it("allows exactly the Our Academics pairs", () => {
    expect(CATEGORIES_BY_COURSE_TYPE["Skill Development"]).toEqual(["Industry Skills", "Professional Skills"]);
    expect(CATEGORIES_BY_COURSE_TYPE["Finishing School"]).toEqual(["Class 8 - 10", "Class 11 - 12", "Undergraduate", "Postgraduate"]);
    expect(isValidCategory("Skill Development", "Professional Skills")).toBe(true);
    expect(isValidCategory("Finishing School", "Class 11 - 12")).toBe(true);
  });

  it("rejects a category from the other type, wrong case and unknown types", () => {
    expect(isValidCategory("Skill Development", "Undergraduate")).toBe(false);
    expect(isValidCategory("Finishing School", "Industry Skills")).toBe(false);
    expect(isValidCategory("Skill Development", "industry skills")).toBe(false);
    expect(isValidCategory("Workshop", "Industry Skills")).toBe(false);
    expect(isValidCategory("Skill Development", null)).toBe(false);
    expect(isCourseType("Finishing School")).toBe(true);
    expect(isCourseType("finishing school")).toBe(false);
  });

  it("names the allowed values in its error message", () => {
    expect(categoryErrorMessage("Finishing School")).toContain("Undergraduate");
    expect(categoryErrorMessage("nope")).toContain("Skill Development");
  });
});

describe("approval status", () => {
  it("is approved when approved_by is set, rejected when only rejected_at is, else pending", () => {
    expect(approvalStatusOf({ approvedBy: "a", rejectedAt: null })).toBe("approved");
    expect(approvalStatusOf({ approvedBy: null, rejectedAt: new Date() })).toBe("rejected");
    expect(approvalStatusOf({ approvedBy: null, rejectedAt: null })).toBe("pending");
    expect(approvalStatusOf({})).toBe("pending");
    // Approval wins over a stale rejection.
    expect(approvalStatusOf({ approvedBy: "a", rejectedAt: new Date() })).toBe("approved");
  });

  it("adds the field without dropping others", () => {
    const row = { id: "x", approvedBy: null, rejectedAt: null, title: "T" };
    expect(withApprovalStatus(row)).toEqual({ ...row, approvalStatus: "pending" });
  });
});

describe("flags", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it("keeps legacy bookings off unless exactly true", () => {
    delete process.env.LEGACY_BOOKINGS_ENABLED;
    expect(legacyBookingsEnabled()).toBe(false);
    process.env.LEGACY_BOOKINGS_ENABLED = "yes";
    expect(legacyBookingsEnabled()).toBe(false);
    process.env.LEGACY_BOOKINGS_ENABLED = "TRUE";
    expect(legacyBookingsEnabled()).toBe(true);
  });

  it("re-queues edited approved courses unless explicitly false", () => {
    delete process.env.COURSE_REAPPROVAL_ON_EDIT;
    expect(courseReapprovalOnEdit()).toBe(true);
    process.env.COURSE_REAPPROVAL_ON_EDIT = "false";
    expect(courseReapprovalOnEdit()).toBe(false);
  });

  it("announces inquiries to info@ by default", () => {
    delete process.env.INQUIRY_NOTIFY_EMAIL;
    expect(inquiryNotifyEmail()).toBe("info@stemforsociety.org");
    process.env.INQUIRY_NOTIFY_EMAIL = " team@example.org ";
    expect(inquiryNotifyEmail()).toBe("team@example.org");
  });
});
