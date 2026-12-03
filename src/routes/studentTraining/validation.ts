import { z } from "zod";
import { ACADEMY_SKILLS } from "../../utils/courseCategories";

export const studentTrainingFeedbackSchema = z.object({
  rating: z.number().positive().max(5),
  feedback: z.string().min(3).max(200, "Feedback cannot exceed 200 characters"),
});

/**
 * Query for GET /trainings/upcoming. Both are optional; unknown keys are
 * ignored, bad values are a 400.
 */
export const upcomingTrainingsQuerySchema = z.object({
  skill: z
    .enum(ACADEMY_SKILLS, {
      error: () => `Skill must be one of: ${ACADEMY_SKILLS.join(", ")}`,
    })
    .optional(),
  limit: z.coerce
    .number({ error: (issue) => (issue.input === undefined ? undefined : "Limit must be a whole number from 1 to 50") })
    .int("Limit must be a whole number from 1 to 50")
    .min(1, "Limit must be a whole number from 1 to 50")
    .max(50, "Limit must be a whole number from 1 to 50")
    .default(20),
});
