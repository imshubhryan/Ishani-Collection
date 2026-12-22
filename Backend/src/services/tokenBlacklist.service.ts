import { getRedisCommandClient } from "../config/redis";
import type { AccessTokenPayload } from "../types/auth.types";
import { AppError } from "../types/common";
import { tokenService } from "./token.service";

export const REVOKED_JTI_KEY_PREFIX = "auth:revoked:";
export const USER_REVOKED_KEY_PREFIX = "auth:user-revoked:";

let forceRedisUnavailableForTests = false;

export const setRedisUnavailableForTests = (unavailable: boolean): void => {
  forceRedisUnavailableForTests = unavailable;
};

const getActiveRedisOrThrow = async () => {
  if (forceRedisUnavailableForTests) {
    throw new AppError(
      503,
      "Authentication service temporarily unavailable",
      "AUTH_SERVICE_UNAVAILABLE"
    );
  }
  const redis = await getRedisCommandClient();
  if (!redis) {
    throw new AppError(
      503,
      "Authentication service temporarily unavailable",
      "AUTH_SERVICE_UNAVAILABLE"
    );
  }
  return redis;
};

export const buildRevokedJtiKey = (jti: string): string =>
  `${REVOKED_JTI_KEY_PREFIX}${jti}`;

export const buildUserRevokedKey = (userId: string): string =>
  `${USER_REVOKED_KEY_PREFIX}${userId}`;

export const tokenBlacklistService = {
  /**
   * Blacklists a single access token by its `jti` with TTL equal to its remaining lifetime.
   * Never stores raw JWTs and never creates permanent entries.
   */
  async revokeAccessToken(payload: Pick<AccessTokenPayload, "jti" | "exp">): Promise<void> {
    if (!payload.jti) {
      return;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const remainingSec =
      typeof payload.exp === "number"
        ? payload.exp - nowSec
        : tokenService.getAccessTokenMaxAgeSeconds();

    if (remainingSec <= 0) {
      // Token is already expired; no need to store a blacklist entry.
      return;
    }

    const redis = await getActiveRedisOrThrow();
    try {
      await redis.set(buildRevokedJtiKey(payload.jti), "1", "EX", remainingSec);
    } catch {
      throw new AppError(
        503,
        "Authentication service temporarily unavailable",
        "AUTH_SERVICE_UNAVAILABLE"
      );
    }
  },

  /**
   * Revokes all currently issued access tokens for a user across all devices
   * by recording a user-level revocation timestamp with max access-token TTL.
   */
  async revokeAllUserAccessTokens(userId: string): Promise<void> {
    const redis = await getActiveRedisOrThrow();
    const ttlSeconds = tokenService.getAccessTokenMaxAgeSeconds();
    const revokedAtMs = String(Date.now());
    try {
      await redis.set(buildUserRevokedKey(userId), revokedAtMs, "EX", ttlSeconds);
    } catch {
      throw new AppError(
        503,
        "Authentication service temporarily unavailable",
        "AUTH_SERVICE_UNAVAILABLE"
      );
    }
  },

  /**
   * Checks whether an access token has been revoked individually (by `jti`)
   * or via user-wide `logout-all` (`auth:user-revoked:<userId>`).
   * Fails closed (HTTP 503) if Redis is unavailable.
   */
  async isAccessTokenRevoked(payload: AccessTokenPayload): Promise<boolean> {
    const redis = await getActiveRedisOrThrow();
    const keys = [buildUserRevokedKey(payload.sub)];
    if (payload.jti) {
      keys.push(buildRevokedJtiKey(payload.jti));
    }

    let values: Array<string | null>;
    try {
      values = await redis.mget(...keys);
    } catch {
      throw new AppError(
        503,
        "Authentication service temporarily unavailable",
        "AUTH_SERVICE_UNAVAILABLE"
      );
    }

    const [userRevokedRaw, jtiRevoked] = values;
    if (payload.jti && jtiRevoked !== null && jtiRevoked !== undefined) {
      return true;
    }

    if (userRevokedRaw !== null) {
      const revokedAtMs = Number(userRevokedRaw);
      if (Number.isFinite(revokedAtMs)) {
        const issuedAtMs =
          typeof payload.iatMs === "number"
            ? payload.iatMs
            : typeof payload.iat === "number"
              ? payload.iat * 1000
              : 0;
        if (issuedAtMs <= revokedAtMs) {
          return true;
        }
      }
    }

    return false;
  },
};
