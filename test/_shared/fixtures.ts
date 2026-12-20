import { type ChildProcess, spawn } from 'node:child_process';
import { access, constants } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_TIMEOUTS, TEST_CONSTANTS } from './constants';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

export interface OASMockServer {
  baseUrl: string;
  process: ChildProcess;
  stop: () => Promise<void>;
}

export interface ChildExitTracker {
  hasExited(): boolean;
  waitForExit(): Promise<void>;
  dispose(): void;
}

/**
 * Tracks a child process lifecycle through exit/close events instead of the
 * unreliable `killed` flag, which becomes true as soon as a signal is sent.
 */
export function createChildExitTracker(child: ChildProcess): ChildExitTracker {
  let exited = child.exitCode !== null || child.signalCode !== null;
  let resolveExit: (() => void) | undefined;
  const exitPromise = new Promise<void>((resolve) => {
    resolveExit = resolve;
  });

  const markExited = () => {
    exited = true;
    resolveExit?.();
    resolveExit = undefined;
  };

  if (!exited) {
    child.once('exit', markExited);
    child.once('close', markExited);
  }

  return {
    hasExited: () => exited,
    waitForExit: () => (exited ? Promise.resolve() : exitPromise),
    dispose: () => {
      child.removeListener('exit', markExited);
      child.removeListener('close', markExited);
    },
  };
}

async function waitForExitWithTimeout(
  exitPromise: Promise<void>,
  timeoutMs: number
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (exited: boolean) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      resolve(exited);
    };
    timer = setTimeout(() => finish(false), timeoutMs);
    void exitPromise.then(() => finish(true));
  });
}

function signalChild(child: ChildProcess, signal: NodeJS.Signals): void {
  try {
    child.kill(signal);
  } catch {
    // The child may exit between the state check and signal delivery.
  }
}

/**
 * Stops a child gracefully with SIGTERM, escalating to SIGKILL when it is still
 * running after the grace period. Resolves after exit or after SIGKILL delivery.
 */
export async function stopChildProcess(
  child: ChildProcess,
  tracker: ChildExitTracker,
  graceMs: number
): Promise<void> {
  if (tracker.hasExited()) return;

  const exitPromise = tracker.waitForExit();
  signalChild(child, 'SIGTERM');
  if (await waitForExitWithTimeout(exitPromise, graceMs)) return;
  if (tracker.hasExited()) return;

  signalChild(child, 'SIGKILL');
  await waitForExitWithTimeout(exitPromise, graceMs);
}

async function getBinaryPath(): Promise<string> {
  const binaryPath = join(__dirname, '../../node_modules/oasmock/bin/oasmock');

  try {
    await access(binaryPath, constants.X_OK);
    return binaryPath;
  } catch {
    const platform = process.platform === 'win32' ? 'windows' : process.platform;
    const arch = process.arch === 'x64' ? 'amd64' : process.arch;
    const platformBinary = join(
      __dirname,
      `../../node_modules/oasmock/bin/oasmock-${platform}-${arch}`
    );

    try {
      await access(platformBinary, constants.F_OK);
      return platformBinary;
    } catch {
      throw new Error(
        `OASMock binary not found or not executable. Tried:
        - ${binaryPath}
        - ${platformBinary}
        Ensure oasmock package is installed and binary has execute permissions.`
      );
    }
  }
}

export function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.unref();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      probe.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(port);
      });
    });
  });
}

export async function startOASMockServer(
  options: { port?: number; apiSpec?: string; prefix?: string } = {}
): Promise<OASMockServer> {
  const port = options.port ?? (await getFreePort());
  const apiSpec = options.apiSpec ?? TEST_CONSTANTS.API_SPEC_PATH;
  const binaryPath = await getBinaryPath();

  if (process.env.CI) {
    console.log(`Starting OASMock server from: ${binaryPath}`);
  }

  const args = [
    TEST_CONSTANTS.OASMOCK_CLI_SUBCOMMAND,
    TEST_CONSTANTS.OASMOCK_CLI_FLAGS.FROM,
    apiSpec,
    ...(options.prefix !== undefined
      ? [TEST_CONSTANTS.OASMOCK_CLI_FLAGS.PREFIX, options.prefix]
      : []),
    TEST_CONSTANTS.OASMOCK_CLI_FLAGS.PORT,
    port.toString(),
    TEST_CONSTANTS.OASMOCK_CLI_FLAGS.VERBOSE,
  ];

  const childProcess = spawn(binaryPath, args, {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const exitTracker = createChildExitTracker(childProcess);

  let stdout = '';
  let stderr = '';

  childProcess.stdout?.on('data', (data) => {
    stdout += data.toString();
    if (process.env.CI) {
      console.log(`[OASMock stdout] ${data.toString().trim()}`);
    }
  });

  childProcess.stderr?.on('data', (data) => {
    stderr += data.toString();
    if (process.env.CI) {
      console.error(`[OASMock stderr] ${data.toString().trim()}`);
    }
  });

  // Wait for server to be ready (check for listening message)
  return new Promise((resolve, reject) => {
    let settled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      if (timeout !== undefined) {
        clearTimeout(timeout);
        timeout = undefined;
      }
      childProcess.stdout?.removeAllListeners();
      childProcess.stderr?.removeAllListeners();
      childProcess.removeListener('error', handleError);
      childProcess.removeListener('exit', handleExit);
    };

    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (childProcess.pid === undefined) {
        exitTracker.dispose();
        reject(error);
        return;
      }
      void stopChildProcess(childProcess, exitTracker, DEFAULT_TIMEOUTS.SERVER_TERM_GRACE).then(
        () => {
          exitTracker.dispose();
          reject(error);
        }
      );
    };

    function handleError(error: Error): void {
      fail(error);
    }

    function handleExit(code: number | null): void {
      fail(new Error(`Server exited with code ${code}. stdout: ${stdout}, stderr: ${stderr}`));
    }

    const readyListener = (data: Buffer) => {
      if (settled) return;
      const output = data.toString();
      if (!output.includes('Mock server started')) return;
      settled = true;
      cleanup();
      resolve({
        baseUrl: `http://localhost:${port}`,
        process: childProcess,
        stop: async () => {
          await stopChildProcess(childProcess, exitTracker, DEFAULT_TIMEOUTS.SERVER_TERM_GRACE);
          exitTracker.dispose();
        },
      });
    };

    timeout = setTimeout(() => {
      fail(new Error(`Server startup timeout. stdout: ${stdout}, stderr: ${stderr}`));
    }, DEFAULT_TIMEOUTS.SERVER_START);

    childProcess.stdout?.on('data', readyListener);
    childProcess.stderr?.on('data', readyListener);
    childProcess.on('error', handleError);
    childProcess.on('exit', handleExit);
  });
}
