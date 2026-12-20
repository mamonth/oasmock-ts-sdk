/*
Scenario: Extracting packed tarball filenames from npm pack JSON output
Given npm pack stdout with or without lifecycle banner noise
When parsePackedTarballFilename processes the output
Then it returns the first reported tarball filename or rejects unusable output
*/

import { describe, expect, it } from 'vitest';
import { parsePackedTarballFilename } from './build';

const TARBALL_FILENAME = 'oasmock-sdk-2.0.0.tgz';
const CLEAN_OUTPUT = JSON.stringify([{ filename: TARBALL_FILENAME, files: ['dist/index.js'] }]);
const LIFECYCLE_OUTPUT = `\u001b[?25h@hey-api/openapi-ts
> oasmock-sdk@2.0.0 prepare
> openapi-ts
[INFO] generating
${CLEAN_OUTPUT}`;

describe('parsePackedTarballFilename', () => {
  /*
  Scenario: Parsing clean npm pack JSON output
  Given npm pack wrote a JSON array without lifecycle output
  When parsePackedTarballFilename parses it
  Then it returns the tarball filename
  */
  it.each([
    ['clean JSON', CLEAN_OUTPUT],
    ['lifecycle banner', LIFECYCLE_OUTPUT],
  ])('should parse %s output', (_label, stdout) => {
    expect(parsePackedTarballFilename(stdout)).toBe(TARBALL_FILENAME);
  });

  /*
  Scenario: Rejecting npm pack output without a tarball filename
  Given npm pack stdout has no JSON array containing a filename
  When parsePackedTarballFilename parses it
  Then it throws a descriptive error
  */
  it.each([
    ['plain text', 'npm pack produced no json'],
    ['empty array', '[]'],
    ['missing filename', '[{"files":["dist/index.js"]}]'],
    ['malformed json', '[{"filename":"oasmock-sdk-2.0.0.tgz"'],
  ])('should reject %s output', (_label, stdout) => {
    expect(() => parsePackedTarballFilename(stdout)).toThrow(
      'npm pack did not report a tarball filename'
    );
  });
});
