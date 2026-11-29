import { Router } from "express";
import { 
    sendOTP, 
    sendOTPReset, 
    verifyOTP, 
    sendCourseRegistrationEmail,
    sendInstitutionPartnershipEmail,
    sendGeneralPaymentEmail
} from "./controller";

const emailRouter = Router();

// OTP Routes
emailRouter.post("/sendOTP", sendOTP);
emailRouter.post("/verifyOTP", verifyOTP);
emailRouter.post("/resetOTP", sendOTPReset);

// Payment Success Email Routes
emailRouter.post("/send-course-registration", sendCourseRegistrationEmail);
emailRouter.post("/send-institution-booking", sendInstitutionPartnershipEmail);
// Not called by the v3 frontend; kept working for older clients.
emailRouter.post("/send-general-payment", sendGeneralPaymentEmail);

export default emailRouter;
