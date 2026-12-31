import { Request, RequestHandler, Response } from "express";
import { count, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/connection";
import {
  addressTable,
  blogAuthorTable,
  blogTable,
  campusAmbassadorTable,
  IndividualInstitutionTransactionTable,
  IndividualInstitutiontable,
  accountTable,
  inquiryActivityTable,
  inquiryTable,
  instructorTable,
  institutionPlanTable,
  institutionTransactionTable,
  payoutTable,
  trainingEnrolmentTable,
  trainingLessonTable,
  trainingRatingTable,
  trainingTable,
  transactionTable,
  userOtp,
  userTable,
  userTraningProgressTable,
} from "../../db/schema";
import { INVALID_SESSION_MSG } from "../../utils/constants";
import { debugLog } from "../../utils/logger";
import { reportServerError } from "../../utils/reportError";
import { CsvColumn, exportFileName, toCsv } from "./csv";

/**
 * Admin data tools: the real transactions list, CSV exports of every admin list
 * and permanent deletes.
 *
 * Deletes are permanent (the admin chose that over hide-and-restore), so each
 * one refuses when the row still matters elsewhere: a course somebody enrolled
 * in or was paid out for, a student with enrolments (payments and certificates
 * hang off those), a partner who still has courses, an application with a
 * payment. Payment records themselves are never deletable; Indian tax and
 * accounting rules require keeping them, and the Privacy Policy says so.
 */

const idSchema = z.string().uuid();

function adminId(req: Request, res: Response): string | null {
  const auth = req.auth?.["ADMIN"];
  if (!auth) {
    res.status(401).json({ error: INVALID_SESSION_MSG });
    return null;
  }
  return auth.id;
}

function parseId(req: Request, res: Response): string | null {
  const parsed = idSchema.safeParse(req.params.id);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid ID" });
    return null;
  }
  return parsed.data;
}

const fullName = (first?: string | null, last?: string | null) =>
  [first, last].filter(Boolean).join(" ");

const reviewStatus = (row: {
  approvedBy?: string | null;
  rejectedAt?: Date | null;
}) => (row.approvedBy ? "Approved" : row.rejectedAt ? "Rejected" : "Pending");

/** One line per delete in the server log, so there is a record of who removed what. */
function logDelete(admin: string, kind: string, id: string, label: string) {
  console.info(`[admin-delete] admin=${admin} ${kind}=${id} "${label}"`);
}

// ---------------------------------------------------------------------------
// Transactions list (the admin page used to show made-up sample rows)
// ---------------------------------------------------------------------------

async function loadTransactions() {
  const rows = await db.query.transactionTable.findMany({
    orderBy: desc(transactionTable.createdAt),
    with: {
      enrolment: {
        with: {
          user: {
            columns: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              mobile: true,
            },
          },
          training: { columns: { id: true, title: true } },
        },
      },
    },
  });
  return rows.map((t) => ({
    id: t.id,
    txnNo: t.txnNo,
    orderId: t.orderId,
    paymentId: t.paymentId,
    amount: t.amount,
    status: t.status,
    createdAt: t.createdAt,
    student: t.enrolment?.user
      ? {
          id: t.enrolment.user.id,
          name: fullName(t.enrolment.user.firstName, t.enrolment.user.lastName),
          email: t.enrolment.user.email,
          mobile: t.enrolment.user.mobile,
        }
      : null,
    training: t.enrolment?.training ?? null,
  }));
}

export const getAdminTransactions: RequestHandler = async (req, res) => {
  try {
    if (!adminId(req, res)) return;
    res.json({ data: await loadTransactions() });
  } catch (error) {
    debugLog("getAdminTransactions error:", error);
    reportServerError(error, "getAdminTransactions");
    res.status(500).json({ error: "Server error in fetching transactions" });
  }
};

// ---------------------------------------------------------------------------
// CSV exports
// ---------------------------------------------------------------------------

type Dataset = {
  load: () => Promise<unknown[]>;
  columns: CsvColumn<any>[];
};

const datasets: Record<string, Dataset> = {
  students: {
    load: async () =>
      db.query.userTable.findMany({
        columns: { hash: false, salt: false },
        orderBy: desc(userTable.createdAt),
        with: {
          enrolments: {
            columns: { id: true, paidOn: true, completedOn: true },
          },
        },
      }),
    columns: [
      { header: "First name", value: (r) => r.firstName },
      { header: "Last name", value: (r) => r.lastName },
      { header: "Email", value: (r) => r.email },
      { header: "Mobile", value: (r) => r.mobile },
      { header: "Joined", value: (r) => r.createdAt },
      { header: "Courses joined", value: (r) => r.enrolments.length },
      {
        header: "Courses paid",
        value: (r) => r.enrolments.filter((e: any) => e.paidOn).length,
      },
      {
        header: "Courses completed",
        value: (r) => r.enrolments.filter((e: any) => e.completedOn).length,
      },
    ],
  },
  transactions: {
    load: loadTransactions,
    columns: [
      { header: "Transaction no.", value: (r) => r.txnNo },
      { header: "Date", value: (r) => r.createdAt },
      { header: "Status", value: (r) => r.status },
      { header: "Amount (INR)", value: (r) => r.amount },
      { header: "Course", value: (r) => r.training?.title },
      { header: "Student", value: (r) => r.student?.name },
      { header: "Student email", value: (r) => r.student?.email },
      { header: "Student mobile", value: (r) => r.student?.mobile },
      { header: "Razorpay order ID", value: (r) => r.orderId },
      { header: "Razorpay payment ID", value: (r) => r.paymentId },
    ],
  },
  trainings: {
    load: async () =>
      db.query.trainingTable.findMany({
        orderBy: desc(trainingTable.createdAt),
        with: {
          instructor: {
            columns: {
              firstName: true,
              lastName: true,
              email: true,
              institutionName: true,
            },
          },
          enrolments: { columns: { id: true, paidOn: true } },
        },
      }),
    columns: [
      { header: "Title", value: (r) => r.title },
      { header: "Status", value: (r) => reviewStatus(r) },
      { header: "Programme", value: (r) => r.category },
      { header: "Course type", value: (r) => r.courseType },
      { header: "Mode", value: (r) => r.type },
      { header: "Fee (INR)", value: (r) => r.cost },
      { header: "Starts", value: (r) => r.startDate },
      { header: "Ends", value: (r) => r.endDate },
      { header: "Location", value: (r) => r.location },
      {
        header: "Partner",
        value: (r) => fullName(r.instructor?.firstName, r.instructor?.lastName),
      },
      {
        header: "Partner organisation",
        value: (r) => r.instructor?.institutionName,
      },
      { header: "Partner email", value: (r) => r.instructor?.email },
      { header: "Students joined", value: (r) => r.enrolments.length },
      {
        header: "Students paid",
        value: (r) => r.enrolments.filter((e: any) => e.paidOn).length,
      },
      { header: "Created", value: (r) => r.createdAt },
    ],
  },
  partners: {
    load: async () =>
      db.query.instructorTable.findMany({
        columns: { hash: false, salt: false },
        orderBy: desc(instructorTable.createdAt),
        with: { trainings: { columns: { id: true } } },
      }),
    columns: [
      { header: "First name", value: (r) => r.firstName },
      { header: "Last name", value: (r) => r.lastName },
      { header: "Organisation", value: (r) => r.institutionName },
      { header: "Email", value: (r) => r.email },
      { header: "Mobile", value: (r) => r.mobile },
      { header: "Status", value: (r) => reviewStatus(r) },
      { header: "GST number", value: (r) => r.gst },
      { header: "Topics", value: (r) => (r.topics ?? []).join("; ") },
      { header: "Courses", value: (r) => r.trainings.length },
      { header: "Joined", value: (r) => r.createdAt },
    ],
  },
  inquiries: {
    load: async () =>
      db.query.inquiryTable.findMany({ orderBy: desc(inquiryTable.createdAt) }),
    columns: [
      { header: "Received", value: (r) => r.createdAt },
      { header: "Type", value: (r) => r.kind },
      { header: "Plan", value: (r) => r.plan },
      { header: "Status", value: (r) => r.status },
      { header: "Name", value: (r) => r.name },
      { header: "Designation", value: (r) => r.designation },
      { header: "Organisation", value: (r) => r.organisationName },
      { header: "Email", value: (r) => r.email },
      {
        header: "Phone",
        value: (r) => [r.countryCode, r.phone].filter(Boolean).join(" "),
      },
      { header: "City", value: (r) => r.city },
      { header: "State", value: (r) => r.state },
      { header: "Interest", value: (r) => r.collaborationInterest },
      { header: "Preferred date", value: (r) => r.preferredDate },
      { header: "Preferred time", value: (r) => r.preferredTime },
      { header: "Message", value: (r) => r.message },
      { header: "Sent from page", value: (r) => r.sourcePage },
      { header: "Follow up on", value: (r) => r.followUpAt },
    ],
  },
  "campus-ambassadors": {
    load: async () =>
      db.query.campusAmbassadorTable.findMany({
        orderBy: desc(campusAmbassadorTable.createdAt),
      }),
    columns: [
      { header: "Applied", value: (r) => r.createdAt },
      { header: "First name", value: (r) => r.firstName },
      { header: "Last name", value: (r) => r.lastName },
      { header: "Email", value: (r) => r.email },
      { header: "Mobile", value: (r) => r.mobile },
      { header: "Course level", value: (r) => r.eduType },
      { header: "Department", value: (r) => r.department },
      { header: "College", value: (r) => r.collegeName },
      { header: "City", value: (r) => r.collegeCity },
      { header: "Date of birth", value: (r) => r.dob },
      { header: "LinkedIn", value: (r) => r.linkedin },
    ],
  },
  "institution-registrations": {
    load: async () =>
      db.query.IndividualInstitutiontable.findMany({
        orderBy: desc(IndividualInstitutiontable.createdAt),
      }),
    columns: [
      { header: "Received", value: (r) => r.createdAt },
      { header: "Type", value: (r) => r.type },
      { header: "Name", value: (r) => r.name },
      { header: "Designation", value: (r) => r.designation },
      { header: "Organisation", value: (r) => r.organizationName },
      { header: "Email", value: (r) => r.email },
      { header: "Mobile", value: (r) => r.mobile },
      { header: "Service", value: (r) => r.serviceInterest },
      { header: "Requirements", value: (r) => r.requirements },
      { header: "Concerns", value: (r) => r.concerns },
      { header: "Preferred date", value: (r) => r.selectedDate },
      { header: "Preferred time", value: (r) => r.selectedTime },
    ],
  },
  "institution-plans": {
    load: async () =>
      db.query.institutionPlanTable.findMany({ with: { address: true } }),
    columns: [
      { header: "School", value: (r) => r.schoolName },
      { header: "Contact name", value: (r) => r.contactName },
      { header: "Contact mobile", value: (r) => r.contactMobile },
      { header: "Contact email", value: (r) => r.contactEmail },
      { header: "Students", value: (r) => r.studentsCount },
      { header: "City", value: (r) => r.address?.city },
      { header: "State", value: (r) => r.address?.state },
      { header: "Preferred date", value: (r) => r.selectedDate },
      { header: "Preferred time", value: (r) => r.selectedTime },
    ],
  },
};

export const EXPORT_DATASETS = Object.keys(datasets);

export const exportAdminData: RequestHandler = async (req, res) => {
  try {
    const admin = adminId(req, res);
    if (!admin) return;
    const name = String(req.params.dataset ?? "");
    const dataset = Object.prototype.hasOwnProperty.call(datasets, name)
      ? datasets[name]
      : undefined;
    if (!dataset) {
      res
        .status(404)
        .json({
          error: `Unknown export. Choose one of: ${EXPORT_DATASETS.join(", ")}`,
        });
      return;
    }
    const rows = await dataset.load();
    console.info(
      `[admin-export] admin=${admin} dataset=${name} rows=${rows.length}`,
    );
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${exportFileName(name)}"`,
    );
    // Personal data: never keep a copy in a shared cache.
    res.setHeader("Cache-Control", "no-store");
    res.send(toCsv(rows, dataset.columns));
  } catch (error) {
    debugLog("exportAdminData error:", error);
    reportServerError(error, "exportAdminData");
    res.status(500).json({ error: "Server error while preparing the export" });
  }
};

// ---------------------------------------------------------------------------
// Permanent deletes
// ---------------------------------------------------------------------------

/** Wraps a delete: auth, ID check, 404, the "still in use" refusal and errors. */
function deleteHandler(
  kind: string,
  run: (
    id: string,
  ) => Promise<
    | { status: "deleted"; label: string }
    | { status: "missing" }
    | { status: "blocked"; reason: string }
  >,
): RequestHandler {
  return async (req, res) => {
    try {
      const admin = adminId(req, res);
      if (!admin) return;
      const id = parseId(req, res);
      if (!id) return;
      const result = await run(id);
      if (result.status === "missing") {
        res
          .status(404)
          .json({ error: "Not found. It may already have been deleted." });
        return;
      }
      if (result.status === "blocked") {
        res.status(409).json({ error: result.reason });
        return;
      }
      logDelete(admin, kind, id, result.label);
      res.json({ message: "Deleted", data: { id } });
    } catch (error) {
      debugLog(`delete ${kind} error:`, error);
      reportServerError(error, `adminDelete:${kind}`);
      res
        .status(500)
        .json({ error: `Server error while deleting the ${kind}` });
    }
  };
}

const n = (rows: { value: number }[]) => Number(rows[0]?.value ?? 0);

export const deleteTraining = deleteHandler("training", async (id) =>
  db.transaction(async (tx) => {
    const training = await tx.query.trainingTable.findFirst({
      where: eq(trainingTable.id, id),
      columns: { title: true },
    });
    if (!training) return { status: "missing" } as const;
    const enrolments = n(
      await tx
        .select({ value: count() })
        .from(trainingEnrolmentTable)
        .where(eq(trainingEnrolmentTable.trainingId, id)),
    );
    if (enrolments > 0) {
      return {
        status: "blocked",
        reason: `This course has ${enrolments} student${enrolments === 1 ? "" : "s"} enrolled, so it can't be deleted. Reject it instead to hide it from the site.`,
      } as const;
    }
    const payouts = n(
      await tx
        .select({ value: count() })
        .from(payoutTable)
        .where(eq(payoutTable.trainingId, id)),
    );
    if (payouts > 0) {
      return {
        status: "blocked",
        reason:
          "This course has partner payouts on record, so it can't be deleted.",
      } as const;
    }
    const lessons = await tx
      .select({ id: trainingLessonTable.id })
      .from(trainingLessonTable)
      .where(eq(trainingLessonTable.trainingId, id));
    if (lessons.length) {
      await tx.delete(userTraningProgressTable).where(
        inArray(
          userTraningProgressTable.lessonId,
          lessons.map((l) => l.id),
        ),
      );
      await tx
        .delete(trainingLessonTable)
        .where(eq(trainingLessonTable.trainingId, id));
    }
    await tx
      .delete(trainingRatingTable)
      .where(eq(trainingRatingTable.trainingId, id));
    await tx.delete(trainingTable).where(eq(trainingTable.id, id));
    return { status: "deleted", label: training.title } as const;
  }),
);

export const deleteStudent = deleteHandler("student", async (id) =>
  db.transaction(async (tx) => {
    const student = await tx.query.userTable.findFirst({
      where: eq(userTable.id, id),
      columns: { email: true, firstName: true, lastName: true },
    });
    if (!student) return { status: "missing" } as const;
    const enrolments = n(
      await tx
        .select({ value: count() })
        .from(trainingEnrolmentTable)
        .where(eq(trainingEnrolmentTable.userId, id)),
    );
    if (enrolments > 0) {
      return {
        status: "blocked",
        reason: `This student has joined ${enrolments} course${enrolments === 1 ? "" : "s"}. Their payment and certificate records must be kept, so the account can't be deleted.`,
      } as const;
    }
    await tx
      .delete(userTraningProgressTable)
      .where(eq(userTraningProgressTable.userId, id));
    await tx
      .delete(trainingRatingTable)
      .where(eq(trainingRatingTable.userId, id));
    await tx
      .delete(userOtp)
      .where(eq(userOtp.email, student.email.toLowerCase()));
    await tx.delete(userTable).where(eq(userTable.id, id));
    return {
      status: "deleted",
      label: fullName(student.firstName, student.lastName),
    } as const;
  }),
);

export const deletePartner = deleteHandler("partner", async (id) =>
  db.transaction(async (tx) => {
    const partner = await tx.query.instructorTable.findFirst({
      where: eq(instructorTable.id, id),
      columns: { firstName: true, lastName: true, institutionName: true },
    });
    if (!partner) return { status: "missing" } as const;
    const courses = n(
      await tx
        .select({ value: count() })
        .from(trainingTable)
        .where(eq(trainingTable.createdBy, id)),
    );
    if (courses > 0) {
      return {
        status: "blocked",
        reason: `This partner still has ${courses} course${courses === 1 ? "" : "s"}. Delete those first (only courses with no students can be deleted).`,
      } as const;
    }
    const accounts = await tx
      .select({ id: accountTable.id })
      .from(accountTable)
      .where(eq(accountTable.partnerId, id));
    if (accounts.length) {
      const payouts = n(
        await tx
          .select({ value: count() })
          .from(payoutTable)
          .where(
            inArray(
              payoutTable.acctId,
              accounts.map((a) => a.id),
            ),
          ),
      );
      if (payouts > 0) {
        return {
          status: "blocked",
          reason:
            "This partner has been paid out before. Payout records must be kept, so the partner can't be deleted.",
        } as const;
      }
      await tx.delete(accountTable).where(eq(accountTable.partnerId, id));
    }
    // An inquiry that became this partner keeps its history, just without the link.
    await tx
      .update(inquiryTable)
      .set({ convertedPartnerId: null })
      .where(eq(inquiryTable.convertedPartnerId, id));
    await tx.delete(instructorTable).where(eq(instructorTable.id, id));
    return {
      status: "deleted",
      label:
        partner.institutionName ||
        fullName(partner.firstName, partner.lastName),
    } as const;
  }),
);

export const deleteInquiry = deleteHandler("inquiry", async (id) =>
  db.transaction(async (tx) => {
    const inquiry = await tx.query.inquiryTable.findFirst({
      where: eq(inquiryTable.id, id),
      columns: { name: true, organisationName: true, email: true },
    });
    if (!inquiry) return { status: "missing" } as const;
    await tx
      .delete(inquiryActivityTable)
      .where(eq(inquiryActivityTable.inquiryId, id));
    await tx.delete(inquiryTable).where(eq(inquiryTable.id, id));
    return {
      status: "deleted",
      label: inquiry.organisationName || inquiry.name || inquiry.email,
    } as const;
  }),
);

export const deleteCampusAmbassador = deleteHandler(
  "campus ambassador application",
  async (id) => {
    const [row] = await db
      .delete(campusAmbassadorTable)
      .where(eq(campusAmbassadorTable.id, id))
      .returning({
        firstName: campusAmbassadorTable.firstName,
        lastName: campusAmbassadorTable.lastName,
      });
    return row
      ? ({
          status: "deleted",
          label: fullName(row.firstName, row.lastName),
        } as const)
      : ({ status: "missing" } as const);
  },
);

export const deleteInstitutionRegistration = deleteHandler(
  "institution registration",
  async (id) =>
    db.transaction(async (tx) => {
      const row = await tx.query.IndividualInstitutiontable.findFirst({
        where: eq(IndividualInstitutiontable.id, id),
        columns: { name: true },
      });
      if (!row) return { status: "missing" } as const;
      const payments = n(
        await tx
          .select({ value: count() })
          .from(IndividualInstitutionTransactionTable)
          .where(eq(IndividualInstitutionTransactionTable.Id, id)),
      );
      if (payments > 0) {
        return {
          status: "blocked",
          reason:
            "This registration has a payment on record, so it can't be deleted.",
        } as const;
      }
      await tx
        .delete(IndividualInstitutiontable)
        .where(eq(IndividualInstitutiontable.id, id));
      return { status: "deleted", label: row.name } as const;
    }),
);

export const deleteInstitutionPlan = deleteHandler(
  "institution plan request",
  async (id) =>
    db.transaction(async (tx) => {
      const row = await tx.query.institutionPlanTable.findFirst({
        where: eq(institutionPlanTable.id, id),
        columns: { schoolName: true, addressId: true },
      });
      if (!row) return { status: "missing" } as const;
      const payments = n(
        await tx
          .select({ value: count() })
          .from(institutionTransactionTable)
          .where(eq(institutionTransactionTable.institutionId, id)),
      );
      if (payments > 0) {
        return {
          status: "blocked",
          reason:
            "This plan request has a payment on record, so it can't be deleted.",
        } as const;
      }
      await tx
        .delete(institutionPlanTable)
        .where(eq(institutionPlanTable.id, id));
      // The address row belonged to this request; remove it unless a partner points at it too.
      if (row.addressId != null) {
        const shared = n(
          await tx
            .select({ value: count() })
            .from(instructorTable)
            .where(eq(instructorTable.addressId, row.addressId)),
        );
        if (shared === 0)
          await tx
            .delete(addressTable)
            .where(eq(addressTable.id, row.addressId));
      }
      return { status: "deleted", label: row.schoolName } as const;
    }),
);

export const deleteBlog = deleteHandler("blog post", async (id) =>
  db.transaction(async (tx) => {
    const blog = await tx.query.blogTable.findFirst({
      where: eq(blogTable.id, id),
      columns: { title: true, author: true },
    });
    if (!blog) return { status: "missing" } as const;
    await tx.delete(blogTable).where(eq(blogTable.id, id));
    if (blog.author) {
      const others = n(
        await tx
          .select({ value: count() })
          .from(blogTable)
          .where(eq(blogTable.author, blog.author)),
      );
      if (others === 0)
        await tx
          .delete(blogAuthorTable)
          .where(eq(blogAuthorTable.id, blog.author));
    }
    return { status: "deleted", label: blog.title } as const;
  }),
);
