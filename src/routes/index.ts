import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { authRouter } from "./auth.js";
import { billingAccountsRouter } from "./billing-accounts.js";
import { billsRouter } from "./bills.js";
import { businessProfileRouter } from "./business-profile.js";
import { healthHandler } from "./health.js";
import { inventoryRouter } from "./inventory.js";
import { weaversRouter } from "./weavers.js";
import { mastersRouter } from "./masters.js";
import { sareeEntriesRouter } from "./saree-entries.js";
import { sareeInventoryRouter } from "./saree-inventory.js";
import { businessRecordsRouter } from "./business-records.js";
import { companyInvoiceProfilesRouter } from "./company-invoice-profiles.js";

export const apiRouter = Router();

apiRouter.get("/health", healthHandler);

// Public login; /auth/logout and /auth/me protect themselves.
apiRouter.use("/auth", authRouter);

apiRouter.use(requireAuth);

apiRouter.use("/weavers", weaversRouter);
apiRouter.use("/masters", mastersRouter);
apiRouter.use("/saree-entries", sareeEntriesRouter);
apiRouter.use("/saree-inventory", sareeInventoryRouter);
apiRouter.use("/inventory", inventoryRouter);
apiRouter.use("/billing-accounts", billingAccountsRouter);
apiRouter.use("/bills", billsRouter);
apiRouter.use("/business-profile", businessProfileRouter);
apiRouter.use("/business-records", businessRecordsRouter);
apiRouter.use("/company-invoice-profiles", companyInvoiceProfilesRouter);
