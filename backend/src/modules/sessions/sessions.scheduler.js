import { openDueSessions } from './sessions.service.js';

export function startSessionOpeningWorker(intervalMs = 5000) {
  let inFlight = null;
  let stopped = false;

  function tick() {
    if (stopped || inFlight) {
      return;
    }

    inFlight = openDueSessions()
      .catch((error) => {
        console.error('Automatic session opening failed:', error);
      })
      .finally(() => {
        inFlight = null;
      });
  }

  const timer = setInterval(tick, intervalMs);

  timer.unref();

  tick();

  return async function stop() {
    stopped = true;

    clearInterval(timer);

    await inFlight;
  };
}
