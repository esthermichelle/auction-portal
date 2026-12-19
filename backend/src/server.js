import { app } from './app.js';
import { env } from './config/env.js';
import { pool, verifyDatabaseConnection } from './db/pool.js';
import { createJobRunner } from './jobs/jobRunner.js';
import { jobTasks } from './jobs/jobs.tasks.js';
import { attachRealtime } from './realtime/realtime.server.js';

let server;
let jobRunner;
let realtime;
let isShuttingDown = false;

async function shutdown(reason, exitCode = 0) {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  console.log(`Shutting down server (${reason})...`);

  // Force-exit if open connections stall shutdown, without keeping Node alive
  // once HTTP and DB cleanup finish early.
  const forceExitTimer = setTimeout(() => {
    console.error('Forced shutdown after timeout.');
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  try {
    // Let a running job pass finish before the pool closes under it.
    if (jobRunner) {
      await jobRunner.stop();
    }
    // Upgraded WebSocket connections are not closed by server.close().
    if (realtime) {
      await realtime.close();
    }
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((err) => {
          if (err) {
            reject(err);
            return;
          }
          resolve();
        });
      });
    }
    // Stop headless Chrome (release-pass PDFs) if it was started.
    await app.locals.pdfRenderer?.close();
    await pool.end();
    clearTimeout(forceExitTimer);
    process.exit(exitCode);
  } catch (err) {
    console.error('Error during shutdown:', err);
    process.exit(1);
  }
}

process.on('SIGINT', () => {
  void shutdown('SIGINT', 0);
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM', 0);
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
  void shutdown('unhandledRejection', 1);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err);
  void shutdown('uncaughtException', 1);
});

async function start() {
  await verifyDatabaseConnection();
  console.log('PostgreSQL connection pool verified.');

  server = app.listen(env.port, () => {
    console.log(`Server listening on port ${env.port} (${env.nodeEnv})`);
  });

  realtime = attachRealtime(server, { config: env });

  if (env.jobsEnabled) {
    jobRunner = createJobRunner({
      tasks: jobTasks,
      intervalMs: env.jobsIntervalSeconds * 1000,
      context: { config: env },
    });
    jobRunner.start();
    console.log(
      `Background jobs running every ${env.jobsIntervalSeconds}s (JOBS_ENABLED=false to turn off).`,
    );
  }

  server.on('error', (err) => {
    console.error('HTTP server error:', err);
    void shutdown('serverError', 1);
  });
}

try {
  await start();
} catch (err) {
  console.error('Failed to start server:', err);
  try {
    await pool.end();
  } catch (poolErr) {
    console.error('Failed to close PostgreSQL pool:', poolErr);
  }
  process.exit(1);
}
