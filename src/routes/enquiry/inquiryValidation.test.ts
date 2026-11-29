import { describe, expect, it } from "vitest";
import {
  institutionInquirySchema,
  isRealDate,
  normaliseWebsite,
  partnerInquirySchema,
  todayInKolkata,
} from "./validation";

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  return new Date(d.getTime() + days * 86400000).toISOString().slice(0, 10);
}

const today = todayInKolkata();

const institution = () => ({
  plan: "foundation",
  name: "Asha Rao",
  designation: "Principal",
  institute: "Green Valley School",
  department: "Science",
  phone: "+91 98765-43210",
  email: "  Asha.Rao@Example.ORG ",
  address: "12 MG Road",
  state: "Karnataka",
  city: "Bengaluru",
  preferredDate: addDays(today, 3),
  preferredTime: "10:30 AM",
  message: "We would like a session for grade 11.",
  sourcePage: "https://stemforsociety.org/institution",
});

const partner = () => ({
  organisationName: "Acme Labs",
  organisationType: "Startup",
  email: "Hello@Acme.example",
  countryCode: "+91",
  phone: "98765 43210",
  website: "acme.example",
  collaborationInterest: "Hosting a webinar or workshop",
  activities: "We run robotics workshops.",
  location: "Kerala",
  details: "Looking to host a workshop in January.",
  sourcePage: "/partner-with-us",
});

const paths = (r: { success: boolean; error?: { issues: { path: (string | number)[] }[] } }) =>
  r.success ? [] : r.error!.issues.map((i) => i.path.join("."));

describe("institutionInquirySchema", () => {
  it("accepts a complete inquiry and normalises email", () => {
    const r = institutionInquirySchema.safeParse(institution());
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.email).toBe("asha.rao@example.org");
      expect(r.data.phone).toBe("+91 98765-43210");
    }
  });

  it("treats empty optional fields as absent", () => {
    const r = institutionInquirySchema.safeParse({
      ...institution(),
      department: "",
      address: "",
      state: "  ",
      city: "",
      preferredDate: "",
      preferredTime: "",
      message: "",
      sourcePage: "",
      faxNumber: "",
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.department).toBeUndefined();
      expect(r.data.preferredDate).toBeUndefined();
      expect(r.data.preferredTime).toBeUndefined();
      expect(r.data.faxNumber).toBeUndefined();
    }
  });

  for (const field of ["plan", "name", "designation", "institute", "phone", "email"] as const) {
    it(`requires ${field}`, () => {
      const body: Record<string, unknown> = institution();
      delete body[field];
      expect(paths(institutionInquirySchema.safeParse(body))).toContain(field);
    });
  }

  it("rejects a name shorter than 2 characters after trimming", () => {
    expect(paths(institutionInquirySchema.safeParse({ ...institution(), name: " A " }))).toContain("name");
  });

  it.each([
    ["name", 101],
    ["designation", 101],
    ["institute", 201],
    ["department", 101],
    ["address", 301],
    ["state", 101],
    ["city", 101],
    ["message", 2001],
    ["sourcePage", 501],
  ])("rejects %s longer than allowed", (field, len) => {
    const r = institutionInquirySchema.safeParse({ ...institution(), [field]: "x".repeat(len) });
    expect(paths(r)).toContain(field);
  });

  it("rejects an email over 200 characters", () => {
    const email = `${"a".repeat(195)}@ex.org`;
    expect(paths(institutionInquirySchema.safeParse({ ...institution(), email }))).toContain("email");
  });

  it.each(["12345", "98765abc10", "+91 98765 43210 1234567"])("rejects phone %s", (phone) => {
    expect(paths(institutionInquirySchema.safeParse({ ...institution(), phone }))).toContain("phone");
  });

  it("rejects an unknown plan", () => {
    expect(paths(institutionInquirySchema.safeParse({ ...institution(), plan: "Premium" }))).toContain("plan");
  });

  it("accepts every plan", () => {
    for (const plan of ["foundation", "career-launch", "leadership-thinking", "innovator-entrepreneur", "custom"]) {
      expect(institutionInquirySchema.safeParse({ ...institution(), plan }).success).toBe(true);
    }
  });

  it("rejects an unknown preferred time", () => {
    expect(
      paths(institutionInquirySchema.safeParse({ ...institution(), preferredTime: "9:00 AM" })),
    ).toContain("preferredTime");
  });

  it("rejects a past preferred date but accepts today", () => {
    expect(
      paths(institutionInquirySchema.safeParse({ ...institution(), preferredDate: addDays(today, -1) })),
    ).toContain("preferredDate");
    expect(institutionInquirySchema.safeParse({ ...institution(), preferredDate: today }).success).toBe(true);
  });

  it("rejects an impossible or malformed preferred date", () => {
    for (const preferredDate of ["2099-02-30", "2099-13-01", "01-01-2099", "tomorrow"]) {
      expect(
        paths(institutionInquirySchema.safeParse({ ...institution(), preferredDate })),
      ).toContain("preferredDate");
    }
  });

  it("accepts the honeypot field (the controller acts on it)", () => {
    const r = institutionInquirySchema.safeParse({ ...institution(), faxNumber: "555-1234" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.faxNumber).toBe("555-1234");
  });
});

describe("partnerInquirySchema", () => {
  it("accepts a complete inquiry, keeps phone digits and normalises the website", () => {
    const r = partnerInquirySchema.safeParse(partner());
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.phone).toBe("9876543210");
      expect(r.data.website).toBe("https://acme.example");
      expect(r.data.email).toBe("hello@acme.example");
      expect(r.data.location).toBe("Kerala");
    }
  });

  for (const field of [
    "organisationName",
    "organisationType",
    "email",
    "countryCode",
    "phone",
    "collaborationInterest",
    "activities",
    "details",
  ] as const) {
    it(`requires ${field}`, () => {
      const body: Record<string, unknown> = partner();
      delete body[field];
      expect(paths(partnerInquirySchema.safeParse(body))).toContain(field);
    });
  }

  it("treats empty optional fields as absent", () => {
    const r = partnerInquirySchema.safeParse({ ...partner(), website: "", location: "", sourcePage: "" });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.website).toBeUndefined();
      expect(r.data.location).toBeUndefined();
    }
  });

  it.each([
    ["organisationName", 201],
    ["activities", 2001],
    ["details", 2001],
    ["sourcePage", 501],
    ["website", 301],
  ])("rejects %s longer than allowed", (field, len) => {
    const value = field === "website" ? `${"a".repeat(len)}.org` : "x".repeat(len);
    expect(paths(partnerInquirySchema.safeParse({ ...partner(), [field]: value }))).toContain(field);
  });

  it.each(["5876543210", "987654321", "98765432101", "98765abcde"])("rejects +91 phone %s", (phone) => {
    expect(paths(partnerInquirySchema.safeParse({ ...partner(), phone }))).toContain("phone");
  });

  it("validates other country codes as 6-14 digits", () => {
    const base = { ...partner(), countryCode: "+44" };
    expect(partnerInquirySchema.safeParse({ ...base, phone: "20 7946-0958" }).success).toBe(true);
    expect(paths(partnerInquirySchema.safeParse({ ...base, phone: "12345" }))).toContain("phone");
    expect(paths(partnerInquirySchema.safeParse({ ...base, phone: "1".repeat(15) }))).toContain("phone");
    expect(paths(partnerInquirySchema.safeParse({ ...base, phone: "+44 2079460958" }))).toContain("phone");
  });

  it.each(["91", "+", "+12345", "+9a"])("rejects country code %s", (countryCode) => {
    expect(paths(partnerInquirySchema.safeParse({ ...partner(), countryCode }))).toContain("countryCode");
  });

  it("rejects an unknown organisation type", () => {
    expect(
      paths(partnerInquirySchema.safeParse({ ...partner(), organisationType: "University" })),
    ).toContain("organisationType");
  });

  it("rejects an unknown collaboration interest", () => {
    expect(
      paths(partnerInquirySchema.safeParse({ ...partner(), collaborationInterest: "Sponsorship" })),
    ).toContain("collaborationInterest");
  });

  it("rejects an unknown location and accepts Outside India", () => {
    expect(paths(partnerInquirySchema.safeParse({ ...partner(), location: "Bombay" }))).toContain("location");
    expect(partnerInquirySchema.safeParse({ ...partner(), location: "Outside India" }).success).toBe(true);
  });

  it("rejects an invalid website", () => {
    for (const website of ["not a site", "ftp://acme.example", "localhost", "https://", "javascript:alert(1)"]) {
      expect(paths(partnerInquirySchema.safeParse({ ...partner(), website }))).toContain("website");
    }
  });

  it("accepts the honeypot field", () => {
    expect(partnerInquirySchema.safeParse({ ...partner(), faxNumber: "x" }).success).toBe(true);
  });
});

describe("normaliseWebsite", () => {
  it.each([
    ["acme.example", "https://acme.example"],
    ["www.Acme.Example/about", "https://www.acme.example/about"],
    ["https://acme.example/", "https://acme.example"],
    ["http://acme.example/path?x=1", "http://acme.example/path?x=1"],
    ["  acme.co.in  ", "https://acme.co.in"],
  ])("%s -> %s", (input, expected) => {
    expect(normaliseWebsite(input)).toBe(expected);
  });

  it.each(["", "acme", "ftp://acme.example", "https://user:pw@acme.example", "acme .example"])(
    "rejects %s",
    (input) => {
      expect(normaliseWebsite(input)).toBeNull();
    },
  );
});

describe("date helpers", () => {
  it("todayInKolkata uses India's date, not UTC", () => {
    // 20:00 UTC on 1 Jan is 01:30 on 2 Jan in India.
    expect(todayInKolkata(new Date("2026-01-01T20:00:00Z"))).toBe("2026-01-02");
    expect(todayInKolkata(new Date("2026-01-01T10:00:00Z"))).toBe("2026-01-01");
  });

  it("isRealDate", () => {
    expect(isRealDate("2028-02-29")).toBe(true);
    expect(isRealDate("2027-02-29")).toBe(false);
    expect(isRealDate("2027-1-01")).toBe(false);
  });
});
