import { describe, expect, it } from "vitest";
import { upcomingTrainingsQuerySchema } from "./validation";
import { createValidationError } from "../../utils/validation";

describe("upcomingTrainingsQuerySchema", () => {
  it("defaults limit to 20 and leaves skill unset", () => {
    expect(upcomingTrainingsQuerySchema.safeParse({})).toEqual({
      success: true,
      data: { limit: 20 },
    });
  });

  it.each(["Industry Skills", "Professional Skills", "Finishing School"])(
    "accepts skill=%s",
    (skill) => {
      expect(upcomingTrainingsQuerySchema.safeParse({ skill }).success).toBe(true);
    },
  );

  it("coerces limit from a query string", () => {
    const r = upcomingTrainingsQuerySchema.safeParse({ limit: "5" });
    expect(r.success && r.data.limit).toBe(5);
  });

  it.each(["0", "51", "2.5", "abc", ""])("rejects limit=%j on path limit", (limit) => {
    const r = upcomingTrainingsQuerySchema.safeParse({ limit });
    expect(r.success).toBe(false);
    expect(createValidationError(r)![0].path).toBe("limit");
  });

  it("rejects an unknown skill on path skill", () => {
    const r = upcomingTrainingsQuerySchema.safeParse({ skill: "Skill Development" });
    expect(r.success).toBe(false);
    expect(createValidationError(r)).toEqual([
      {
        path: "skill",
        message: "Skill must be one of: Industry Skills, Professional Skills, Finishing School",
      },
    ]);
  });

  it("rejects a repeated skill (array)", () => {
    expect(
      upcomingTrainingsQuerySchema.safeParse({ skill: ["Industry Skills", "Finishing School"] })
        .success,
    ).toBe(false);
  });
});
