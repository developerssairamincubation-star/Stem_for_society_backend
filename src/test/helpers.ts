import { sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "../db/connection";
import {
  adminTable,
  instructorTable,
  trainingTable,
  userOtp,
  userTable,
} from "../db/schema";
import { signJWT } from "../utils/jwt";

/**
 * Shared helpers for route tests. Import the app AFTER setupEnv has run (it
 * always has: setupFiles execute before each test file).
 */

/** Empties every application table between tests. Local test DB only. */
export async function resetDb() {
  const { rows } = await db.execute<{ tablename: string }>(
    sql`select tablename from pg_tables where schemaname = 'public'`,
  );
  if (rows.length === 0) return;
  const list = rows.map((r) => `"public"."${r.tablename}"`).join(", ");
  await db.execute(sql.raw(`TRUNCATE ${list} RESTART IDENTITY CASCADE`));
}

/** A 10-digit Indian mobile that is unique enough within one test run. */
export function uniqueMobile(): string {
  return "9" + String(Math.floor(Math.random() * 1e9)).padStart(9, "0");
}

export async function createAdmin(firstName = "Asha", lastName = "Admin") {
  const [admin] = await db
    .insert(adminTable)
    .values({
      firstName,
      lastName,
      email: `admin-${nanoid(8)}@test.local`.toLowerCase(),
      mobile: uniqueMobile(),
      hash: "x",
      salt: "x",
    })
    .returning();
  return admin;
}

export async function createPartner(
  overrides: Partial<typeof instructorTable.$inferInsert> = {},
) {
  const [partner] = await db
    .insert(instructorTable)
    .values({
      firstName: "Pat",
      email: `partner-${nanoid(8)}@test.local`.toLowerCase(),
      mobile: uniqueMobile(),
      hash: "x",
      salt: "x",
      ...overrides,
    })
    .returning();
  return partner;
}

export async function createStudent() {
  const [student] = await db
    .insert(userTable)
    .values({
      firstName: "Stu",
      email: `student-${nanoid(8)}@test.local`.toLowerCase(),
      mobile: uniqueMobile(),
      hash: "x",
      salt: "x",
    })
    .returning();
  return student;
}

export async function createTraining(
  createdBy: string,
  overrides: Partial<typeof trainingTable.$inferInsert> = {},
) {
  const start = new Date(Date.now() + 7 * 86400000);
  const end = new Date(Date.now() + 30 * 86400000);
  const [training] = await db
    .insert(trainingTable)
    .values({
      title: `Course ${nanoid(8)}`,
      description: "A course",
      cost: "1500.00",
      courseType: "Skill Development",
      category: "Industry Skills",
      type: "ONLINE",
      link: "https://meet.example.org/abc",
      startDate: start,
      endDate: end,
      createdBy,
      ...overrides,
    })
    .returning();
  return training;
}

/** Stores an OTP the way /email/sendOTP does. `expiresInSeconds` may be negative. */
export async function storeOtp(email: string, otp: number, expiresInSeconds = 600) {
  const now = Math.floor(Date.now() / 1000);
  await db
    .insert(userOtp)
    .values({ email: email.toLowerCase(), otp, createdAt: now, expiresAt: now + expiresInSeconds })
    .onConflictDoUpdate({
      target: userOtp.email,
      set: { otp, createdAt: now, expiresAt: now + expiresInSeconds },
    });
}

type Person = { id: string; firstName: string; lastName?: string | null; email: string; mobile: string };

function tokenFor(person: Person, role: "STUDENT" | "PARTNER" | "ADMIN", secret: string) {
  return signJWT(
    {
      id: person.id,
      firstName: person.firstName,
      lastName: person.lastName ?? null,
      email: person.email,
      mobile: person.mobile,
      role,
    },
    secret,
  );
}

export const adminToken = (a: Person) => tokenFor(a, "ADMIN", process.env.AUTH_SECRET_AD!);
export const partnerToken = (p: Person) => tokenFor(p, "PARTNER", process.env.AUTH_SECRET_PT!);
export const studentToken = (s: Person) => tokenFor(s, "STUDENT", process.env.AUTH_SECRET_STU!);

/** A distinct client IP per call site, so rate limits in one test do not leak into another. */
let ipCounter = 1;
export function freshIp(): string {
  ipCounter += 1;
  return `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;
}
