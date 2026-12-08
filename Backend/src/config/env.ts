import fs from "node:fs";
import path from "node:path";

const envFilePath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envFilePath)) {
  process.loadEnvFile(envFilePath);
}

export interface EnvConfig {
  PORT: number;
  MONGO_URI: string;
  NODE_ENV: string;
}

const parsePort = (rawPort: string | undefined, fallback: number): number => {
  if (!rawPort) {
    return fallback;
  }
  const parsed = Number(rawPort);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65535) {
    return fallback;
  }
  return parsed;
};

export const env: EnvConfig = {
  PORT: parsePort(process.env.PORT, 5000),
  MONGO_URI: process.env.MONGO_URI ?? "",
  NODE_ENV: process.env.NODE_ENV ?? "development",
};
