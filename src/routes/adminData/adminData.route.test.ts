import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "../../app";
import { db } from "../../db/connection";
import {
  blogAuthorTable,
  blogTable,
  campusAmbassadorTable,
  inquiryActivityTable,
  inquiryTable,
  instructorTable,
  trainingEnrolmentTable,
  trainingTable,
  transactionTable,
  userTable,
} from "../../db/schema";
import {
  adminToken,
  createAdmin,
  createPartner,
  createStudent,
  createTraining,
  partnerToken,
  resetDb,
} from "../../test/helpers";
import { csvCell, toCsv } from "./csv";

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

describe("csv", () => {
  it("quotes cells, doubles quotes and starts with a byte order mark", () => {
    const out = toCsv(
      [{ a: 'He said "hi", ok' }],
      [{ header: "A", value: (r) => r.a }],
    );
    expect(out.startsWith("\uFEFF")).toBe(true);
    expect(out).toContain('"He said ""hi"", ok"');
  });

  it("stops form values from running as spreadsheet formulas", () => {
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell("+91 98")).toBe('"\'+91 98"');
    expect(csvCell(-5)).toBe('"-5"');
  });
});

describe("admin data tools", () => {
  let auth: string;

  beforeEach(async () => {
    await resetDb();
    const admin = await createAdmin();
    auth = `Bearer ${await adminToken(admin)}`;
  });

  async function enrol(studentId: string, trainingId: string, paid = true) {
    const [enrolment] = await db
      .insert(trainingEnrolmentTable)
      .values({
        userId: studentId,
        trainingId,
        paidOn: paid ? new Date() : null,
      })
      .returning();
    return enrolment;
  }

  describe("access", () => {
    it("refuses exports, lists and deletes without an admin sign-in", async () => {
      const partner = await createPartner();
      const partnerAuth = `Bearer ${await partnerToken(partner)}`;
      expect((await request(app).get("/admin/export/students")).status).toBe(
        401,
      );
      // A partner's sign-in is refused (403) like on the other admin routes.
      expect(
        (
          await request(app)
            .get("/admin/export/students")
            .set("Authorization", partnerAuth)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app)
            .get("/admin/transactions")
            .set("Authorization", partnerAuth)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app)
            .delete(`/admin/students/${UNKNOWN_ID}`)
            .set("Authorization", partnerAuth)
        ).status,
      ).toBe(403);
    });
  });

  describe("exports", () => {
    it("downloads students as CSV with their course counts", async () => {
      const partner = await createPartner();
      const training = await createTraining(partner.id);
      const student = await createStudent();
      await db
        .update(userTable)
        .set({ firstName: "=cmd" })
        .where(eq(userTable.id, student.id));
      await enrol(student.id, training.id);

      const res = await request(app)
        .get("/admin/export/students")
        .set("Authorization", auth);
      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toContain("text/csv");
      expect(res.headers["content-disposition"]).toMatch(
        /attachment; filename="students-\d{4}-\d{2}-\d{2}\.csv"/,
      );
      expect(res.headers["cache-control"]).toBe("no-store");
      const [header, row] = res.text.replace("\uFEFF", "").trim().split("\r\n");
      expect(header).toContain('"Email"');
      expect(header).not.toMatch(/hash|salt/i);
      expect(row).toContain(student.email);
      expect(row).toContain('"\'=cmd"');
      expect(row).toContain('"1","1","0"');
    });

    it("exports every list the admin pages show", async () => {
      for (const name of [
        "students",
        "transactions",
        "trainings",
        "partners",
        "inquiries",
        "campus-ambassadors",
        "institution-registrations",
        "institution-plans",
      ]) {
        const res = await request(app)
          .get(`/admin/export/${name}`)
          .set("Authorization", auth);
        expect(res.status, name).toBe(200);
        expect(res.text.startsWith("\uFEFF"), name).toBe(true);
      }
    });

    it("answers 404 for an unknown export", async () => {
      const res = await request(app)
        .get("/admin/export/__proto__")
        .set("Authorization", auth);
      expect(res.status).toBe(404);
    });
  });

  describe("transactions list", () => {
    it("lists real payments with the student and course", async () => {
      const partner = await createPartner();
      const training = await createTraining(partner.id, {
        title: "Excel Essentials",
      });
      const student = await createStudent();
      const enrolment = await enrol(student.id, training.id);
      await db
        .insert(transactionTable)
        .values({
          orderId: "order_1",
          amount: "10.00",
          status: "success",
          enrolmentId: enrolment.id,
        });

      const res = await request(app)
        .get("/admin/transactions")
        .set("Authorization", auth);
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0]).toMatchObject({
        amount: "10.00",
        status: "success",
        training: { title: "Excel Essentials" },
        student: { email: student.email },
      });
    });
  });

  describe("deletes", () => {
    it("deletes a course nobody joined", async () => {
      const partner = await createPartner();
      const training = await createTraining(partner.id);
      const res = await request(app)
        .delete(`/admin/trainings/${training.id}`)
        .set("Authorization", auth);
      expect(res.status).toBe(200);
      expect(
        await db.query.trainingTable.findFirst({
          where: eq(trainingTable.id, training.id),
        }),
      ).toBeUndefined();
    });

    it("refuses to delete a course with students", async () => {
      const partner = await createPartner();
      const training = await createTraining(partner.id);
      const student = await createStudent();
      await enrol(student.id, training.id);
      const res = await request(app)
        .delete(`/admin/trainings/${training.id}`)
        .set("Authorization", auth);
      expect(res.status).toBe(409);
      expect(res.body.error).toMatch(/1 student enrolled/);
      expect(
        await db.query.trainingTable.findFirst({
          where: eq(trainingTable.id, training.id),
        }),
      ).toBeDefined();
    });

    it("deletes a student with no courses and refuses one with courses", async () => {
      const partner = await createPartner();
      const training = await createTraining(partner.id);
      const free = await createStudent();
      const enrolled = await createStudent();
      await enrol(enrolled.id, training.id);

      expect(
        (
          await request(app)
            .delete(`/admin/students/${free.id}`)
            .set("Authorization", auth)
        ).status,
      ).toBe(200);
      const blocked = await request(app)
        .delete(`/admin/students/${enrolled.id}`)
        .set("Authorization", auth);
      expect(blocked.status).toBe(409);
      expect(
        await db.query.userTable.findFirst({
          where: eq(userTable.id, free.id),
        }),
      ).toBeUndefined();
      expect(
        await db.query.userTable.findFirst({
          where: eq(userTable.id, enrolled.id),
        }),
      ).toBeDefined();
    });

    it("refuses to delete a partner who still has courses, then deletes once they are gone", async () => {
      const partner = await createPartner();
      const training = await createTraining(partner.id);
      await db
        .insert(inquiryTable)
        .values({
          kind: "partner",
          email: "p@example.org",
          phone: "9876543210",
          convertedPartnerId: partner.id,
        });

      const blocked = await request(app)
        .delete(`/admin/partners/${partner.id}`)
        .set("Authorization", auth);
      expect(blocked.status).toBe(409);
      expect(blocked.body.error).toMatch(/1 course/);

      expect(
        (
          await request(app)
            .delete(`/admin/trainings/${training.id}`)
            .set("Authorization", auth)
        ).status,
      ).toBe(200);
      expect(
        (
          await request(app)
            .delete(`/admin/partners/${partner.id}`)
            .set("Authorization", auth)
        ).status,
      ).toBe(200);
      expect(
        await db.query.instructorTable.findFirst({
          where: eq(instructorTable.id, partner.id),
        }),
      ).toBeUndefined();
      const inquiry = await db.query.inquiryTable.findFirst();
      expect(inquiry?.convertedPartnerId).toBeNull();
    });

    it("deletes an inquiry together with its notes", async () => {
      const [inquiry] = await db
        .insert(inquiryTable)
        .values({
          kind: "institution",
          email: "a@example.org",
          phone: "9876543210",
        })
        .returning();
      await db
        .insert(inquiryActivityTable)
        .values({ inquiryId: inquiry.id, action: "note", note: "Called" });
      const res = await request(app)
        .delete(`/admin/inquiries/${inquiry.id}`)
        .set("Authorization", auth);
      expect(res.status).toBe(200);
      expect(await db.query.inquiryActivityTable.findMany()).toHaveLength(0);
    });

    it("deletes a campus ambassador application", async () => {
      const [row] = await db
        .insert(campusAmbassadorTable)
        .values({
          firstName: "Ravi",
          email: "r@example.org",
          mobile: "9876543210",
          eduType: "UG",
          department: "CSE",
          collegeName: "X",
          collegeCity: "Chennai",
        })
        .returning();
      expect(
        (
          await request(app)
            .delete(`/admin/applications/ca/${row.id}`)
            .set("Authorization", auth)
        ).status,
      ).toBe(200);
      expect(await db.query.campusAmbassadorTable.findMany()).toHaveLength(0);
    });

    it("deletes a blog post and its author when they wrote nothing else", async () => {
      const [author] = await db
        .insert(blogAuthorTable)
        .values({
          name: "Asha",
          email: "asha@example.org",
          mobile: "9876543210",
        })
        .returning();
      const [blog] = await db
        .insert(blogTable)
        .values({
          title: "Hello",
          slug: "hello",
          content: "Hi",
          author: author.id,
        })
        .returning();
      expect(
        (
          await request(app)
            .delete(`/admin/blogs/${blog.id}`)
            .set("Authorization", auth)
        ).status,
      ).toBe(200);
      expect(await db.query.blogTable.findMany()).toHaveLength(0);
      expect(await db.query.blogAuthorTable.findMany()).toHaveLength(0);
    });

    it("answers 404 for something already gone and 400 for a bad ID", async () => {
      expect(
        (
          await request(app)
            .delete(`/admin/trainings/${UNKNOWN_ID}`)
            .set("Authorization", auth)
        ).status,
      ).toBe(404);
      expect(
        (
          await request(app)
            .delete("/admin/trainings/not-an-id")
            .set("Authorization", auth)
        ).status,
      ).toBe(400);
    });
  });
});
