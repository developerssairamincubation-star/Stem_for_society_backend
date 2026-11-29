import { z } from "zod";
import { rejectionReasonSchema } from "../adminTrainings/validation";

/** Body of POST /admin/partners/:partnerId/decision. reason only applies to deny. */
export const partnerDecisionSchema = z.object({
  decision: z.literal("approve").or(z.literal("deny")),
  reason: rejectionReasonSchema,
});
