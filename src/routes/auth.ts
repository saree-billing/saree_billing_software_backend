import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { env } from "../config/env.js";
import { getSessionUser, requireAuth, sessionCookieOptions, signSessionToken, clearSessionCookieOptions } from "../middleware/auth.js";
import { authenticate, getActiveUser } from "../services/auth-service.js";

const loginSchema = z.object({
  username: z.string().trim().min(1, "Username is required.").max(100, "Username is too long."),
  password: z.string().min(1, "Password is required.").max(200, "Password is too long."),
});

const loginLimiter = rateLimit({
  windowMs: env.LOGIN_RATE_LIMIT_WINDOW_MINUTES * 60 * 1000,
  limit: env.LOGIN_RATE_LIMIT_MAX,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: (_req, res) => {
    res.status(429).json({
      error: {
        code: "RATE_LIMITED",
        message: "Too many login attempts. Please wait and try again.",
      },
    });
  },
});

export const authRouter = Router();

authRouter.post("/login", loginLimiter, async (req, res) => {
  const input = loginSchema.parse(req.body);
  const user = await authenticate(input.username, input.password);
  const token = signSessionToken(user);

  res.cookie(env.SESSION_COOKIE_NAME, token, sessionCookieOptions());
  res.status(200).json({ data: { user } });
});

authRouter.use(requireAuth);

authRouter.post("/logout", (_req, res) => {
  res.clearCookie(env.SESSION_COOKIE_NAME, clearSessionCookieOptions());
  res.status(204).send();
});

authRouter.get("/me", async (_req, res) => {
  const session = getSessionUser(res);
  const user = await getActiveUser(session.id);

  res.status(200).json({ data: { user } });
});
