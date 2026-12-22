import { useCallback, useEffect, useRef } from "react";

export function createThrottle<Args extends unknown[]>(
  fn: (...args: Args) => void,
  intervalMs = 200
): ((...args: Args) => void) & { cancel: () => void } {
  let lastRun = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const throttled = (...args: Args): void => {
    const now = Date.now();
    const remaining = intervalMs - (now - lastRun);
    if (remaining <= 0) {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      lastRun = now;
      fn(...args);
    } else if (!timer) {
      timer = setTimeout(() => {
        lastRun = Date.now();
        timer = null;
        fn(...args);
      }, remaining);
    }
  };

  throttled.cancel = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };

  return throttled;
}

export function useThrottledCallback<Args extends unknown[]>(
  fn: (...args: Args) => void,
  intervalMs = 200
): (...args: Args) => void {
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const throttledRef = useRef<ReturnType<typeof createThrottle<Args>> | null>(null);

  useEffect(() => {
    const t = createThrottle<Args>((...args) => {
      fnRef.current(...args);
    }, intervalMs);
    throttledRef.current = t;
    return () => {
      t.cancel();
    };
  }, [intervalMs]);

  return useCallback((...args: Args) => {
    throttledRef.current?.(...args);
  }, []);
}
