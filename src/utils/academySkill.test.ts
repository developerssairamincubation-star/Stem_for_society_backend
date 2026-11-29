import { describe, expect, it } from "vitest";
import {
  ACADEMY_SKILLS,
  CATEGORIES_BY_COURSE_TYPE,
  academySkillOf,
  coursePairsFor,
  isAcademySkill,
  withAcademySkill,
} from "./courseCategories";

describe("academySkillOf", () => {
  it.each([
    ["Skill Development", "Industry Skills", "Industry Skills"],
    ["Skill Development", "Professional Skills", "Professional Skills"],
    ["Finishing School", "Class 8 - 10", "Finishing School"],
    ["Finishing School", "Class 11 - 12", "Finishing School"],
    ["Finishing School", "Undergraduate", "Finishing School"],
    ["Finishing School", "Postgraduate", "Finishing School"],
  ])("%s + %s -> %s", (courseType, category, expected) => {
    expect(academySkillOf({ courseType, category })).toBe(expected);
  });

  it.each([
    ["Skill Development", "Web Development"],
    ["Skill Development", "Undergraduate"],
    ["Finishing School", "Industry Skills"],
    ["Bootcamp", "Industry Skills"],
    ["Finishing School", null],
    [null, "Industry Skills"],
    [undefined, undefined],
  ])("legacy or invalid pair %s + %s -> null", (courseType, category) => {
    expect(academySkillOf({ courseType, category })).toBeNull();
  });
});

describe("coursePairsFor", () => {
  it("maps Industry Skills to Skill Development / Industry Skills", () => {
    expect(coursePairsFor("Industry Skills")).toEqual({
      courseType: "Skill Development",
      categories: ["Industry Skills"],
    });
  });

  it("maps Professional Skills to Skill Development / Professional Skills", () => {
    expect(coursePairsFor("Professional Skills")).toEqual({
      courseType: "Skill Development",
      categories: ["Professional Skills"],
    });
  });

  it("maps Finishing School to all four levels", () => {
    expect(coursePairsFor("Finishing School")).toEqual({
      courseType: "Finishing School",
      categories: ["Class 8 - 10", "Class 11 - 12", "Undergraduate", "Postgraduate"],
    });
  });

  it("every pair it returns maps back to the same programme", () => {
    for (const skill of ACADEMY_SKILLS) {
      const { courseType, categories } = coursePairsFor(skill);
      for (const category of categories) {
        expect(academySkillOf({ courseType, category })).toBe(skill);
      }
    }
  });

  it("together the three programmes cover every valid pair exactly once", () => {
    const pairs = ACADEMY_SKILLS.flatMap((s) => {
      const { courseType, categories } = coursePairsFor(s);
      return categories.map((c) => `${courseType}|${c}`);
    });
    const valid = Object.entries(CATEGORIES_BY_COURSE_TYPE).flatMap(([t, cs]) =>
      cs.map((c) => `${t}|${c}`),
    );
    expect(new Set(pairs).size).toBe(pairs.length);
    expect([...pairs].sort()).toEqual([...valid].sort());
  });
});

describe("isAcademySkill", () => {
  it("accepts the three programmes only", () => {
    for (const s of ACADEMY_SKILLS) expect(isAcademySkill(s)).toBe(true);
    expect(isAcademySkill("Skill Development")).toBe(false);
    expect(isAcademySkill("industry skills")).toBe(false);
    expect(isAcademySkill(undefined)).toBe(false);
  });
});

describe("withAcademySkill", () => {
  it("adds academySkill and keeps every field", () => {
    const row = {
      id: "1",
      title: "T",
      courseType: "Finishing School",
      category: "Undergraduate",
      instructor: { firstName: "Pat" },
    };
    expect(withAcademySkill(row)).toEqual({ ...row, academySkill: "Finishing School" });
  });

  it("sets null for a legacy pair and does not mutate the input", () => {
    const row = { id: "2", courseType: "Skill Development", category: "Data Science" };
    const out = withAcademySkill(row);
    expect(out).toEqual({ ...row, academySkill: null });
    expect(row).not.toHaveProperty("academySkill");
  });
});
