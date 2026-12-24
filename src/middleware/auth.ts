import type { CookieOptions, NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { unauthorized } from "../lib/errors.js";

export type SessionUser = {
  id: string;
  username: string;
};

type SessionPayload = jwt.JwtPayload & {
  sub?: string;
  username?: string;
};

export function sessionCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    // Local Vite runs on localhost while the API is HTTPS, so its session is a
    // cross-site cookie. Modern browsers require SameSite=None together with
    // Secure for that production API session.
    sameSite: env.COOKIE_SECURE ? "none" : "lax",
    secure: env.COOKIE_SECURE,
    maxAge: env.SESSION_TTL_HOURS * 60 * 60 * 1000,
    path: "/",
  };
}

export function clearSessionCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    sameSite: env.COOKIE_SECURE ? "none" : "lax",
    secure: env.COOKIE_SECURE,
    path: "/",
  };
}

export function signSessionToken(user: SessionUser): string {
  return jwt.sign({ username: user.username }, env.JWT_SECRET, {
    subject: user.id,
    expiresIn: env.SESSION_TTL_HOURS * 60 * 60,
  });
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token: unknown = req.cookies?.[env.SESSION_COOKIE_NAME];

  if (typeof token !== "string" || token.length === 0) {
    next(unauthorized());
    return;
  }

  try {
    const payload = jwt.verify(token, env.JWT_SECRET) as SessionPayload;

    if (!payload.sub || typeof payload.username !== "string") {
      next(unauthorized());
      return;
    }

    res.locals.sessionUser = { id: payload.sub, username: payload.username } satisfies SessionUser;
    req.user = { id: payload.sub, username: payload.username };
    next();
  } catch {
    next(unauthorized("Your session has expired. Please sign in again."));
  }
}

export function getSessionUser(res: Response): SessionUser {
  const user = res.locals.sessionUser as SessionUser | undefined;

  if (!user) {
    throw unauthorized();
  }

  return user;
}

export function getActorId(req: Request): string {
  if (!req.user) {
    throw unauthorized();
  }

  return req.user.id;
}
