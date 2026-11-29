import { describe, expect, it } from "vitest";
import { partnerDecisionSchema } from "./validation";
import { createValidationError } from "../../utils/validation";

describe("partnerDecisionSchema", () => {
  it("accepts approve", () => {
    expect(partnerDecisionSchema.safeParse({ decision: "approve" }).success).toBe(true);
  });

  it("accepts deny without a reason", () => {
    const r = partnerDecisionSchema.safeParse({ decision: "deny" });
    expect(r.success).toBe(true);
    expect(r.data?.reason).toBeUndefined();
  });

  it("accepts deny with a reason and trims it", () => {
    const r = partnerDecisionSchema.safeParse({ decision: "deny", reason: "  Incomplete profile " });
    expect(r.success).toBe(true);
    expect(r.data?.reason).toBe("Incomplete profile");
  });

  it("accepts a null reason", () => {
    expect(partnerDecisionSchema.safeParse({ decision: "deny", reason: null }).success).toBe(true);
  });

  it("rejects a reason over 1000 characters", () => {
    const r = partnerDecisionSchema.safeParse({ decision: "deny", reason: "x".repeat(1001) });
    expect(r.success).toBe(false);
    expect(createValidationError(r)![0].path).toBe("reason");
  });

  it("rejects a non-string reason", () => {
    expect(partnerDecisionSchema.safeParse({ decision: "deny", reason: 42 }).success).toBe(false);
  });

  it("rejects an unknown or missing decision", () => {
    expect(partnerDecisionSchema.safeParse({ decision: "reject" }).success).toBe(false);
    expect(partnerDecisionSchema.safeParse({}).success).toBe(false);
  });
});
