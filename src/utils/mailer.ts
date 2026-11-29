const nodemailer = require("nodemailer");

/**
 * The one outgoing-mail transport (Gmail, authenticated as EMAIL).
 *
 * Kept in its own module so every sender shares it and tests can replace it
 * without touching the email templates.
 */
export const transporter: {
  sendMail: (options: Record<string, unknown>) => Promise<unknown>;
} = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL,
    pass: process.env.APP_PASS,
  },
});

/** Sender address; see the note on FROM_ADDRESS in routes/email/controller.ts. */
export const FROM_ADDRESS = process.env.EMAIL ?? "info@stemforsociety.org";
