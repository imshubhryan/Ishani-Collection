import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";

const WORKER_PATH = path.resolve(__dirname, "./syncWorker.ts");
const DEFAULT_WORKER_TIMEOUT_MS = 60_000;
const MIN_WORKER_TIMEOUT_MS = 10_000;
const MAX_WORKER_TIMEOUT_MS = 90_000;

export function resolveWorkerStartupTimeoutMs(): number {
  const raw = Number(process.env.TEST_WORKER_STARTUP_TIMEOUT_MS);
  if (!Number.isFinite(raw) || raw <= 0) {
    return DEFAULT_WORKER_TIMEOUT_MS;
  }
  return Math.min(MAX_WORKER_TIMEOUT_MS, Math.max(MIN_WORKER_TIMEOUT_MS, Math.round(raw)));
}

export async function stopWorker(proc: ChildProcess | null): Promise<void> {
  if (!proc || proc.killed || proc.exitCode !== null) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      try {
        proc.kill("SIGKILL");
      } catch {
        // ignore if already exited
      }
      resolve();
    }, 4000);
    proc.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      proc.kill("SIGTERM");
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

export function startWorker(adapterKey: string): Promise<{
  proc: ChildProcess;
  port: number;
  startupMs: number;
}> {
  const timeoutMs = resolveWorkerStartupTimeoutMs();
  const startedAt = Date.now();

  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ["--import", "tsx", WORKER_PATH], {
      cwd: path.resolve(__dirname, "../../.."),
      env: {
        ...process.env,
        SOCKET_IO_ENABLED: "true",
        SOCKET_REDIS_ADAPTER_KEY: adapterKey,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    const cleanupAndReject = (err: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void stopWorker(proc).finally(() => reject(err));
    };

    const timer = setTimeout(() => {
      cleanupAndReject(
        new Error(
          `Worker start timeout after ${timeoutMs}ms. stdout: ${stdout.trim()} | stderr: ${stderr.trim()}`
        )
      );
    }, timeoutMs);

    proc.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
      const match = /READY:(\d+)/.exec(stdout);
      if (match && !settled) {
        settled = true;
        clearTimeout(timer);
        resolve({
          proc,
          port: Number(match[1]),
          startupMs: Date.now() - startedAt,
        });
      }
    });

    proc.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    proc.once("error", (err) => {
      cleanupAndReject(new Error(`Worker spawn error: ${err.message}`));
    });

    proc.once("exit", (code, signal) => {
      if (!settled) {
        cleanupAndReject(
          new Error(
            `Worker exited before READY (code=${String(code)}, signal=${String(signal)}). stderr: ${stderr.trim()}`
          )
        );
      }
    });
  });
}
