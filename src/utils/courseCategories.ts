/**
 * Our Academics: the valid course types and the categories each allows.
 *
 * Industry Skills and Professional Skills are "Skill Development" courses told
 * apart by category; Finishing School is its own type whose category is a
 * level. The frontend menus filter on these exact strings. Only new writes are
 * checked - older rows with free-text categories still load and list.
 */
export const COURSE_TYPES = ["Skill Development", "Finishing School"] as const;
export type CourseType = (typeof COURSE_TYPES)[number];

export const CATEGORIES_BY_COURSE_TYPE: Record<CourseType, readonly string[]> = {
  "Skill Development": ["Industry Skills", "Professional Skills"],
  "Finishing School": ["Class 8 - 10", "Class 11 - 12", "Undergraduate", "Postgraduate"],
};

export function isCourseType(value: unknown): value is CourseType {
  return typeof value === "string" && (COURSE_TYPES as readonly string[]).includes(value);
}

export function isValidCategory(
  courseType: string | null | undefined,
  category: string | null | undefined,
): boolean {
  if (!isCourseType(courseType) || !category) return false;
  return CATEGORIES_BY_COURSE_TYPE[courseType].includes(category);
}

/** Message for an invalid pair, naming what is allowed. */
export function categoryErrorMessage(courseType: string | null | undefined): string {
  if (!isCourseType(courseType)) {
    return `Course type must be one of: ${COURSE_TYPES.join(", ")}`;
  }
  return `Category for ${courseType} must be one of: ${CATEGORIES_BY_COURSE_TYPE[courseType].join(", ")}`;
}

/**
 * The three Our Academy programmes a course belongs to. They are derived from
 * the stored pair, never stored themselves:
 *   Skill Development + Industry Skills     -> Industry Skills
 *   Skill Development + Professional Skills -> Professional Skills
 *   Finishing School  + any level           -> Finishing School (the level is the audience)
 */
export const ACADEMY_SKILLS = [
  "Industry Skills",
  "Professional Skills",
  "Finishing School",
] as const;
export type AcademySkill = (typeof ACADEMY_SKILLS)[number];

export function isAcademySkill(value: unknown): value is AcademySkill {
  return typeof value === "string" && (ACADEMY_SKILLS as readonly string[]).includes(value);
}

/** The programme of a course, or null when its type/category pair is not a valid one (older rows). */
export function academySkillOf(row: {
  courseType?: string | null;
  category?: string | null;
}): AcademySkill | null {
  if (!isValidCategory(row.courseType, row.category)) return null;
  if (row.courseType === "Finishing School") return "Finishing School";
  return isAcademySkill(row.category) ? row.category : null;
}

/** Adds academySkill to a row; keeps every existing field. */
export function withAcademySkill<T extends { courseType?: string | null; category?: string | null }>(
  row: T,
): T & { academySkill: AcademySkill | null } {
  return { ...row, academySkill: academySkillOf(row) };
}

/** The stored (courseType, category) pairs that make up one programme, for SQL filters. */
export function coursePairsFor(skill: AcademySkill): { courseType: CourseType; categories: readonly string[] } {
  if (skill === "Finishing School") {
    return { courseType: "Finishing School", categories: CATEGORIES_BY_COURSE_TYPE["Finishing School"] };
  }
  return { courseType: "Skill Development", categories: [skill] };
}
