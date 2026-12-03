import { z } from "zod";

export const approveTrainingSchema = z
  .object({
    decision: z.literal("approve"),
    startDate: z.coerce.date({ error: (issue) => (issue.input === undefined ? "Start date is required" : undefined) }),
    endDate: z.coerce.date({ error: (issue) => (issue.input === undefined ? "End date is required" : undefined) }),
    cut: z
      .number()
      .positive("Percentage cannot be 0 or below 0")
      .int(
        "Only whole numbers allowed. Percentage in decimal places are prohibited",
      )
      .min(10)
      .max(90),
  })
  .refine(({ endDate, startDate }) => endDate > startDate, {
    message: "End date should be greated than start date!",
  })
  .or(z.object({ decision: z.literal("deny") }));
