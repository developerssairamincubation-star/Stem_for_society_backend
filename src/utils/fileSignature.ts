import { NextFunction, Request, Response } from "express";

/**
 * Checks that an uploaded file really is the type the browser declared.
 *
 * Multer's fileFilter only sees the declared MIME type, which the client chooses. This looks at the file's first
 * bytes (its signature) once multer has buffered it, so a renamed script or HTML page cannot pass as a picture.
 */

const startsWith = (buf: Buffer, bytes: number[], offset = 0) =>
  buf.length >= offset + bytes.length && bytes.every((b, i) => buf[offset + i] === b);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

const SIGNATURES: Record<string, (buf: Buffer) => boolean> = {
  "image/jpeg": (b) => startsWith(b, [0xff, 0xd8, 0xff]),
  "image/png": (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  "image/gif": (b) => startsWith(b, ascii("GIF87a")) || startsWith(b, ascii("GIF89a")),
  "image/webp": (b) => startsWith(b, ascii("RIFF")) && startsWith(b, ascii("WEBP"), 8),
  "application/pdf": (b) => startsWith(b, ascii("%PDF-")),
};

/** True when the buffer's signature matches the declared type. Unknown types never match. */
export function matchesDeclaredType(buffer: Buffer | undefined, mimetype: string): boolean {
  const check = SIGNATURES[mimetype];
  return Boolean(buffer && check && check(buffer));
}

function uploadedFiles(req: Request): Express.Multer.File[] {
  const files: Express.Multer.File[] = [];
  if (req.file) files.push(req.file);
  if (Array.isArray(req.files)) files.push(...req.files);
  else if (req.files) for (const list of Object.values(req.files)) files.push(...list);
  return files;
}

/**
 * Express middleware for after a multer upload. Rejects the request with the same error the type filter uses, so
 * the global error handler answers 400 with a readable message.
 */
export function verifyUploadSignatures(req: Request, _res: Response, next: NextFunction) {
  const bad = uploadedFiles(req).find((f) => !matchesDeclaredType(f.buffer, f.mimetype));
  if (bad) {
    const rejection = new Error("That file does not match its type. Upload a real JPEG, PNG, WebP, GIF or PDF file.");
    rejection.name = "UnsupportedImageType";
    next(rejection);
    return;
  }
  next();
}
