import { Router } from "express";
import { serializeBusinessProfile } from "../lib/serializers.js";
import { getBusinessProfile } from "../services/bill-service.js";

export const businessProfileRouter = Router();

businessProfileRouter.get("/", async (_req, res) => {
  const profile = await getBusinessProfile();
  res.status(200).json({ data: serializeBusinessProfile(profile) });
});
