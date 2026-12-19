import { afterEach, describe, expect, it, vi } from 'vitest';
import { createJobRunner } from '../../src/jobs/jobRunner.js';

function silentLogger() {
  return { log: vi.fn(), error: vi.fn() };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('createJobRunner', () => {
  it('runs every task in order and passes the context plus logger', async () => {
    const calls = [];
    const logger = silentLogger();
    const runner = createJobRunner({
      intervalMs: 1000,
      logger,
      context: { config: { flag: 1 } },
      tasks: [
        {
          name: 'a',
          run: async (ctx) => (
            calls.push(['a', ctx.config.flag]),
            { processed: 1 }
          ),
        },
        {
          name: 'b',
          run: async (ctx) => (
            calls.push(['b', ctx.logger === logger]),
            { processed: 0 }
          ),
        },
      ],
    });

    const results = await runner.runOnce();

    expect(calls).toEqual([
      ['a', 1],
      ['b', true],
    ]);
    expect(results).toEqual({ a: { processed: 1 }, b: { processed: 0 } });
  });

  it('logs a failing task and still runs the tasks after it', async () => {
    const logger = silentLogger();
    const after = vi.fn(async () => ({ processed: 2 }));
    const runner = createJobRunner({
      intervalMs: 1000,
      logger,
      tasks: [
        {
          name: 'boom',
          run: async () => {
            throw new Error('db down');
          },
        },
        { name: 'after', run: after },
      ],
    });

    const results = await runner.runOnce();

    expect(results.boom).toEqual({ error: 'db down' });
    expect(results.after).toEqual({ processed: 2 });
    expect(after).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(
      '[jobs] boom failed:',
      expect.any(Error),
    );
  });

  it('runs a pass at start, then one per interval, never overlapping', async () => {
    vi.useFakeTimers();
    let active = 0;
    let maxActive = 0;
    const run = vi.fn(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      // A pass that takes longer than the interval.
      await new Promise((resolve) => setTimeout(resolve, 2500));
      active -= 1;
      return { processed: 0 };
    });
    const runner = createJobRunner({
      intervalMs: 1000,
      logger: silentLogger(),
      tasks: [{ name: 'slow', run }],
    });

    runner.start();
    runner.start(); // second start is a no-op
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);

    // First pass ends at 2500ms, next pass starts 1000ms after that.
    await vi.advanceTimersByTimeAsync(3000);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(600);
    expect(run).toHaveBeenCalledTimes(2);
    expect(maxActive).toBe(1);

    const stopped = runner.stop();
    await vi.advanceTimersByTimeAsync(5000);
    await stopped;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('stop() waits for the pass in progress before resolving', async () => {
    vi.useFakeTimers();
    let finished = false;
    const runner = createJobRunner({
      intervalMs: 1000,
      logger: silentLogger(),
      tasks: [
        {
          name: 'slow',
          run: async () => {
            await new Promise((resolve) => setTimeout(resolve, 500));
            finished = true;
            return { processed: 0 };
          },
        },
      ],
    });

    runner.start();
    await vi.advanceTimersByTimeAsync(0);
    let stopResolved = false;
    const stopped = (async () => {
      await runner.stop();
      stopResolved = true;
    })();
    await vi.advanceTimersByTimeAsync(100);
    expect(stopResolved).toBe(false);

    await vi.advanceTimersByTimeAsync(500);
    await stopped;
    expect(finished).toBe(true);
    expect(stopResolved).toBe(true);
  });

  it('logs only tasks that did something', async () => {
    vi.useFakeTimers();
    const logger = silentLogger();
    const runner = createJobRunner({
      intervalMs: 1000,
      logger,
      tasks: [
        {
          name: 'idle',
          run: async () => ({ processed: 0, skipped: 0, failed: 0 }),
        },
        {
          name: 'busy',
          run: async () => ({ processed: 3, skipped: 1, failed: 0 }),
        },
      ],
    });

    runner.start();
    await vi.advanceTimersByTimeAsync(0);
    await runner.stop();

    expect(logger.log).toHaveBeenCalledTimes(1);
    expect(logger.log).toHaveBeenCalledWith(
      '[jobs] busy: {"processed":3,"skipped":1,"failed":0}',
    );
  });
});
