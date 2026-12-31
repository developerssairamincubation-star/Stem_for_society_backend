import { afterEach, describe, expect, it } from "vitest";
import { allowedOrigins } from "./security";

const ORIGINAL = process.env.ALLOWED_ORIGINS;

afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.ALLOWED_ORIGINS;
  else process.env.ALLOWED_ORIGINS = ORIGINAL;
});

describe("allowedOrigins", () => {
  it("keeps the site's own domains when the setting lists only one", () => {
    process.env.ALLOWED_ORIGINS = "https://stemforsociety.org";
    const list = allowedOrigins();
    expect(list).toContain("https://www.stemforsociety.org");
    expect(list).toContain("https://stemforsociety-five.vercel.app");
  });

  it("allows the Ascendera domain even when the setting lists only the old one", () => {
    process.env.ALLOWED_ORIGINS = "https://www.stemforsociety.org";
    const list = allowedOrigins();
    expect(list).toContain("https://www.ascendera.in");
    expect(list).toContain("https://ascendera.in");
  });

  it("adds extra origins from the setting", () => {
    process.env.ALLOWED_ORIGINS = "https://staging.stemforsociety.org";
    expect(allowedOrigins()).toContain("https://staging.stemforsociety.org");
  });

  it("trims trailing slashes, paths and quotes from the setting", () => {
    process.env.ALLOWED_ORIGINS =
      ' "https://preview.example.org/" , https://other.example.org/institutions';
    const list = allowedOrigins();
    expect(list).toContain("https://preview.example.org");
    expect(list).toContain("https://other.example.org");
  });

  it("does not let in an origin nobody listed", () => {
    process.env.ALLOWED_ORIGINS = "https://stemforsociety.org";
    expect(allowedOrigins()).not.toContain("https://evil.example.com");
  });

  it("lists each origin once", () => {
    process.env.ALLOWED_ORIGINS = "https://www.stemforsociety.org";
    const list = allowedOrigins();
    expect(list.length).toBe(new Set(list).size);
  });
});
