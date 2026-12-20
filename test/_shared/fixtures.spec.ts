/*
Scenario: Managing spawned OASMock server process lifecycles
Given child process exit events, timers, and signals
When child process termination helpers run
Then grace timers are cleared, SIGKILL escalates when needed, and processes exit
*/

import { type ChildProcess, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChildExitTracker, stopChildProcess } from './fixtures';

class FakeChildProcess extends EventEmitter {
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  pid = 1234;
  readonly signals: Array<NodeJS.Signals | number | undefined> = [];

  kill(signal?: NodeJS.Signals | number): boolean {
    this.signals.push(signal);
    return true;
  }
}

function asChildProcess(child: FakeChildProcess): ChildProcess {
  return child as unknown as ChildProcess;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('child process termination', () => {
  /*
  Scenario: Stopping a child that exits within the grace period
  Given a running child process that exits after SIGTERM
  When stopChildProcess runs
  Then only SIGTERM is sent and the grace timer is cleared
  */
  it('should clear the grace timer when the child exits during grace', async () => {
    vi.useFakeTimers();
    const child = new FakeChildProcess();
    const tracker = createChildExitTracker(asChildProcess(child));

    const stopping = stopChildProcess(asChildProcess(child), tracker, 2000);
    expect(child.signals).toEqual(['SIGTERM']);

    child.exitCode = 0;
    child.emit('exit', 0, null);
    await stopping;

    expect(child.signals).toEqual(['SIGTERM']);
    expect(tracker.hasExited()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    tracker.dispose();
  });

  /*
  Scenario: Escalating to SIGKILL after the grace period
  Given a child process that ignores SIGTERM
  When the grace period elapses
  Then SIGKILL is sent and the helper resolves once the process reports exit
  */
  it('should send SIGKILL when the child is still running past grace', async () => {
    vi.useFakeTimers();
    const child = new FakeChildProcess();
    const tracker = createChildExitTracker(asChildProcess(child));

    const stopping = stopChildProcess(asChildProcess(child), tracker, 2000);
    await vi.advanceTimersByTimeAsync(1999);
    expect(child.signals).toEqual(['SIGTERM']);

    await vi.advanceTimersByTimeAsync(1);
    expect(child.signals).toEqual(['SIGTERM', 'SIGKILL']);

    child.signalCode = 'SIGKILL';
    child.emit('exit', null, 'SIGKILL');
    await stopping;

    expect(vi.getTimerCount()).toBe(0);
    tracker.dispose();
  });

  /*
  Scenario: Returning immediately when a child already exited
  Given a process whose exit was already recorded
  When stopChildProcess runs
  Then no signal is sent
  */
  it('should do nothing when the child already exited', async () => {
    const child = new FakeChildProcess();
    child.exitCode = 0;
    const tracker = createChildExitTracker(asChildProcess(child));

    await stopChildProcess(asChildProcess(child), tracker, 2000);

    expect(child.signals).toEqual([]);
    tracker.dispose();
  });

  /*
  Scenario: Terminating a real child that ignores SIGTERM
  Given a spawned Node process that ignores SIGTERM
  When stopChildProcess runs with a short grace period
  Then the process is terminated by SIGKILL without leaking
  */
  it('should terminate a real child that ignores SIGTERM', async () => {
    const child = spawn(
      process.execPath,
      ['-e', "process.on('SIGTERM', () => {}); console.log('ready'); setInterval(() => {}, 1000);"],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );
    const tracker = createChildExitTracker(child);

    try {
      await new Promise<void>((resolve, reject) => {
        let output = '';
        child.stdout?.on('data', (data: Buffer) => {
          output += data.toString();
          if (output.includes('ready')) resolve();
        });
        child.once('error', reject);
      });

      await stopChildProcess(child, tracker, 500);

      expect(tracker.hasExited()).toBe(true);
      expect(child.signalCode).toBe('SIGKILL');
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
      }
      tracker.dispose();
    }
  });
});
