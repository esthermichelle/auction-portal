import { useEffect, useRef } from 'react';

export function usePolling(callback, { intervalMs = 10000, enabled = true } = {}) {
  const callbackRef = useRef(callback);
  const inFlightRef = useRef(false);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!enabled || intervalMs <= 0) return undefined;

    let timerId = null;
    let disposed = false;
    let activeController = null;

    function clearTimer() {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    }

    function scheduleNext() {
      clearTimer();
      if (!disposed && !document.hidden) {
        timerId = window.setTimeout(runTick, intervalMs);
      }
    }

    async function runTick() {
      if (disposed || document.hidden || inFlightRef.current) return;
      inFlightRef.current = true;
      activeController = new AbortController();
      try {
        await callbackRef.current({ signal: activeController.signal });
      } catch (error) {
        if (error?.name !== 'AbortError') {
          // Consumers own request error state; polling must not leak rejections.
        }
      } finally {
        inFlightRef.current = false;
        activeController = null;
        scheduleNext();
      }
    }

    function handleVisibilityChange() {
      if (document.hidden) {
        clearTimer();
        activeController?.abort();
      } else {
        void runTick();
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    scheduleNext();

    return () => {
      disposed = true;
      clearTimer();
      activeController?.abort();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [enabled, intervalMs]);
}
