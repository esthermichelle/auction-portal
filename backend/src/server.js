import { app } from './app.js';
import { env } from './config/env.js';
import { pool, verifyDatabaseConnection } from './db/pool.js';

import { startSessionOpeningWorker } from './modules/sessions/sessions.scheduler.js';

let server;
let stopOpeningWorker;
let isShuttingDown = false;

async function shutdown(reason, exitCode = 0) {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;

  console.log(`Shutting down server (${reason})...`);

  // Force-exit if open connections stall shutdown.
  const forceExitTimer = setTimeout(() => {
    console.error('Forced shutdown after timeout.');
    process.exit(1);
  }, 10_000);

  forceExitTimer.unref();

  try {
    // Stop the scheduler and wait for its current operation.
    if (stopOpeningWorker) {
      await stopOpeningWorker();
    }

    // Stop accepting HTTP connections.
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

    // Close database connections.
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

  if (isShuttingDown) {
    return;
  }

  server = app.listen(env.port, () => {
    console.log(`Server listening on port ${env.port} (${env.nodeEnv})`);

    // Do not run background jobs during tests.
    if (env.nodeEnv !== 'test' && !isShuttingDown) {
      stopOpeningWorker = startSessionOpeningWorker();

      console.log('Automatic session opening worker started.');
    }
  });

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
    if (stopOpeningWorker) {
      await stopOpeningWorker();
    }

    await pool.end();
  } catch (poolErr) {
    console.error('Failed to close PostgreSQL pool:', poolErr);
  }

  process.exit(1);
}
