import { Router } from "express";
import { requireAuthToken } from "../../middleware";
import {
  deleteBlog,
  deleteCampusAmbassador,
  deleteInquiry,
  deleteInstitutionPlan,
  deleteInstitutionRegistration,
  deletePartner,
  deleteStudent,
  deleteTraining,
  exportAdminData,
  getAdminTransactions,
} from "./controller";

/** Mounted at /admin. Every route here is admin-only. */
const adminDataRouter = Router();
const admin = requireAuthToken("ADMIN");

adminDataRouter.get("/transactions", admin, getAdminTransactions);
adminDataRouter.get("/export/:dataset", admin, exportAdminData);

adminDataRouter.delete("/trainings/:id", admin, deleteTraining);
adminDataRouter.delete("/students/:id", admin, deleteStudent);
adminDataRouter.delete("/partners/:id", admin, deletePartner);
adminDataRouter.delete("/inquiries/:id", admin, deleteInquiry);
adminDataRouter.delete("/applications/ca/:id", admin, deleteCampusAmbassador);
adminDataRouter.delete(
  "/applications/individual/:id",
  admin,
  deleteInstitutionRegistration,
);
adminDataRouter.delete(
  "/applications/institution-plans/:id",
  admin,
  deleteInstitutionPlan,
);
adminDataRouter.delete("/blogs/:id", admin, deleteBlog);

export default adminDataRouter;
