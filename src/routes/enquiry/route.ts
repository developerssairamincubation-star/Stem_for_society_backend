import { Router, urlencoded } from "express";
import {
  individualOrInstitutionRegistration,
  campusAmbassadorRegistration,
  createInsitutitionRegistration,
  createInstitutionInquiry,
  createPartnerInquiry,
  requireLegacyBookings,
} from "./controller";

const enquiryRouter = Router();

// Retired paid bookings: 410 unless LEGACY_BOOKINGS_ENABLED=true.
enquiryRouter.post("/ind_inst", requireLegacyBookings, urlencoded({ extended: true }), individualOrInstitutionRegistration);
enquiryRouter.post("/ca", campusAmbassadorRegistration);
enquiryRouter.post("/plans", requireLegacyBookings, createInsitutitionRegistration);

// v3 inquiries (nothing is paid). The /enquiry rate limit in app.ts applies.
enquiryRouter.post("/institution", createInstitutionInquiry);
enquiryRouter.post("/partner", createPartnerInquiry);

export default enquiryRouter;
