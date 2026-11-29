import { inquiryTable } from "../db/schema";
import { inquiryNotifyEmail } from "./flags";
import { debugLog } from "./logger";
import { FROM_ADDRESS, transporter } from "./mailer";
import { reportServerError } from "./reportError";

/**
 * The two emails a new inquiry sends: a notice to the team with everything the
 * visitor entered, and a short acknowledgement to the visitor. Every value the
 * visitor typed is escaped before it goes into HTML, and stripped of line
 * breaks before it goes into a header.
 */

type InquiryRow = typeof inquiryTable.$inferSelect;

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
}

/** One line, safe for a Subject header. */
function headerSafe(value: string, max = 120): string {
  return value.replace(/[\r\n\t]+/g, " ").trim().slice(0, max);
}

const PLAN_LABELS: Record<string, string> = {
  foundation: "Foundation",
  "career-launch": "Career Launch",
  "leadership-thinking": "Leadership & Thinking",
  "innovator-entrepreneur": "Innovator & Entrepreneur",
  custom: "Custom plan",
};

export function planLabel(plan: string | null | undefined): string {
  if (!plan) return "";
  return PLAN_LABELS[plan] ?? plan;
}

function detailRows(inquiry: InquiryRow): Array<[string, string | null | undefined]> {
  if (inquiry.kind === "institution") {
    return [
      ["Plan", planLabel(inquiry.plan)],
      ["Name", inquiry.name],
      ["Designation", inquiry.designation],
      ["Institute", inquiry.organisationName],
      ["Department", inquiry.department],
      ["Email", inquiry.email],
      ["Phone", inquiry.phone],
      ["Address", inquiry.address],
      ["City", inquiry.city],
      ["State", inquiry.state],
      ["Preferred date", inquiry.preferredDate],
      ["Preferred time", inquiry.preferredTime],
      ["Message", inquiry.message],
      ["Source page", inquiry.sourcePage],
    ];
  }
  return [
    ["Organisation", inquiry.organisationName],
    ["Organisation type", inquiry.organisationType],
    ["Email", inquiry.email],
    ["Phone", [inquiry.countryCode, inquiry.phone].filter(Boolean).join(" ")],
    ["Website", inquiry.website],
    ["Location", inquiry.state],
    ["Collaboration interest", inquiry.collaborationInterest],
    ["Activities", inquiry.activities],
    ["Details", inquiry.message],
    ["Source page", inquiry.sourcePage],
  ];
}

function shell(title: string, bodyHtml: string): string {
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f5f6f8;font-family:Arial,Helvetica,sans-serif;color:#1f2933">
<div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:8px;padding:24px">
<h2 style="margin:0 0 16px;font-size:20px">${escapeHtml(title)}</h2>
${bodyHtml}
<p style="margin:24px 0 0;font-size:12px;color:#6b7280">STEM for Society</p>
</div></body></html>`;
}

export function buildTeamNotification(inquiry: InquiryRow) {
  const kindLabel = inquiry.kind === "institution" ? "Institution inquiry" : "Partner inquiry";
  const who =
    inquiry.organisationName || inquiry.name || inquiry.email;
  const subject = headerSafe(
    inquiry.kind === "institution"
      ? `New ${kindLabel} (${planLabel(inquiry.plan)}): ${who}`
      : `New ${kindLabel}: ${who}`,
    180,
  );

  const rows = detailRows(inquiry).filter(([, v]) => v !== null && v !== undefined && v !== "");
  const htmlRows = rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 12px 6px 0;vertical-align:top;font-weight:bold;white-space:nowrap">${escapeHtml(label)}</td>` +
        `<td style="padding:6px 0;white-space:pre-wrap">${escapeHtml(String(value))}</td></tr>`,
    )
    .join("");
  const html = shell(
    `New ${kindLabel}`,
    `<table style="border-collapse:collapse;font-size:14px">${htmlRows}</table>` +
      `<p style="font-size:13px;color:#6b7280">Reference: ${escapeHtml(inquiry.id)}</p>`,
  );
  const text =
    `New ${kindLabel}\n\n` +
    rows.map(([label, value]) => `${label}: ${value}`).join("\n") +
    `\n\nReference: ${inquiry.id}\n`;

  return { subject, html, text };
}

export function buildAcknowledgement(inquiry: InquiryRow) {
  const greetingName = inquiry.kind === "institution" ? inquiry.name : inquiry.organisationName;
  const greeting = greetingName ? `Dear ${greetingName},` : "Hello,";
  const what =
    inquiry.kind === "institution"
      ? `your inquiry about the ${planLabel(inquiry.plan)} plan`
      : "your interest in partnering with STEM for Society";
  const subject = "We have received your inquiry - STEM for Society";
  const lines = [
    greeting,
    `Thank you for ${what}. Our team will review it and get back to you shortly.`,
    "If you need to add anything, simply reply to this email.",
    "Warm regards,\nSTEM for Society",
  ];
  const html = shell(
    "Thank you for reaching out",
    lines
      .map((l) => `<p style="font-size:14px;line-height:1.5;white-space:pre-line">${escapeHtml(l)}</p>`)
      .join(""),
  );
  const text = lines.join("\n\n") + "\n";
  return { subject, html, text };
}

/**
 * Sends both emails. Never rejects: a mail failure is reported and the inquiry
 * (already committed) stands. Logs the inquiry id only.
 */
export async function sendInquiryEmails(inquiry: InquiryRow): Promise<void> {
  try {
    const team = buildTeamNotification(inquiry);
    const ack = buildAcknowledgement(inquiry);
    const results = await Promise.allSettled([
      transporter.sendMail({
        from: FROM_ADDRESS,
        to: inquiryNotifyEmail(),
        replyTo: inquiry.email,
        subject: team.subject,
        html: team.html,
        text: team.text,
      }),
      transporter.sendMail({
        from: FROM_ADDRESS,
        to: inquiry.email,
        replyTo: inquiryNotifyEmail(),
        subject: ack.subject,
        html: ack.html,
        text: ack.text,
      }),
    ]);
    results.forEach((result, i) => {
      if (result.status === "rejected") {
        reportServerError(
          result.reason,
          i === 0 ? "inquiryTeamNotification" : "inquiryAcknowledgement",
        );
      }
    });
    debugLog("[inquiry] emails attempted for", inquiry.id);
  } catch (error) {
    reportServerError(error, "sendInquiryEmails");
  }
}
