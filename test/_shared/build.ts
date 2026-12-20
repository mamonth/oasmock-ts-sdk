import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

export const repoRoot = resolve(__dirname, '../..');
export const distDir = join(repoRoot, 'dist');
export const ESM_ARTIFACT = join(distDir, 'oasmock-sdk.esm.js');
export const CJS_ARTIFACT = join(distDir, 'oasmock-sdk.cjs');
export const TYPES_ARTIFACT = join(distDir, 'index.d.ts');
export const CJS_TYPES_ARTIFACT = join(distDir, 'index.d.cts');
export const TYPE_SCRIPT = join(repoRoot, 'node_modules', '@typescript', 'native', 'bin', 'tsc');

export function runCommand(
  command: string,
  args: string[],
  cwd = repoRoot
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolvePromise, reject) => {
    execFile(command, args, { cwd }, (error, stdout, stderr) => {
      if (error) {
        reject(
          new Error(
            `Command '${command} ${args.join(' ')}' failed: ${error.message}\nstdout: ${stdout}\nstderr: ${stderr}`
          )
        );
        return;
      }
      resolvePromise({ stdout, stderr });
    });
  });
}

export async function buildPackage(): Promise<void> {
  await runCommand('npm', ['run', 'build']);
  const artifacts = [ESM_ARTIFACT, CJS_ARTIFACT, TYPES_ARTIFACT, CJS_TYPES_ARTIFACT];
  const missing = artifacts.filter((artifact) => !existsSync(artifact));
  if (missing.length > 0) {
    throw new Error(`Build did not produce expected artifacts: ${missing.join(', ')}`);
  }
}

function isPackedTarball(value: unknown): value is { filename: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'filename' in value &&
    typeof value.filename === 'string' &&
    value.filename.length > 0
  );
}

function tryParsePackedTarball(candidate: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(candidate);
    if (!Array.isArray(parsed)) return undefined;
    const [first] = parsed;
    return isPackedTarball(first) ? first.filename : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Extracts the first tarball filename from `npm pack --json` stdout.
 * npm 10 can still run the `prepare` lifecycle script during packing and
 * print its banner before the JSON payload, so the array start is located
 * instead of assuming stdout is pure JSON.
 */
export function parsePackedTarballFilename(stdout: string): string {
  for (const match of stdout.matchAll(/\[\s*\{/g)) {
    const filename = tryParsePackedTarball(stdout.slice(match.index ?? 0));
    if (filename) return filename;
  }
  throw new Error(`npm pack did not report a tarball filename. stdout: ${stdout}`);
}
