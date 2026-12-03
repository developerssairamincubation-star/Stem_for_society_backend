import { describe, expect, it } from "vitest";
import { z } from "zod";
import "./zodConfig";

describe("zod error config", () => {
  const schema = z.object({ email: z.string(), named: z.string({ error: "Name please" }), age: z.number() });

  it("says Required for a missing field with no message of its own", () => {
    const issues = schema.safeParse({ age: 3 }).error!.issues;
    expect(issues.find((i) => i.path[0] === "email")?.message).toBe("Required");
  });

  it("keeps a field's own message", () => {
    const issues = schema.safeParse({ age: 3 }).error!.issues;
    expect(issues.find((i) => i.path[0] === "named")?.message).toBe("Name please");
  });

  it("leaves wrong-type messages to zod", () => {
    const issues = schema.safeParse({ email: "a", named: "b", age: "3" }).error!.issues;
    expect(issues[0].message).not.toBe("Required");
  });
});
