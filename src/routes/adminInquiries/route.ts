import { Router } from "express";
import { requireAuthToken } from "../../middleware";
import {
  addInquiryNote,
  getInquiry,
  getInquiryOwners,
  getInquirySchedule,
  getInquirySummary,
  listInquiries,
  updateInquiry,
} from "./controller";

/** v3 Institution and Partner inquiries. Admin only. */
const adminInquiriesRouter = Router();

adminInquiriesRouter.use(requireAuthToken("ADMIN"));

adminInquiriesRouter.get("/", listInquiries);
// Fixed paths before /:id so they are not read as an id.
adminInquiriesRouter.get("/summary", getInquirySummary);
adminInquiriesRouter.get("/schedule", getInquirySchedule);
adminInquiriesRouter.get("/owners", getInquiryOwners);
adminInquiriesRouter.get("/:id", getInquiry);
adminInquiriesRouter.patch("/:id", updateInquiry);
adminInquiriesRouter.post("/:id/notes", addInquiryNote);

export default adminInquiriesRouter;
