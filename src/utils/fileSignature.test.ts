import { describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import { matchesDeclaredType, verifyUploadSignatures } from "./fileSignature";

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const gif = Buffer.from("GIF89a....");
const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0, 0, 0, 0]), Buffer.from("WEBPVP8 ")]);
const pdf = Buffer.from("%PDF-1.7\n");
const html = Buffer.from("<html><script>alert(1)</script></html>");

describe("matchesDeclaredType", () => {
  it.each([
    [png, "image/png"],
    [jpeg, "image/jpeg"],
    [gif, "image/gif"],
    [webp, "image/webp"],
    [pdf, "application/pdf"],
  ])("accepts a real file of the declared type (%#)", (buf, type) => {
    expect(matchesDeclaredType(buf, type)).toBe(true);
  });

  it("rejects HTML declared as an image", () => {
    expect(matchesDeclaredType(html, "image/png")).toBe(false);
  });

  it("rejects a PNG declared as a JPEG", () => {
    expect(matchesDeclaredType(png, "image/jpeg")).toBe(false);
  });

  it("rejects unknown types and missing buffers", () => {
    expect(matchesDeclaredType(png, "text/html")).toBe(false);
    expect(matchesDeclaredType(undefined, "image/png")).toBe(false);
  });
});

describe("verifyUploadSignatures", () => {
  const file = (buffer: Buffer, mimetype: string) => ({ buffer, mimetype }) as Express.Multer.File;
  const run = (req: Partial<Request>) => {
    const next = vi.fn();
    verifyUploadSignatures(req as Request, {} as Response, next);
    return next;
  };

  it("passes requests with no files", () => {
    expect(run({}).mock.calls[0]).toEqual([]);
  });

  it("passes valid single and field uploads", () => {
    expect(run({ file: file(png, "image/png") }).mock.calls[0]).toEqual([]);
    expect(run({ files: { logo: [file(jpeg, "image/jpeg")], digitalSign: [file(pdf, "application/pdf")] } }).mock.calls[0]).toEqual([]);
  });

  it("rejects a disguised file with the upload error the handler maps to 400", () => {
    const next = run({ files: { logo: [file(png, "image/png")], digitalSign: [file(html, "application/pdf")] } });
    const err = next.mock.calls[0][0] as Error;
    expect(err.name).toBe("UnsupportedImageType");
  });
});
