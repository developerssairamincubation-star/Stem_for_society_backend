import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../app";
import { db } from "../../db/connection";
import { trainingEnrolmentTable, transactionTable } from "../../db/schema";
import {
  createAdmin,
  createPartner,
  createStudent,
  createTraining,
  resetDb,
  studentToken,
} from "../../test/helpers";

const DAY = 86400000;
const days = (n: number) => new Date(Date.now() + n * DAY);

type Row = { id: string; title: string; academySkill: string | null; [k: string]: unknown };

async function seed() {
  const admin = await createAdmin();
  const partner = await createPartner({ approvedBy: admin.id, institutionName: "Acme Institute" });
  const approved = (o: Parameters<typeof createTraining>[1]) =>
    createTraining(partner.id, { approvedBy: admin.id, ...o });

  // Included, in the expected start-date order.
  const inProgress = await approved({
    title: "In progress",
    courseType: "Skill Development",
    category: "Professional Skills",
    startDate: days(-2),
    endDate: days(5),
  });
  const industry = await approved({
    title: "Industry B",
    courseType: "Skill Development",
    category: "Industry Skills",
    startDate: days(1),
    endDate: days(20),
  });
  // Same start as industry: the title breaks the tie.
  const fsClass8 = await approved({
    title: "Finishing A",
    courseType: "Finishing School",
    category: "Class 8 - 10",
    startDate: industry.startDate!,
    endDate: days(20),
  });
  const fsClass11 = await approved({
    title: "Finishing Class 11",
    courseType: "Finishing School",
    category: "Class 11 - 12",
    startDate: days(2),
    endDate: days(20),
  });
  const professional = await approved({
    title: "Professional",
    courseType: "Skill Development",
    category: "Professional Skills",
    startDate: days(3),
    endDate: days(20),
  });
  const fsUg = await approved({
    title: "Finishing UG",
    courseType: "Finishing School",
    category: "Undergraduate",
    startDate: days(4),
    endDate: days(20),
  });
  const noEnd = await approved({
    title: "No end date",
    courseType: "Skill Development",
    category: "Industry Skills",
    startDate: days(5),
    endDate: null,
  });
  const fsPg = await approved({
    title: "Finishing PG",
    courseType: "Finishing School",
    category: "Postgraduate",
    startDate: days(6),
    endDate: days(20),
  });

  // Excluded.
  const pending = await createTraining(partner.id, { title: "Pending" });
  const rejected = await createTraining(partner.id, {
    title: "Rejected",
    rejectedAt: new Date(),
    rejectedBy: admin.id,
  });
  const ended = await approved({ title: "Ended", startDate: days(-20), endDate: days(-1) });
  const startedNoEnd = await approved({
    title: "Started, no end date",
    startDate: days(-3),
    endDate: null,
  });
  const legacyCategory = await approved({
    title: "Legacy category",
    courseType: "Skill Development",
    category: "Data Science",
  });
  const legacyType = await approved({
    title: "Legacy type",
    courseType: null,
    category: "Industry Skills",
  });
  const crossedPair = await approved({
    title: "Crossed pair",
    courseType: "Finishing School",
    category: "Industry Skills",
  });

  return {
    admin,
    partner,
    included: [inProgress, fsClass8, industry, fsClass11, professional, fsUg, noEnd, fsPg],
    byName: { inProgress, industry, fsClass8, fsClass11, professional, fsUg, noEnd, fsPg },
    excluded: [pending, rejected, ended, startedNoEnd, legacyCategory, legacyType, crossedPair],
  };
}

const idsOf = (res: request.Response) => (res.body.data as Row[]).map((t) => t.id);

describe("GET /trainings/upcoming", () => {
  beforeEach(resetDb);
  afterAll(resetDb);

  it("works without a token: approved, valid-pair, not-ended courses by start date then title", async () => {
    const { included, excluded } = await seed();
    const res = await request(app).get("/trainings/upcoming");
    expect(res.status).toBe(200);
    expect(idsOf(res)).toEqual(included.map((t) => t.id));
    for (const t of excluded) expect(idsOf(res)).not.toContain(t.id);
  });

  it("labels every row with its programme and returns the list fields", async () => {
    const { byName } = await seed();
    const res = await request(app).get("/trainings/upcoming");
    const byId = Object.fromEntries((res.body.data as Row[]).map((t) => [t.id, t]));
    expect(byId[byName.industry.id].academySkill).toBe("Industry Skills");
    expect(byId[byName.professional.id].academySkill).toBe("Professional Skills");
    expect(byId[byName.inProgress.id].academySkill).toBe("Professional Skills");
    for (const t of [byName.fsClass8, byName.fsClass11, byName.fsUg, byName.fsPg]) {
      expect(byId[t.id].academySkill).toBe("Finishing School");
    }
    const row = byId[byName.fsUg.id];
    expect(row).toMatchObject({
      title: "Finishing UG",
      courseType: "Finishing School",
      category: "Undergraduate",
      cost: "1500.00",
      type: "ONLINE",
      instructor: { firstName: "Pat", lastName: null, institutionName: "Acme Institute" },
      enrolments: [],
    });
    for (const key of [
      "id",
      "coverImg",
      "startDate",
      "endDate",
      "description",
      "location",
      "createdAt",
    ]) {
      expect(row).toHaveProperty(key);
    }
    // Enrolled-only and admin-only fields stay out of the public list.
    for (const key of ["link", "approvedBy", "cut", "createdBy", "rejectionReason"]) {
      expect(row).not.toHaveProperty(key);
    }
  });

  it.each([
    ["Industry Skills", ["noEnd", "industry"]],
    ["Professional Skills", ["inProgress", "professional"]],
    ["Finishing School", ["fsClass8", "fsClass11", "fsUg", "fsPg"]],
  ] as const)("skill=%s returns only that programme", async (skill, names) => {
    const { byName } = await seed();
    const res = await request(app).get("/trainings/upcoming").query({ skill });
    expect(res.status).toBe(200);
    expect([...idsOf(res)].sort()).toEqual(names.map((n) => byName[n].id).sort());
    for (const t of res.body.data as Row[]) expect(t.academySkill).toBe(skill);
  });

  it("Finishing School returns all four levels", async () => {
    await seed();
    const res = await request(app).get("/trainings/upcoming").query({ skill: "Finishing School" });
    expect((res.body.data as Row[]).map((t) => t.category).sort()).toEqual(
      ["Class 11 - 12", "Class 8 - 10", "Postgraduate", "Undergraduate"],
    );
  });

  it("limit caps the rows, keeping the earliest", async () => {
    const { included } = await seed();
    const res = await request(app).get("/trainings/upcoming").query({ limit: 3 });
    expect(res.status).toBe(200);
    expect(idsOf(res)).toEqual(included.slice(0, 3).map((t) => t.id));
  });

  it("limit defaults to 20", async () => {
    const admin = await createAdmin();
    const partner = await createPartner({ approvedBy: admin.id });
    for (let i = 0; i < 22; i++) {
      await createTraining(partner.id, { approvedBy: admin.id, title: `Bulk ${String(i).padStart(2, "0")}` });
    }
    const res = await request(app).get("/trainings/upcoming");
    expect(res.body.data).toHaveLength(20);
  });

  it("400 for an unknown skill or a bad limit", async () => {
    const bad = await request(app).get("/trainings/upcoming").query({ skill: "Skill Development" });
    expect(bad.status).toBe(400);
    expect(bad.body.errors).toEqual([
      {
        path: "skill",
        message: "Skill must be one of: Industry Skills, Professional Skills, Finishing School",
      },
    ]);
    for (const limit of ["0", "51", "abc"]) {
      const res = await request(app).get("/trainings/upcoming").query({ limit });
      expect(res.status).toBe(400);
      expect(res.body.errors[0].path).toBe("limit");
    }
  });

  it("with a student token, shows that student's enrolment and transactions only", async () => {
    const { byName } = await seed();
    const student = await createStudent();
    const other = await createStudent();
    for (const s of [student, other]) {
      const [enrolment] = await db
        .insert(trainingEnrolmentTable)
        .values({ userId: s.id, trainingId: byName.industry.id })
        .returning();
      await db.insert(transactionTable).values({
        amount: "1500.00",
        orderId: `order_${s.id.slice(0, 8)}`,
        status: "success",
        enrolmentId: enrolment.id,
      });
    }
    const res = await request(app)
      .get("/trainings/upcoming")
      .set("Authorization", `Bearer ${await studentToken(student)}`);
    expect(res.status).toBe(200);
    const row = (res.body.data as Row[]).find((t) => t.id === byName.industry.id)!;
    expect(row.enrolments).toHaveLength(1);
    expect(row.enrolments).toMatchObject([
      { userId: student.id, transactions: [{ amount: "1500.00", status: "success" }] },
    ]);

    const anon = await request(app).get("/trainings/upcoming");
    const anonRow = (anon.body.data as Row[]).find((t) => t.id === byName.industry.id)!;
    expect(anonRow.enrolments).toEqual([]);
  });

  it("is not mistaken for a training id", async () => {
    const res = await request(app).get("/trainings/upcoming");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: [] });
  });
});

describe("student course lists carry courseType and academySkill", () => {
  beforeEach(resetDb);
  afterAll(resetDb);

  it("GET /trainings, /skill-developments, /finishing-schools and /:id", async () => {
    const admin = await createAdmin();
    const partner = await createPartner({ approvedBy: admin.id });
    const industry = await createTraining(partner.id, { approvedBy: admin.id });
    const fs = await createTraining(partner.id, {
      approvedBy: admin.id,
      courseType: "Finishing School",
      category: "Postgraduate",
    });
    const legacy = await createTraining(partner.id, {
      approvedBy: admin.id,
      courseType: "Skill Development",
      category: "Data Science",
    });

    const list = await request(app).get("/trainings");
    expect(list.status).toBe(200);
    const byId = Object.fromEntries((list.body.data as Row[]).map((t) => [t.id, t]));
    expect(byId[industry.id]).toMatchObject({
      courseType: "Skill Development",
      category: "Industry Skills",
      academySkill: "Industry Skills",
    });
    expect(byId[fs.id]).toMatchObject({ courseType: "Finishing School", academySkill: "Finishing School" });
    // Old rows still list, with no programme.
    expect(byId[legacy.id]).toMatchObject({ category: "Data Science", academySkill: null });
    // Existing fields are still there.
    for (const key of ["title", "cost", "startDate", "instructor", "enrolments"]) {
      expect(byId[industry.id]).toHaveProperty(key);
    }

    const sd = await request(app).get("/trainings/skill-developments");
    expect(sd.status).toBe(200);
    const sdById = Object.fromEntries((sd.body.data as Row[]).map((t) => [t.id, t]));
    expect(sdById[industry.id].academySkill).toBe("Industry Skills");
    expect(sdById[legacy.id].academySkill).toBeNull();

    const fsList = await request(app).get("/trainings/finishing-schools");
    expect(fsList.status).toBe(200);
    expect(fsList.body.data).toMatchObject([
      { id: fs.id, courseType: "Finishing School", academySkill: "Finishing School" },
    ]);

    const one = await request(app).get(`/trainings/${fs.id}`);
    expect(one.status).toBe(200);
    expect(one.body.data).toMatchObject({
      courseType: "Finishing School",
      category: "Postgraduate",
      academySkill: "Finishing School",
    });
    const oneLegacy = await request(app).get(`/trainings/${legacy.id}`);
    expect(oneLegacy.body.data.academySkill).toBeNull();
  });
});
