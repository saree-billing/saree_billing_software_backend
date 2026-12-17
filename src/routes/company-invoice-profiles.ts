import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { getActorId } from "../middleware/auth.js";

const companySchema = z.enum(["sp-arul-baalaji-silks", "sri-laxmi-traders"]);
const valuesSchema = z.record(z.string().max(80), z.string().max(2000));
const companyMap = { "sp-arul-baalaji-silks": "SP_ARUL_BAALAJI_SILKS", "sri-laxmi-traders": "SRI_LAXMI_TRADERS" } as const;
const defaults = {
  "sp-arul-baalaji-silks": { invoiceHeading: "TAX INVOICE", businessName: "S P ARULBAALAJI SILK", address: "NO 6, SAMY STREET, KOSAPPALAYAM, ARNI TALUK, THIRUVANNAMALAI DT-632301.", mobile: "9843754404", officePhone: "0417335817", gstin: "33AHYPA6467C1Z9", bankName: "CUB", accountName: "S P ARULBAALAJI SILK", accountNumber: "512120020109881", ifscCode: "CIUB0000252", signatoryText: "Authorised Signatory" },
  "sri-laxmi-traders": { invoiceHeading: "TAX INVOICE", businessName: "SRI LAXMI TRADERS", address: "", mobile: "", officePhone: "", gstin: "", bankName: "", accountName: "SRI LAXMI TRADERS", accountNumber: "", ifscCode: "", signatoryText: "Authorised Signatory" },
} as const;
export const companyInvoiceProfilesRouter = Router();
companyInvoiceProfilesRouter.get("/:company", async (req, res) => { const key = companySchema.parse(req.params.company ?? ""); const row = await prisma.companyInvoiceProfile.findUnique({ where: { company: companyMap[key] } }); res.json({ data: row?.values ?? defaults[key] }); });
companyInvoiceProfilesRouter.patch("/:company", async (req, res) => { const key = companySchema.parse(req.params.company ?? ""); const values = valuesSchema.parse(req.body.values); const actor = getActorId(req); const row = await prisma.companyInvoiceProfile.upsert({ where: { company: companyMap[key] }, create: { company: companyMap[key], values, rowCreatedUserId: actor, rowUpdatedUserId: actor }, update: { values, rowUpdatedUserId: actor } }); res.json({ data: row.values }); });
