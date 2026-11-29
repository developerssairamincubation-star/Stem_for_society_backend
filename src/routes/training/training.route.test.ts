import request from "supertest";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../app";
import { db } from "../../db/connection";
import { trainingTable } from "../../db/schema";
import {
  adminToken,
  createAdmin,
  createPartner,
  createTraining,
  freshIp,
  partnerToken,
  resetDb,
} from "../../test/helpers";

type Fields = Record<string, string>;

/** PATCH as the edit page sends it: multipart form fields, no file. */
async function patchCourse(token: string, id: string, fields: Fields) {
  const req = request(app)
    .patch(`/partner/trainings/${id}`)
    .set("X-Forwarded-For", freshIp())
    .set("Authorization", `Bearer ${token}`);
  for (const [k, v] of Object.entries(fields)) req.field(k, v);
  // An empty multipart body still needs one part.
  if (Object.keys(fields).length === 0) req.field("noop", "");
  return req;
}

const stored = async (id: string) =>
  (await db.select().from(trainingTable).where(eq(trainingTable.id, id)))[0];

describe("partner trainings", () => {
  let partner: Awaited<ReturnType<typeof createPartner>>;
  let token: string;
  let admin: Awaited<ReturnType<typeof createAdmin>>;

  beforeEach(async () => {
    await resetDb();
    admin = await createAdmin();
    partner = await createPartner({ approvedBy: admin.id });
    token = await partnerToken(partner);
  });
  afterAll(resetDb);

  describe("auth", () => {
    it("401 without a token, 403 with an admin token", async () => {
      const t = await createTraining(partner.id);
      const none = await request(app).get("/partner/trainings").set("X-Forwarded-For", freshIp());
      expect(none.status).toBe(401);
      const adminAuth = `Bearer ${await adminToken(admin)}`;
      const list = await request(app)
        .get("/partner/trainings")
        .set("X-Forwarded-For", freshIp())
        .set("Authorization", adminAuth);
      expect(list.status).toBe(403);
      const patch = await request(app)
        .patch(`/partner/trainings/${t.id}`)
        .set("X-Forwarded-For", freshIp())
        .set("Authorization", adminAuth)
        .send({ title: "x" });
      expect(patch.status).toBe(403);
      const noTokenPatch = await request(app)
        .patch(`/partner/trainings/${t.id}`)
        .set("X-Forwarded-For", freshIp())
        .send({ title: "x" });
      expect(noTokenPatch.status).toBe(401);
    });
  });

  describe("GET approval state", () => {
    it("adds approvalStatus, rejectionReason and rejectedAt, keeping existing fields", async () => {
      const approved = await createTraining(partner.id, { approvedBy: admin.id });
      const rejected = await createTraining(partner.id, {
        rejectedAt: new Date(),
        rejectedBy: admin.id,
        rejectionReason: "Add a syllabus",
      });
      const pending = await createTraining(partner.id);

      const res = await request(app)
        .get("/partner/trainings")
        .set("X-Forwarded-For", freshIp())
        .set("Authorization", `Bearer ${token}`);
      expect(res.status).toBe(200);
      const byId = Object.fromEntries(res.body.data.map((t: any) => [t.id, t]));
      expect(byId[approved.id].approvalStatus).toBe("approved");
      expect(byId[rejected.id].approvalStatus).toBe("rejected");
      expect(byId[rejected.id].rejectionReason).toBe("Add a syllabus");
      expect(byId[rejected.id].rejectedAt).toBeTruthy();
      expect(byId[pending.id].approvalStatus).toBe("pending");
      expect(byId[pending.id]).toHaveProperty("rejectionReason", null);
      expect(byId[pending.id]).toHaveProperty("rejectedAt", null);
      // Existing fields are still there.
      for (const key of ["title", "cost", "link", "approvedBy", "instructor", "enrolments"]) {
        expect(byId[approved.id]).toHaveProperty(key);
      }

      const one = await request(app)
        .get(`/partner/trainings/${rejected.id}`)
        .set("X-Forwarded-For", freshIp())
        .set("Authorization", `Bearer ${token}`);
      expect(one.status).toBe(200);
      expect(one.body.data.approvalStatus).toBe("rejected");
      expect(one.body.data.rejectionReason).toBe("Add a syllabus");
      expect(one.body.data).toHaveProperty("lessons");
    });
  });

  describe("GET academySkill", () => {
    it("labels list and detail rows with their programme, null for a legacy pair", async () => {
      const industry = await createTraining(partner.id);
      const fs = await createTraining(partner.id, {
        courseType: "Finishing School",
        category: "Class 11 - 12",
      });
      const legacy = await createTraining(partner.id, { category: "Web Development" });

      const res = await request(app)
        .get("/partner/trainings")
        .set("X-Forwarded-For", freshIp())
        .set("Authorization", `Bearer ${token}`);
      expect(res.status).toBe(200);
      const byId = Object.fromEntries(res.body.data.map((t: any) => [t.id, t]));
      expect(byId[industry.id]).toMatchObject({
        courseType: "Skill Development",
        category: "Industry Skills",
        academySkill: "Industry Skills",
        approvalStatus: "pending",
      });
      expect(byId[fs.id].academySkill).toBe("Finishing School");
      expect(byId[legacy.id].academySkill).toBeNull();

      const one = await request(app)
        .get(`/partner/trainings/${fs.id}`)
        .set("X-Forwarded-For", freshIp())
        .set("Authorization", `Bearer ${token}`);
      expect(one.status).toBe(200);
      expect(one.body.data).toMatchObject({
        category: "Class 11 - 12",
        academySkill: "Finishing School",
        approvalStatus: "pending",
      });
    });
  });

  describe("PATCH meeting link", () => {
    it("saves link", async () => {
      const t = await createTraining(partner.id);
      const res = await patchCourse(token, t.id, { link: "https://meet.example.org/new" });
      expect(res.status).toBe(200);
      expect((await stored(t.id)).link).toBe("https://meet.example.org/new");
    });

    it("saves trainingLink", async () => {
      const t = await createTraining(partner.id);
      const res = await patchCourse(token, t.id, { trainingLink: "https://meet.example.org/tl" });
      expect(res.status).toBe(200);
      expect((await stored(t.id)).link).toBe("https://meet.example.org/tl");
    });

    it("prefers trainingLink over link", async () => {
      const t = await createTraining(partner.id);
      await patchCourse(token, t.id, {
        link: "https://meet.example.org/l",
        trainingLink: "https://meet.example.org/t",
      });
      expect((await stored(t.id)).link).toBe("https://meet.example.org/t");
    });

    it("leaves the link alone when absent and clears it on empty", async () => {
      const t = await createTraining(partner.id);
      await patchCourse(token, t.id, { description: "Updated" });
      expect((await stored(t.id)).link).toBe(t.link);
      await patchCourse(token, t.id, { type: "OFFLINE", location: "Chennai", trainingLink: "" });
      expect((await stored(t.id)).link).toBeNull();
    });

    it("ignores cut", async () => {
      const t = await createTraining(partner.id, { cut: 70 });
      const res = await patchCourse(token, t.id, { cut: "5", description: "Updated" });
      expect(res.status).toBe(200);
      const row = await stored(t.id);
      expect(row.cut).toBe(70);
      expect(row.description).toBe("Updated");
    });
  });

  describe("PATCH category rules", () => {
    it("400 on a bad pair", async () => {
      const t = await createTraining(partner.id);
      const res = await patchCourse(token, t.id, {
        course_type: "Finishing School",
        category: "Industry Skills",
      });
      expect(res.status).toBe(400);
      expect(res.body.errors).toEqual([
        { path: "category", message: expect.stringContaining("Finishing School") },
      ]);
      expect((await stored(t.id)).courseType).toBe("Skill Development");
    });

    it("checks a lone category against the stored course type", async () => {
      const t = await createTraining(partner.id); // Skill Development / Industry Skills
      const bad = await patchCourse(token, t.id, { category: "Undergraduate" });
      expect(bad.status).toBe(400);
      expect(bad.body.errors[0].path).toBe("category");
      const good = await patchCourse(token, t.id, { category: "Professional Skills" });
      expect(good.status).toBe(200);
      expect((await stored(t.id)).category).toBe("Professional Skills");
    });

    it("checks a lone course type against the stored category", async () => {
      const t = await createTraining(partner.id);
      const res = await patchCourse(token, t.id, { course_type: "Finishing School" });
      expect(res.status).toBe(400);
      expect(res.body.errors[0].path).toBe("category");
    });

    it("leaves a legacy pair alone when neither is sent", async () => {
      const t = await createTraining(partner.id, { courseType: "Workshop", category: "Misc" });
      const res = await patchCourse(token, t.id, { description: "Updated" });
      expect(res.status).toBe(200);
      const row = await stored(t.id);
      expect([row.courseType, row.category]).toEqual(["Workshop", "Misc"]);
    });
  });

  describe("PATCH re-approval", () => {
    const original = process.env.COURSE_REAPPROVAL_ON_EDIT;
    afterEach(() => {
      if (original === undefined) delete process.env.COURSE_REAPPROVAL_ON_EDIT;
      else process.env.COURSE_REAPPROVAL_ON_EDIT = original;
    });

    it("sends an approved course back when the price changes", async () => {
      const t = await createTraining(partner.id, { approvedBy: admin.id });
      const res = await patchCourse(token, t.id, { cost: "1600" });
      expect(res.status).toBe(200);
      expect(res.body.requiresReapproval).toBe(true);
      expect(typeof res.body.message).toBe("string");
      const row = await stored(t.id);
      expect(row.approvedBy).toBeNull();
      expect(row.cost).toBe("1600.00");
    });

    it("keeps approval when only the description changes or values are resent unchanged", async () => {
      const t = await createTraining(partner.id, { approvedBy: admin.id });
      const res = await patchCourse(token, t.id, {
        description: "Better words",
        cost: "1500",
        title: `${t.title} `, // trailing space: compared trimmed
        course_type: "Skill Development",
        category: "Industry Skills",
        startDate: t.startDate!.toISOString(),
        endDate: t.endDate!.toISOString(),
      });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ message: "Training updated successfully!", requiresReapproval: false });
      expect((await stored(t.id)).approvedBy).toBe(admin.id);
    });

    it("reports false for a pending course", async () => {
      const t = await createTraining(partner.id);
      const res = await patchCourse(token, t.id, { cost: "2000" });
      expect(res.status).toBe(200);
      expect(res.body.requiresReapproval).toBe(false);
      expect((await stored(t.id)).approvedBy).toBeNull();
    });

    it("keeps approval when COURSE_REAPPROVAL_ON_EDIT=false", async () => {
      process.env.COURSE_REAPPROVAL_ON_EDIT = "false";
      const t = await createTraining(partner.id, { approvedBy: admin.id });
      const res = await patchCourse(token, t.id, { cost: "1600", title: "Renamed course" });
      expect(res.status).toBe(200);
      expect(res.body.requiresReapproval).toBe(false);
      const row = await stored(t.id);
      expect(row.approvedBy).toBe(admin.id);
      expect(row.title).toBe("Renamed course");
    });
  });
});
