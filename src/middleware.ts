import * as Sentry from "@sentry/node";
import { debugLog } from "./utils/logger";
import { NextFunction, Request, RequestHandler, Response } from "express";
import { INVALID_SESSION_MSG } from "./utils/constants";
import { verifyJWT } from "./utils/jwt";
import { authRoleEnum, commonAuthCookieSchema } from "./utils/validation";

import express from "express";

const JWT_SECRET_STU = process.env.AUTH_SECRET_STU;
const JWT_SECRET_PT = process.env.AUTH_SECRET_PT;
const JWT_SECRET_AD = process.env.AUTH_SECRET_AD;

if (!JWT_SECRET_STU || !JWT_SECRET_AD || !JWT_SECRET_PT)
  throw new Error("Incorrectly configured variables. Contact developer!");

export { JWT_SECRET_AD, JWT_SECRET_PT, JWT_SECRET_STU };

/**
 * Tags this request's Sentry events with who made it. Id and role only - the
 * token also carries name, email and mobile, none of which may leave the
 * process. Sentry scopes this to the current request, and it does nothing
 * when Sentry is disabled.
 */
function identifyForSentry(id: string, role: typeof authRoleEnum._type) {
  Sentry.setUser({ id });
  Sentry.setTag("user.role", role);
}

/**
 * Each role verifies against its own secret, which is what stops a token
 * minted for one role from being accepted as another.
 */
const nameMap: {
  [key in typeof authRoleEnum._type]: { secret: string };
} = {
  STUDENT: { secret: JWT_SECRET_STU },
  ADMIN: { secret: JWT_SECRET_AD },
  PARTNER: { secret: JWT_SECRET_PT },
};

/**
 * Requires a valid token for *any* role.
 *
 * Use where the action is not role-specific but must still be attributable to
 * a signed-in account - submitting a blog for review, for example. Each role
 * has its own signing secret, so we try them in turn and attach whichever one
 * verifies.
 */
export const requireAnyAuthToken: RequestHandler = async (req, res, next) => {
  const token = req.headers.authorization?.split(" ")?.[1];

  if (token) {
    for (const role of ["STUDENT", "PARTNER", "ADMIN"] as const) {
      try {
        const jwtUnsafe = await verifyJWT(token, nameMap[role].secret);
        const jwtParsed = commonAuthCookieSchema.safeParse(jwtUnsafe);
        if (!jwtParsed.success) continue;

        req.auth = req.auth ?? {};
        // @ts-expect-error same shape as requireAuthToken
        req.auth[role] = { ...jwtParsed.data, role };
        identifyForSentry(jwtParsed.data.id, role);
        next();
        return;
      } catch {
        // Wrong secret for this role - try the next one.
      }
    }
  }

  res.status(401).json({ error: INVALID_SESSION_MSG });
};

export const requireAuthToken: (
  role: typeof authRoleEnum._type,
  shouldThrow?: boolean,
) => RequestHandler =
  (role, shouldThrow = true) =>
  async (req: Request, res: Response, next: NextFunction) => {
    const token = req.headers.authorization?.split(" ")?.[1];
    if (!token) {
      if (!shouldThrow) {
        next();
        return;
      }
      res.status(401).json({
        error: INVALID_SESSION_MSG,
      });
      return;
    }
    try {
      const jwtUnsafe = await verifyJWT(token, nameMap[role].secret);
      const jwtParsed = commonAuthCookieSchema.safeParse(jwtUnsafe);
      if (!jwtParsed.success) {
        throw new Error("JWT Shape misconfig from client");
      }

      req.auth = req.auth ?? {};
      // @ts-expect-error bicj
      req.auth[role] = { ...jwtParsed.data, role };
      identifyForSentry(jwtParsed.data.id, role);
      next();
      return;
    } catch (error) {
      debugLog("🚀 ~ error:", error);
      if (!shouldThrow) {
        next();
        return;
      }
      /**
       * A genuine session for a different role is a permissions problem, not a
       * session problem: 403, so the client does not sign that user out. Only
       * a missing, expired or forged token is 401.
       */
      if (await verifiesForAnotherRole(token, role)) {
        res.status(403).json({ error: FORBIDDEN_ROLE_MSG });
        return;
      }
      res.status(401).json({
        error: INVALID_SESSION_MSG,
      });
    }
  };

export const FORBIDDEN_ROLE_MSG = "You do not have access to this resource.";

async function verifiesForAnotherRole(
  token: string,
  required: typeof authRoleEnum._type,
): Promise<boolean> {
  for (const role of ["STUDENT", "PARTNER", "ADMIN"] as const) {
    if (role === required) continue;
    try {
      const payload = await verifyJWT(token, nameMap[role].secret);
      if (commonAuthCookieSchema.safeParse(payload).success) return true;
    } catch {
      // not this role
    }
  }
  return false;
}



