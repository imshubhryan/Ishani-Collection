import type { Request, Response } from "express";
import mongoose from "mongoose";
import { getRedisCommandClient, getRedisStatus } from "../config/redis";
import type { HealthResponse } from "../types/common";

export const getHealth = (
  _req: Request,
  res: Response<HealthResponse>
): void => {
  res.status(200).json({ status: "ok" });
};

export const getReadiness = async (_req: Request, res: Response): Promise<void> => {
  const dbReady = mongoose.connection.readyState === 1;
  const redis = getRedisStatus();
  const redisReady =
    !redis.configured ||
    redis.adapterAttached ||
    Boolean(await getRedisCommandClient());
  const ready = dbReady && redisReady;

  res.status(ready ? 200 : 503).json({
    status: ready ? "ready" : "not_ready",
    database: dbReady ? "connected" : "disconnected",
    redis: {
      configured: redis.configured,
      ready: redisReady,
      adapterAttached: redis.adapterAttached,
      pubStatus: redis.pubStatus,
      subStatus: redis.subStatus,
    },
  });
};
