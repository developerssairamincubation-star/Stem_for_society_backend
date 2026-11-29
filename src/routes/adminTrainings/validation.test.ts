import { describe, expect, it } from "vitest";
import {
  adminTrainingsQuerySchema,
  approveTrainingSchema,
  trainingCategorySchema,
} from "./validation";
import { CATEGORIES_BY_COURSE_TYPE, COURSE_TYPES } from "../../utils/courseCategories";
import { createValidationError } from "../../utils/validation";

describe("approveTrainingSchema", () => {
  const approve = {
    decision: "approve",
    startDate: "2026-12-01",
    endDate: "2026-12-31",
    cut: 20,
  };

  it("accepts a valid approve", () => {
    const r = approveTrainingSchema.safeParse(approve);
    expect(r.success).toBe(true);
    if (r.success && r.data.decision === "approve") {
      expect(r.data.startDate).toBeInstanceOf(Date);
      expect(r.data.cut).toBe(20);
    }
  });

  it("rejects an approve whose end is before its start", () => {
    const r = approveTrainingSchema.safeParse({ ...approve, endDate: "2026-11-01" });
    expect(r.success).toBe(false);
  });

  it("accepts deny without a reason", () => {
    const r = approveTrainingSchema.safeParse({ decision: "deny" });
    expect(r.success).toBe(true);
    if (r.success && r.data.decision === "deny") expect(r.data.reason).toBeUndefined();
  });

  it("accepts deny with a reason and trims it", () => {
    const r = approveTrainingSchema.safeParse({ decision: "deny", reason: "  Not a fit  " });
    expect(r.success).toBe(true);
    if (r.success && r.data.decision === "deny") expect(r.data.reason).toBe("Not a fit");
  });

  it("accepts a reason of exactly 1000 characters (after trimming)", () => {
    const r = approveTrainingSchema.safeParse({ decision: "deny", reason: ` ${"a".repeat(1000)} ` });
    expect(r.success).toBe(true);
  });

  it("rejects a reason over 1000 characters on path reason", () => {
    const r = approveTrainingSchema.safeParse({ decision: "deny", reason: "a".repeat(1001) });
    expect(r.success).toBe(false);
    expect(createValidationError(r)).toEqual([
      { path: "reason", message: "Reason must be at most 1000 characters" },
    ]);
  });

  it("rejects an unknown decision", () => {
    expect(approveTrainingSchema.safeParse({ decision: "maybe" }).success).toBe(false);
    expect(approveTrainingSchema.safeParse({}).success).toBe(false);
  });
});

describe("trainingCategorySchema", () => {
  it.each(
    COURSE_TYPES.flatMap((t) => CATEGORIES_BY_COURSE_TYPE[t].map((c) => [t, c] as const)),
  )("accepts %s / %s", (courseType, category) => {
    expect(trainingCategorySchema.safeParse({ courseType, category }).success).toBe(true);
  });

  it("rejects a Finishing School level under Skill Development", () => {
    const r = trainingCategorySchema.safeParse({
      courseType: "Skill Development",
      category: "Undergraduate",
    });
    expect(r.success).toBe(false);
    const errors = createValidationError(r)!;
    expect(errors).toHaveLength(1);
    expect(errors[0].path).toBe("category");
  });

  it("rejects a Skill Development category under Finishing School", () => {
    const r = trainingCategorySchema.safeParse({
      courseType: "Finishing School",
      category: "Industry Skills",
    });
    expect(r.success).toBe(false);
    expect(createValidationError(r)![0].path).toBe("category");
  });

  it("rejects an unknown course type on path courseType", () => {
    const r = trainingCategorySchema.safeParse({ courseType: "Bootcamp", category: "Industry Skills" });
    expect(r.success).toBe(false);
    expect(createValidationError(r)![0].path).toBe("courseType");
  });

  it("rejects missing fields", () => {
    expect(trainingCategorySchema.safeParse({}).success).toBe(false);
    expect(trainingCategorySchema.safeParse({ courseType: "Finishing School" }).success).toBe(false);
  });
});

describe("adminTrainingsQuerySchema", () => {
  it("accepts no filters", () => {
    expect(adminTrainingsQuerySchema.safeParse({})).toEqual({ success: true, data: {} });
  });

  it("accepts every valid filter together", () => {
    const r = adminTrainingsQuerySchema.safeParse({
      courseType: "Finishing School",
      category: "Postgraduate",
      approvalStatus: "rejected",
    });
    expect(r.success).toBe(true);
  });

  it.each(["pending", "approved", "rejected"])("accepts approvalStatus=%s", (approvalStatus) => {
    expect(adminTrainingsQuerySchema.safeParse({ approvalStatus }).success).toBe(true);
  });

  it("rejects an unknown approvalStatus on its path", () => {
    const r = adminTrainingsQuerySchema.safeParse({ approvalStatus: "denied" });
    expect(r.success).toBe(false);
    expect(createValidationError(r)![0].path).toBe("approvalStatus");
  });

  it("rejects an unknown courseType or category", () => {
    expect(adminTrainingsQuerySchema.safeParse({ courseType: "Bootcamp" }).success).toBe(false);
    expect(adminTrainingsQuerySchema.safeParse({ category: "Anything" }).success).toBe(false);
  });

  it("rejects a repeated query parameter (array)", () => {
    expect(
      adminTrainingsQuerySchema.safeParse({ approvalStatus: ["pending", "approved"] }).success,
    ).toBe(false);
  });

  it.each(["Industry Skills", "Professional Skills", "Finishing School"])(
    "accepts skill=%s",
    (skill) => {
      expect(adminTrainingsQuerySchema.safeParse({ skill })).toEqual({
        success: true,
        data: { skill },
      });
    },
  );

  it("accepts skill together with the other filters", () => {
    const r = adminTrainingsQuerySchema.safeParse({
      skill: "Finishing School",
      courseType: "Finishing School",
      category: "Undergraduate",
      approvalStatus: "approved",
    });
    expect(r.success).toBe(true);
  });

  it("rejects an unknown skill on path skill", () => {
    const r = adminTrainingsQuerySchema.safeParse({ skill: "Skill Development" });
    expect(r.success).toBe(false);
    expect(createValidationError(r)).toEqual([
      {
        path: "skill",
        message: "Skill must be one of: Industry Skills, Professional Skills, Finishing School",
      },
    ]);
  });

  it("ignores unknown query keys", () => {
    expect(adminTrainingsQuerySchema.safeParse({ _: "123" })).toEqual({ success: true, data: {} });
  });
});
