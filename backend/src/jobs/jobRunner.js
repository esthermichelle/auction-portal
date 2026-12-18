/**
 * Minimal in-process scheduler for the Phase 7 SYSTEM jobs (no extra
 * dependency). Runs every task in order once per pass, then waits
 * `intervalMs` before the next pass, so passes never overlap. A failing task
 * is logged and the remaining tasks still run.
 *
 * Safe with several Node instances: every service locks and re-checks its
 * rows, so two runners racing on the same row produce one change.
 */
export function createJobRunner({
  tasks,
  intervalMs,
  context = {},
  logger = console,
}) {
  let timer = null;
  let inFlight = null;
  let running = false;

  async function runOnce() {
    const results = {};
    for (const task of tasks) {
      try {
        results[task.name] = await task.run({ ...context, logger });
      } catch (err) {
        results[task.name] = { error: err.message };
        logger.error(`[jobs] ${task.name} failed:`, err);
      }
    }
    return results;
  }

  function logActivity(results) {
    for (const [name, result] of Object.entries(results)) {
      const { processed = 0, failed = 0 } = result;
      if (processed > 0 || failed > 0) {
        logger.log(`[jobs] ${name}: ${JSON.stringify(result)}`);
      }
    }
  }

  function scheduleNext(delayMs) {
    if (!running) return;
    timer = setTimeout(async () => {
      inFlight = runOnce();
      logActivity(await inFlight);
      inFlight = null;
      scheduleNext(intervalMs);
    }, delayMs);
  }

  return {
    runOnce,
    start() {
      if (running) return;
      running = true;
      scheduleNext(0);
    },
    // Stops scheduling and waits for a pass already in progress to finish,
    // so shutdown never closes the DB pool under a running transaction.
    async stop() {
      running = false;
      clearTimeout(timer);
      if (inFlight) await inFlight;
    },
  };
}
