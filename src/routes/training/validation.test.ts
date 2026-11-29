import { describe, expect, it } from "vitest";
import {
  changesApprovedTerms,
  courseCategoryError,
  newCourseFormSchema,
  updateCourseFormSchema,
} from "./validation";
import { CATEGORIES_BY_COURSE_TYPE } from "../../utils/courseCategories";

const day = 86400000;
const cover = new File([new Uint8Array([1, 2, 3])], "cover.jpg", { type: "image/jpeg" });

const validCreate = {
  title: "Intro to Robotics",
  description: "Build a robot",
  cover,
  trainingLink: "https://meet.example.org/abc",
  type: "ONLINE",
  course_type: "Skill Development",
  category: "Industry Skills",
  startDate: new Date(Date.now() + 7 * day).toISOString(),
  endDate: new Date(Date.now() + 30 * day).toISOString(),
  cost: 1500,
  whoIsItFor: JSON.stringify(["Students"]),
  whatYouWillLearn: JSON.stringify(["Sensors"]),
};

const issuePaths = (r: { success: boolean; error?: { issues: { path: (string | number)[] }[] } }) =>
  r.success ? [] : r.error!.issues.map((i) => i.path.join("."));

describe("newCourseFormSchema", () => {
  it.each(
    Object.entries(CATEGORIES_BY_COURSE_TYPE).flatMap(([type, cats]) =>
      cats.map((cat) => [type, cat] as const),
    ),
  )("accepts %s / %s", (course_type, category) => {
    const r = newCourseFormSchema.safeParse({ ...validCreate, course_type, category });
    expect(r.success).toBe(true);
  });

  it.each([
    ["Skill Development", "Class 8 - 10"],
    ["Skill Development", "Robotics"],
    ["Finishing School", "Industry Skills"],
    ["Finishing School", "Grade 5"],
  ])("rejects %s with category %s, on path category", (course_type, category) => {
    const r = newCourseFormSchema.safeParse({ ...validCreate, course_type, category });
    expect(r.success).toBe(false);
    expect(issuePaths(r)).toEqual(["category"]);
  });

  it("rejects an unknown course type", () => {
    const r = newCourseFormSchema.safeParse({ ...validCreate, course_type: "Workshop" });
    expect(issuePaths(r)).toContain("course_type");
  });

  it("takes the link from `link` when trainingLink is absent", () => {
    const { trainingLink, ...rest } = validCreate;
    const r = newCourseFormSchema.safeParse({ ...rest, link: "https://meet.example.org/x" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.trainingLink).toBe("https://meet.example.org/x");
  });

  it("still requires a link for an online course", () => {
    const { trainingLink, ...rest } = validCreate;
    const r = newCourseFormSchema.safeParse(rest);
    expect(issuePaths(r)).toEqual(["trainingLink"]);
  });

  it("strips cut", () => {
    const r = newCourseFormSchema.safeParse({ ...validCreate, cut: 10 });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data).not.toHaveProperty("cut");
  });
});

describe("updateCourseFormSchema", () => {
  it("accepts an empty edit (nothing changes)", () => {
    const r = updateCourseFormSchema.safeParse({});
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.trainingLink).toBeUndefined();
  });

  it.each(
    Object.entries(CATEGORIES_BY_COURSE_TYPE).flatMap(([type, cats]) =>
      cats.map((cat) => [type, cat] as const),
    ),
  )("accepts the pair %s / %s", (course_type, category) => {
    expect(updateCourseFormSchema.safeParse({ course_type, category }).success).toBe(true);
  });

  it.each([
    ["Skill Development", "Undergraduate"],
    ["Finishing School", "Professional Skills"],
  ])("rejects the pair %s / %s on path category", (course_type, category) => {
    const r = updateCourseFormSchema.safeParse({ course_type, category });
    expect(issuePaths(r)).toEqual(["category"]);
  });

  it("leaves a single half for the controller to check against the stored row", () => {
    expect(updateCourseFormSchema.safeParse({ category: "Anything" }).success).toBe(true);
    expect(updateCourseFormSchema.safeParse({ course_type: "Finishing School" }).success).toBe(true);
  });

  it("maps link to trainingLink", () => {
    const r = updateCourseFormSchema.safeParse({ link: "https://meet.example.org/l" });
    expect(r.success && r.data.trainingLink).toBe("https://meet.example.org/l");
  });

  it("prefers trainingLink when both are sent", () => {
    const r = updateCourseFormSchema.safeParse({
      link: "https://meet.example.org/l",
      trainingLink: "https://meet.example.org/t",
    });
    expect(r.success && r.data.trainingLink).toBe("https://meet.example.org/t");
    if (r.success) expect(r.data).not.toHaveProperty("link");
  });

  it("keeps an empty link as a clear", () => {
    const r = updateCourseFormSchema.safeParse({ trainingLink: "" });
    expect(r.success && r.data.trainingLink).toBe("");
  });

  it("rejects a link that is not a URL", () => {
    expect(issuePaths(updateCourseFormSchema.safeParse({ link: "not a url" }))).toContain(
      "trainingLink",
    );
  });

  it("strips cut", () => {
    const r = updateCourseFormSchema.safeParse({ cut: 5, title: "New" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data).not.toHaveProperty("cut");
  });
});

describe("courseCategoryError", () => {
  const stored = { courseType: "Skill Development", category: "Industry Skills" };
  it("passes when neither half is sent, even for a legacy row", () => {
    expect(courseCategoryError({}, { courseType: "Workshop", category: "Misc" })).toBeNull();
  });
  it("checks a lone category against the stored course type", () => {
    expect(courseCategoryError({ category: "Professional Skills" }, stored)).toBeNull();
    expect(courseCategoryError({ category: "Undergraduate" }, stored)).toMatch(/Skill Development/);
  });
  it("checks a lone course type against the stored category", () => {
    expect(courseCategoryError({ courseType: "Finishing School" }, stored)).toMatch(
      /Finishing School/,
    );
  });
});

describe("changesApprovedTerms", () => {
  const start = new Date("2026-12-10T10:00:00.000Z");
  const end = new Date("2026-12-20T10:00:00.000Z");
  const stored = {
    cost: "1500.00",
    startDate: start,
    endDate: end,
    title: "Robotics",
    courseType: "Skill Development",
  };

  it("ignores values that are resent unchanged", () => {
    expect(
      changesApprovedTerms(stored, {
        cost: 1500,
        startDate: new Date(start.getTime() + 30 * 1000), // same minute
        endDate: new Date(end),
        title: "  Robotics ",
        course_type: "Skill Development",
      }),
    ).toBe(false);
  });

  it.each([
    ["cost", { cost: 1600 }],
    ["startDate", { startDate: new Date(start.getTime() + 60 * 1000) }],
    ["endDate", { endDate: new Date(end.getTime() + day) }],
    ["title", { title: "Robotics 2" }],
    ["course type", { course_type: "Finishing School" }],
  ])("detects a change of %s", (_, next) => {
    expect(changesApprovedTerms(stored, next)).toBe(true);
  });
});
