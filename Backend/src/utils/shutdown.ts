export interface ShutdownDeps {
  closeHttp: () => Promise<void>;
  closeSocket: () => Promise<void>;
  closeDb: () => Promise<void>;
  onExit?: (code: number) => void;
  timeoutMs?: number;
  beforeShutdown?: () => void;
}

export const createGracefulShutdown = (deps: ShutdownDeps) => {
  const timeoutMs = deps.timeoutMs ?? 10_000;
  const onExit = deps.onExit ?? ((code: number) => process.exit(code));
  let activeShutdown: Promise<void> | null = null;

  return (signal: string): Promise<void> => {
    if (activeShutdown) {
      return activeShutdown;
    }

    activeShutdown = (async () => {
      deps.beforeShutdown?.();
      let hadError = false;

      const forceTimer = setTimeout(() => {
        console.error(`[shutdown:${signal}] Force exiting after ${timeoutMs}ms timeout.`);
        onExit(1);
      }, timeoutMs);
      forceTimer.unref();

      const steps: Array<{ name: string; run: () => Promise<void> }> = [
        { name: "http", run: deps.closeHttp },
        { name: "socket", run: deps.closeSocket },
        { name: "db", run: deps.closeDb },
      ];

      for (const step of steps) {
        try {
          await step.run();
        } catch (err) {
          hadError = true;
          console.error(`[shutdown:${signal}] Error closing ${step.name}:`, {
            message: err instanceof Error ? err.message : String(err),
          });
        }
      }

      clearTimeout(forceTimer);
      onExit(hadError ? 1 : 0);
    })();

    return activeShutdown;
  };
};
