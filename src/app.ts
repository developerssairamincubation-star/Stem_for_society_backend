/**
 * The Express application, without a listening socket.
 *
 * Split out of index.ts so route tests can drive the real app (middleware,
 * limiters, routers, error handlers) through supertest without binding a port.
 * index.ts imports Sentry's instrumentation first and then this module.
 */
import cookieParser from "cookie-parser";
import "dotenv/config";
import * as Sentry from "@sentry/node";
import "./utils/zodConfig";
import {
  authLimiters,
  corsMiddleware,
  globalLimiter,
  otpSendLimiter,
  otpVerifyLimiter,
  otpVerifyByEmailLimiter,
  clientErrorLimiter,
  CORS_DENIED,
  paymentLimiter,
  securityHeaders,
} from "./security";
import express, { Application, Request, Response } from "express";
import { db } from "./db/connection";
import { isDevelopmentEnv } from "./utils/env";
import { requestLogger } from "./utils/requestLog";
import adminAuthRouter from "./routes/adminAuth/route";
import adminPartnersRouter from "./routes/adminPartners/route";
import adminStudentsRouter from "./routes/adminStudents/route";
import adminTrainingRouter from "./routes/adminTrainings/route";
import authRouter from "./routes/auth/route";
import blogsRouter from "./routes/blog/route";
import partnerAuthRouter from "./routes/partnerAuth/route";
import partnerMiscRouter from "./routes/partnerMisc/route";
import partnerStudentsRouter from "./routes/partnerStudents/route";
import paymentRouter from "./routes/payments/route";
import studentTrainingRouter from "./routes/studentTraining/route";
import trainingRouter from "./routes/training/route";
import homeRouter from "./routes/home/route";
import emailRouter from "./routes/email/route"

import enquiryRouter from "./routes/enquiry/route";
import clientErrorsRouter from "./routes/clientErrors/route";
import adminApplicationsRouter from "./routes/adminEnquiry/route";
import adminInquiriesRouter from "./routes/adminInquiries/route";
import adminDataRouter from "./routes/adminData/route";

const app: Application = express();

// Special middleware for webhook that preserves raw body for signature verification
// Razorpay webhook payloads are a few kilobytes. The old 50mb cap let anyone
// make the server buffer 50 MB per request before the signature was checked.
app.use("/payments/verify", express.raw({
  type: "application/json",
  limit: "1mb",
}));

// Standard JSON middleware for all other routes. The body cap keeps a single
// oversized request from exhausting memory.
app.use(express.json({ limit: "1mb" }));

// Behind Render/Netlify the client IP arrives in X-Forwarded-For. Without
// this, every request looks like it comes from the proxy and the rate limits
// below would be shared by all users at once.
app.set("trust proxy", 1);

// One line per request. debugLog is silent outside development, so without
// this the deployed API produced no per-request output at all.
app.use(requestLogger());

app.use(securityHeaders());
app.use(corsMiddleware());
app.use(cookieParser());
app.use(globalLimiter);

app.get("/", (req: Request, res: Response) => {
  res.send("Welcome to Express & TypeScript Server");
});

// Health check endpoint
app.get("/health", async (req: Request, res: Response) => {
  try {
    // Test database connection
    await db.query.userTable.findFirst();
    // Public endpoint: status only. The environment name and route list told
    // a visitor more about the deployment than a health check needs to.
    res.json({
      status: "healthy",
      timestamp: new Date().toISOString(),
      database: "connected",
    });
  } catch (error) {
    console.error("Health check failed:", error);
    res.status(503).json({
      status: "unhealthy",
      timestamp: new Date().toISOString(),
      database: "disconnected",
      error: isDevelopmentEnv() ? error : "Database connection failed"
    });
  }
});

// Handle preflight requests
app.options("*", corsMiddleware());

/**
 * Tighter limits on the endpoints worth attacking: credential guessing, OTP
 * brute force, OTP flooding (which also spends real email quota), and the
 * endpoints that create payment orders. Registered before the routers so they
 * run first.
 */
// One call per mount: each endpoint gets its own counter rather than all five
// sharing a single bucket (see authLimiters).
app.use("/auth/sign-in", authLimiters());
app.use("/auth/register", authLimiters());
app.use("/auth/reset-password", authLimiters());
app.use("/admin/auth/sign-in", authLimiters());
app.use("/partner/auth/sign-in", authLimiters());
// Registration creates an account and a Razorpay contact and uploads files;
// it gets its own counters like the other credential endpoints.
app.use("/partner/auth/register", authLimiters());
// Google sign-in creates accounts and mints sessions; same limits as sign-in.
app.use("/auth/google", authLimiters());
app.use(["/email/sendOTP", "/email/resetOTP"], otpSendLimiter);
app.use("/email/verifyOTP", otpVerifyLimiter, otpVerifyByEmailLimiter);
app.use("/payments/create", paymentLimiter);
app.use("/client-errors", clientErrorLimiter);
// Receipt endpoints now resolve the payment server-side before sending, so
// each call costs database work even when it is rejected. 20/hour is well
// above what a real checkout needs and well below useful abuse.
app.use(
  [
    "/email/send-course-registration",
    "/email/send-institution-booking",
    "/email/send-general-payment",
  ],
  paymentLimiter,
);
app.use("/enquiry", paymentLimiter);

app.use("/auth", authRouter);
app.use("/trainings", studentTrainingRouter);

app.use("/partner/auth", partnerAuthRouter);
app.use("/partner/trainings", trainingRouter);
app.use("/partner/students", partnerStudentsRouter);
app.use("/partner/misc", partnerMiscRouter);

app.use("/admin/auth", adminAuthRouter);
app.use("/admin/students", adminStudentsRouter);
app.use("/admin/partners", adminPartnersRouter);
app.use("/admin/trainings", adminTrainingRouter);
app.use("/admin/applications", adminApplicationsRouter);
app.use("/admin/inquiries", adminInquiriesRouter);
// Transactions list, CSV exports and deletes (admin only).
app.use("/admin", adminDataRouter);

app.use("/blogs", blogsRouter);
app.use("/enquiry", enquiryRouter);
app.use("/payments", paymentRouter);
app.use("/home", homeRouter);

app.use("/client-errors", clientErrorsRouter);

app.use("/email", emailRouter);

// Unmatched routes. This previously logged and then returned without sending
// anything, so every 404 hung the client until it timed out and held a
// connection open for the duration.
app.use("*", (req: Request, res: Response) => {
  res.status(404).json({ error: "Not found" });
});


const uploadMessages: Record<string, string> = {
  LIMIT_FILE_SIZE: "That file is too large. Images must be 5 MB or smaller.",
  LIMIT_FIELD_VALUE: "One of the fields is too long to submit.",
  LIMIT_FILE_COUNT: "Too many files were attached.",
  LIMIT_FIELD_COUNT: "Too many fields were submitted.",
  LIMIT_UNEXPECTED_FILE: "An unexpected file was attached.",
};

/**
 * Errors the caller caused, mapped to the response they get. These are refused
 * on purpose rather than server faults, so they are answered here and kept out
 * of Sentry. Returns undefined for anything else.
 */
function clientFaultResponse(
  err: any,
): { status: number; error: string } | undefined {
  // A blocked cross-origin request is a deliberate refusal, not a server fault.
  if (err?.message === CORS_DENIED) {
    return { status: 403, error: "Origin not allowed" };
  }
  /**
   * Upload failures are the caller's to fix, not server faults. Multer raises
   * these after the request body is parsed, so without this they reached the
   * catch-all below and came back as an opaque 500 - which is what an author
   * saw after writing an entire article and attaching a photo from a phone.
   */
  if (err?.code && uploadMessages[err.code]) {
    return { status: 400, error: uploadMessages[err.code] };
  }
  if (err?.name === "UnsupportedImageType") {
    return { status: 400, error: err.message };
  }
  /**
   * Body-parser refusals: a body over the size cap, or JSON that does not
   * parse. Both are the caller's fault but came back as 500s, which also
   * counted them as server errors.
   */
  if (err?.type === "entity.too.large") {
    return { status: 413, error: "Request is too large" };
  }
  if (err?.type === "entity.parse.failed") {
    return { status: 400, error: "Request body is not valid JSON" };
  }
  return undefined;
}

/**
 * Sentry's Express handler, registered after every route so it sees the errors
 * they throw. It only reports; the handler below still decides what the client
 * is told, so error responses are unchanged.
 *
 * Sentry's default reports any error that carries no status below 500, which
 * included every CORS refusal and upload-limit error above. Otherwise this is
 * the same rule as the default.
 */
Sentry.setupExpressErrorHandler(app, {
  shouldHandleError(err) {
    if (clientFaultResponse(err)) return false;
    const status = err.status || err.statusCode || err.status_code || err.output?.statusCode;
    return status ? parseInt(String(status), 10) >= 500 : true;
  },
});

// Global error handler
app.use((err: any, req: Request, res: Response, next: any) => {
  const clientFault = clientFaultResponse(err);
  if (clientFault) {
    res.status(clientFault.status).json({ error: clientFault.error });
    return;
  }

  console.error('Unhandled error:', err);
  res.status(500).json({
    error: 'Internal server error',
    // Only a development run may see the underlying message; anything else
    // (including an unset NODE_ENV, which is the deployed case) gets the
    // generic text, so stack detail never reaches a client.
    message: isDevelopmentEnv() ? err.message : 'Something went wrong'
  });
});


export { app };
export default app;
