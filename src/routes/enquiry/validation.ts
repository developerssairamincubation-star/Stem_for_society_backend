import { or } from "drizzle-orm";
import { z } from "zod";

const urlPattern = /^(https?:\/\/)?(www\.)?linkedin\.com\/(in|company)\/[a-z0-9_%\-]{3,100}\/?(\?.*)?$/i;

export const IndividualOrInstitutionnSchema = z.object({
  name : z
  .string({ error: (issue) => (issue.input === undefined ? "Name is required!" : undefined) })
  .min(3, "Name must be at least 3 characters")
  .max(100, "Name is too long"),

  mobile : z
  .string({ error: (issue) => (issue.input === undefined ? "Mobile is required!" : undefined) })
  .regex(/^[6789]\d{9}$/, "Mobile number is invalid"),

  email : z.string().trim().toLowerCase().email("Invalid email"),
  type : z.enum(["individual", "institution"]),
  designation : z.string().max(100).nullish().or(z.literal("")),
  OrganizationName : z.string().max(200).nullish().or(z.literal("")),
  requirements : z.string().max(1000).nullish().or(z.literal("")),
  concerns : z.string().max(1000).nullish().or(z.literal("")),
  serviceInterest : z.string().max(200).nullish().or(z.literal("")),
  selectedDate: z.string().min(2, "Select a valid date"),
  selectedTime: z.string().min(2, "Select a valid time"),
  // `amount` is deliberately absent: the price is derived on the server from
  // `type` and `serviceInterest`. Zod strips it, so a client that still sends
  // one cannot influence what it is charged (SFS-02).
})

export const institutionPlanSchema = z.object({
  schoolName: z
    .string({ error: (issue) => (issue.input === undefined ? "School name is required!" : undefined) })
    .min(3, "School name is too short")
    .max(100, "School name is too long"),
  contactName: z
    .string({ error: (issue) => (issue.input === undefined ? "Name is required!" : undefined) })
    .min(3, "Name is too short")
    .max(100, "Name is too long"),
  contactMobile: z
    .string({ error: (issue) => (issue.input === undefined ? "Mobile is required!" : undefined) })
    .regex(/^[6789]\d{9}$/, "Mobile number is invalid"),
  contactEmail: z.string().trim().toLowerCase().email("Invalid email"),
  studentsCount: z.number().positive("Student count must be more than 0"),
  addressLine1: z.string().min(10).max(200),
  addressLine2: z.string().min(5).max(100).nullish().or(z.literal("")),
  city: z
    .string()
    .min(2, "Invalid city")
    .max(100, "Maximum city name limit is 100 characters"),
  state: z
    .string()
    .min(2, "Invalid state")
    .max(100, "Maximum state name limit is 100 characters only"),
  pincode: z.string().regex(/^[0-9]{6}$/, "Invalid pincode"),
  plan: z.enum(["Basics", "Premium"]),
  selectedDate: z.string().min(2, "Select a valid date"),
  selectedTime: z.string().min(2, "Select a valid time"),
});

export const caRegistrationSchema = z.object({
  firstName: z
    .string({ error: (issue) => (issue.input === undefined ? "First name is required!" : undefined) })
    .min(3, "First name must be at least 3 characters")
    .max(100, "First name is too long"),
  lastName: z
    .string()
    .max(100, "Last name is too long")
    .nullish()
    .or(z.literal("")),
  email: z.string().trim().toLowerCase().email("Invalid email"),
  mobile: z
    .string({ error: (issue) => (issue.input === undefined ? "Mobile is required!" : undefined) })
    .regex(/^[6789]\d{9}$/, "Mobile number is invalid"),
  eduType: z.enum(["UG", "PG", "PhD"]), // Assuming caEducationType() returns a string
  department: z.string().max(100, "Department must be at most 100 characters"),
  collegeName: z
    .string()
    .max(200, "College name must be at most 200 characters"),
  yearInCollege: z.number().positive().optional(),
  collegeCity: z
    .string()
    .max(200, "College city must be at most 200 characters"),
  dob: z.coerce.date().nullish(),
  linkedin: z
    .string()
    .trim()
    .regex(urlPattern, "Only valid LinkedIn links are allowed"),
});

/* -------------------------------------------------------------------------- */
/* v3 inquiries: Institution page and Partner With Us page. Nothing is paid.   */
/* -------------------------------------------------------------------------- */

export const INSTITUTION_PLANS = [
  "foundation",
  "career-launch",
  "leadership-thinking",
  "innovator-entrepreneur",
  "custom",
] as const;

export const PREFERRED_TIMES = [
  "10:30 AM",
  "11:30 AM",
  "12:30 PM",
  "3:30 PM",
  "4:30 PM",
  "5:30 PM",
] as const;

export const ORGANISATION_TYPES = [
  "Educational Institution",
  "Startup",
  "Corporate",
  "Incubator / Innovation Centre",
  "Research Organisation",
  "Non-profit / NGO",
  "Government Body",
  "Other",
] as const;

export const COLLABORATION_INTERESTS = [
  "Industry Skills programmes",
  "Professional Skills programmes",
  "Finishing School",
  "Institution training plans",
  "Campus Ambassador programme",
  "Network Beyond Campus",
  "Scientific Communication",
  "Mentorship and expert sessions",
  "Hosting a webinar or workshop",
  "Internships and industry exposure",
  "Other",
] as const;

export const PARTNER_LOCATIONS = [
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chhattisgarh",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
  "Andaman and Nicobar Islands",
  "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Jammu and Kashmir",
  "Ladakh",
  "Lakshadweep",
  "Puducherry",
  "Outside India",
] as const;

/** Today's date (YYYY-MM-DD) in India, where the team and the calendar are. */
export function todayInKolkata(now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** True for a YYYY-MM-DD string that names a real calendar day. */
export function isRealDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === mo - 1 &&
    date.getUTCDate() === d
  );
}

/** Blank optional fields ("" or whitespace, or null) mean "not given". */
const blankToUndefined = (v: unknown) =>
  v === null || (typeof v === "string" && v.trim() === "") ? undefined : v;

const optionalText = (max: number, label: string) =>
  z.preprocess(
    blankToUndefined,
    z
      .string({ error: (issue) => (issue.input === undefined ? undefined : `${label} must be text`) })
      .trim()
      .max(max, `${label} must be at most ${max} characters`)
      .optional(),
  );

const requiredText = (max: number, label: string, min = 1) =>
  z
    .string({ error: (issue) => (issue.input === undefined ? `${label} is required` : `${label} must be text`) })
    .trim()
    .min(min, min > 1 ? `${label} must be at least ${min} characters` : `${label} is required`)
    .max(max, `${label} must be at most ${max} characters`);

const requiredEnum = <T extends readonly [string, ...string[]]>(values: T, label: string) =>
  z.enum(values as unknown as [T[number], ...T[number][]], {
    error: (issue) =>
      issue.input === undefined ? `${label} is required` : `Choose a valid ${label.toLowerCase()}`,
  });

const emailField = z
  .string({ error: (issue) => (issue.input === undefined ? "Email is required" : "Email must be text") })
  .trim()
  .toLowerCase()
  .max(200, "Email must be at most 200 characters")
  .email("Invalid email");

/** Hidden form field real visitors never fill. Accepted here; the controller acts on it. */
const honeypotField = z.preprocess(
  blankToUndefined,
  z.string().max(200).optional(),
);

export const institutionInquirySchema = z.object({
  plan: requiredEnum(INSTITUTION_PLANS, "Plan"),
  name: requiredText(100, "Name", 2),
  designation: requiredText(100, "Designation"),
  institute: requiredText(200, "Institute"),
  department: optionalText(100, "Department"),
  phone: z
    .string({ error: (issue) => (issue.input === undefined ? "Phone is required" : "Phone must be text") })
    .trim()
    .regex(/^[\d\s+-]{7,20}$/, "Enter a valid phone number"),
  email: emailField,
  address: optionalText(300, "Address"),
  state: optionalText(100, "State"),
  city: optionalText(100, "City"),
  preferredDate: z.preprocess(
    blankToUndefined,
    z
      .string()
      .trim()
      .refine(isRealDate, "Preferred date must be a valid date (YYYY-MM-DD)")
      .refine((d) => d >= todayInKolkata(), "Preferred date cannot be in the past")
      .optional(),
  ),
  preferredTime: z.preprocess(
    blankToUndefined,
    z.enum(PREFERRED_TIMES, { error: () => "Choose a valid preferred time" }).optional(),
  ),
  message: optionalText(2000, "Message"),
  sourcePage: optionalText(500, "Source page"),
  faxNumber: honeypotField,
});

export type InstitutionInquiryInput = z.infer<typeof institutionInquirySchema>;

/**
 * A full URL or a bare domain ("example.org", "www.example.org/about"), returned
 * as an absolute URL. A bare domain gets https://. Returns null when it is not
 * a usable web address.
 */
export function normaliseWebsite(input: string): string | null {
  const raw = input.trim();
  if (!raw || /\s/.test(raw)) return null;
  const hasScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(raw);
  let url: URL;
  try {
    url = new URL(hasScheme ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  const host = url.hostname;
  // A real public host name: dot-separated labels and a letter-only TLD.
  if (!/^(?=.{1,253}$)([a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/i.test(host)) {
    return null;
  }
  let href = url.href;
  if (url.pathname === "/" && !url.search && !url.hash) href = href.slice(0, -1);
  return href;
}

export const partnerInquirySchema = z
  .object({
    organisationName: requiredText(200, "Organisation name"),
    organisationType: requiredEnum(ORGANISATION_TYPES, "Organisation type"),
    email: emailField,
    countryCode: z
      .string({ error: (issue) => (issue.input === undefined ? "Country code is required" : "Country code must be text") })
      .trim()
      .regex(/^\+\d{1,4}$/, "Enter a valid country code, e.g. +91"),
    // The general shape is checked here so it is reported alongside other
    // field errors; the +91 rule needs countryCode and runs in superRefine.
    phone: z
      .string({ error: (issue) => (issue.input === undefined ? "Phone is required" : "Phone must be text") })
      .trim()
      .min(1, "Phone is required")
      .refine(
        (v) => /^\d{6,14}$/.test(v.replace(/[\s-]/g, "")),
        "Enter a valid phone number (6-14 digits)",
      ),
    website: z.preprocess(
      blankToUndefined,
      z
        .string({ error: (issue) => (issue.input === undefined ? undefined : "Website must be text") })
        .trim()
        .max(300, "Website must be at most 300 characters")
        .transform((v, ctx) => {
          const normalised = normaliseWebsite(v);
          if (!normalised || normalised.length > 300) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Enter a valid website" });
            return z.NEVER;
          }
          return normalised;
        })
        .optional(),
    ),
    collaborationInterest: requiredEnum(COLLABORATION_INTERESTS, "Collaboration interest"),
    activities: requiredText(2000, "Activities"),
    location: z.preprocess(
      blankToUndefined,
      z.enum(PARTNER_LOCATIONS, { error: () => "Choose a valid location" }).optional(),
    ),
    details: requiredText(2000, "Details"),
    sourcePage: optionalText(500, "Source page"),
    faxNumber: honeypotField,
  })
  .superRefine((data, ctx) => {
    const digits = data.phone.replace(/[\s-]/g, "");
    const valid =
      data.countryCode === "+91"
        ? /^[6-9]\d{9}$/.test(digits)
        : /^\d{6,14}$/.test(digits);
    if (!valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["phone"],
        message:
          data.countryCode === "+91"
            ? "Enter a valid 10-digit Indian mobile number"
            : "Enter a valid phone number (6-14 digits)",
      });
    }
  })
  .transform((data) => ({ ...data, phone: data.phone.replace(/[\s-]/g, "") }));

export type PartnerInquiryInput = z.infer<typeof partnerInquirySchema>;
