import { vi } from "vitest";
import { testDbUrl } from "./testDbUrl";

/**
 * Environment and mocks for route tests. Runs before each test file imports the
 * app, so modules that read process.env at import time see these values.
 * Nothing here is a real secret: the values only sign tokens inside the test.
 */
process.env.NODE_ENV = "test";
process.env.DB_MODE = "local";
process.env.DB_URL_LOCAL = testDbUrl();
process.env.AUTH_SECRET_STU = "test-secret-student";
process.env.AUTH_SECRET_PT = "test-secret-partner";
process.env.AUTH_SECRET_AD = "test-secret-admin";
process.env.SUPABASE_PROJECT_URL ??= "http://localhost:54321";
process.env.SUPABASE_SERVICE_KEY ??= "test-service-key";
process.env.EMAIL = "noreply@test.local";
process.env.SENTRY_DSN = "";
process.env.ALLOWED_ORIGINS = "http://localhost:5173";

/** No mail leaves the machine; tests can inspect calls through this mock. */
vi.mock("../utils/mailer", () => ({
  transporter: { sendMail: vi.fn(async () => ({ messageId: "test" })) },
  FROM_ADDRESS: "noreply@test.local",
}));

/** No calls to Razorpay. */
vi.mock("../razporpay", () => ({
  razorpay: {
    // A new id per call: account.rzpyContactId is unique.
    customers: {
      create: vi.fn(async () => ({ id: `cust_test_${Math.random().toString(36).slice(2, 12)}` })),
    },
    orders: {
      create: vi.fn(async () => ({ id: "order_test" })),
      fetch: vi.fn(async () => ({ id: "order_test", receipt: "ref_test" })),
    },
  },
  RAZORPAY_KEYSEC: "test-key-secret",
  RZPY_WH_SECRET: "test-webhook-secret",
}));
