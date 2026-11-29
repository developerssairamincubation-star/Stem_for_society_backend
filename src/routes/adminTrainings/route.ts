import { Router } from "express";
import {
  approveTraining,
  getTraining,
  getTrainings,
  updateTrainingCategory,
} from "./controller";
import { requireAuthToken } from "../../middleware";

const adminTrainingRouter = Router();

adminTrainingRouter.get("/", requireAuthToken("ADMIN"), getTrainings);
adminTrainingRouter.get("/:trainingId", requireAuthToken("ADMIN"), getTraining);
adminTrainingRouter.post(
  "/:trainingId/decision",
  requireAuthToken("ADMIN"),
  approveTraining,
);
adminTrainingRouter.post(
  "/:trainingId/category",
  requireAuthToken("ADMIN"),
  updateTrainingCategory,
);

export default adminTrainingRouter;
