import { useCallback, useEffect, useRef, useState } from "react";

export type AutosaveStatus = "idle" | "dirty" | "saving" | "saved" | "error";

export interface AutosaveControllerOptions<T> {
  scopeKey?: string;
  value: T;
  isDirty: boolean;
  isValid: boolean;
  delayMs?: number;
  onSave: (snapshot: T) => Promise<void>;
}

export interface AutosaveControllerState {
  status: AutosaveStatus;
  errorMessage: string | null;
  retry: () => void;
  markSaved: () => void;
  reset: () => void;
}

function serializeDraftValue(value: unknown): string {
  try {
    return JSON.stringify(value) ?? "";
  } catch {
    return String(value);
  }
}

export function useAutosaveDraft<T>({
  scopeKey = "",
  value,
  isDirty,
  isValid,
  delayMs = 1200,
  onSave,
}: AutosaveControllerOptions<T>): AutosaveControllerState {
  const [status, setStatus] = useState<AutosaveStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const contentKey = serializeDraftValue(value);

  const seqRef = useRef(0);
  const inFlightRef = useRef(false);
  const queuedRef = useRef(false);
  const latestScopeRef = useRef(scopeKey);
  const latestValueRef = useRef(value);
  const latestContentKeyRef = useRef(contentKey);
  const latestDirtyRef = useRef(isDirty);
  const latestValidRef = useRef(isValid);
  const lastFailedKeyRef = useRef<string | null>(null);
  const onSaveRef = useRef(onSave);

  latestScopeRef.current = scopeKey;
  latestValueRef.current = value;
  latestContentKeyRef.current = contentKey;
  latestDirtyRef.current = isDirty;
  latestValidRef.current = isValid;
  onSaveRef.current = onSave;

  const reset = useCallback(() => {
    seqRef.current += 1;
    queuedRef.current = false;
    lastFailedKeyRef.current = null;
    setStatus("idle");
    setErrorMessage(null);
  }, []);

  useEffect(() => {
    reset();
  }, [scopeKey, reset]);

  const runSave = useCallback(async (): Promise<void> => {
    if (!latestDirtyRef.current || !latestValidRef.current) {
      return;
    }
    if (inFlightRef.current) {
      queuedRef.current = true;
      return;
    }

    inFlightRef.current = true;
    queuedRef.current = false;
    const mySeq = ++seqRef.current;
    const myScope = latestScopeRef.current;
    const attemptedSnapshot = latestValueRef.current;
    const attemptedKey = latestContentKeyRef.current;

    lastFailedKeyRef.current = null;
    setStatus("saving");
    setErrorMessage(null);

    try {
      await onSaveRef.current(attemptedSnapshot);
      if (seqRef.current === mySeq && latestScopeRef.current === myScope) {
        if (latestContentKeyRef.current === attemptedKey) {
          setStatus("saved");
        } else {
          setStatus("dirty");
          queuedRef.current = true;
        }
      }
    } catch (err) {
      if (seqRef.current === mySeq && latestScopeRef.current === myScope) {
        lastFailedKeyRef.current = attemptedKey;
        setStatus("error");
        setErrorMessage(
          err instanceof Error ? err.message : "Autosave failed."
        );
      }
    } finally {
      inFlightRef.current = false;
      if (
        queuedRef.current &&
        latestScopeRef.current === myScope &&
        latestDirtyRef.current &&
        latestValidRef.current &&
        lastFailedKeyRef.current !== latestContentKeyRef.current
      ) {
        void runSave();
      }
    }
  }, []);

  useEffect(() => {
    if (!isDirty) {
      lastFailedKeyRef.current = null;
      setStatus((prev) => (prev === "dirty" || prev === "error" ? "idle" : prev));
      return;
    }

    // Do not wipe out an error state or auto-retry for the exact same failed content
    if (lastFailedKeyRef.current === contentKey) {
      return;
    }

    lastFailedKeyRef.current = null;
    setStatus((prev) => (prev === "saving" ? prev : "dirty"));
    if (!isValid) {
      return;
    }

    const timer = window.setTimeout(() => {
      void runSave();
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [contentKey, isDirty, isValid, delayMs, runSave]);

  useEffect(() => {
    if (!isDirty && status !== "saving") {
      return;
    }
    const handleBeforeUnload = (e: BeforeUnloadEvent): void => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [isDirty, status]);

  const markSaved = useCallback(() => {
    seqRef.current += 1;
    queuedRef.current = false;
    lastFailedKeyRef.current = null;
    setStatus("saved");
    setErrorMessage(null);
  }, []);

  const retry = useCallback(() => {
    lastFailedKeyRef.current = null;
    void runSave();
  }, [runSave]);

  return { status, errorMessage, retry, markSaved, reset };
}
