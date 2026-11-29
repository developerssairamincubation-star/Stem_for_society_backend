import { and, eq, inArray, or, SQL } from "drizzle-orm";
import { trainingTable } from "../db/schema";
import { ACADEMY_SKILLS, AcademySkill, coursePairsFor } from "./courseCategories";

/**
 * SQL condition: the course's (courseType, category) is a valid pair of the
 * given programme, or of any Our Academy programme when none is given. Rows
 * with a legacy free-text category never match.
 */
export function academySkillCondition(skill?: AcademySkill): SQL {
  const skills = skill ? [skill] : ACADEMY_SKILLS;
  const conditions = skills.map((s) => {
    const { courseType, categories } = coursePairsFor(s);
    return and(
      eq(trainingTable.courseType, courseType),
      inArray(trainingTable.category, [...categories]),
    )!;
  });
  return conditions.length === 1 ? conditions[0] : or(...conditions)!;
}
