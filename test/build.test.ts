/*
Scenario: Published build artifacts are consumable through both ESM and CJS entry points
Given the integration global setup freshly built the package artifacts
When the package is loaded with ESM import() and with CJS require()
Then both module systems expose functional MockSDK and MockSDKRequest exports
*/

import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CJS_ARTIFACT,
  CJS_TYPES_ARTIFACT,
  ESM_ARTIFACT,
  parsePackedTarballFilename,
  runCommand,
  TYPE_SCRIPT,
  TYPES_ARTIFACT,
} from './_shared/build';
import {
  DEFAULT_OASMOCK_URL,
  DEFAULT_TIMEOUTS,
  PUBLIC_RUNTIME_EXPORTS,
  PUBLIC_TYPE_EXPORTS,
} from './_shared/constants';

interface LoadResult {
  keys: string[];
  mockSdkType: string;
  mockSdkRequestType: string;
  canOnRequest: boolean;
  sdkEventValues: string[];
}

const PACKAGE_CONSUMER_FORMATS = [
  { label: 'ESM', directory: 'consumer-esm', packageType: 'module' },
  { label: 'CJS', directory: 'consumer-cjs', packageType: 'commonjs' },
] as const;

const PACKAGE_MODULE_RESOLUTIONS = [
  { label: 'Node16', module: 'Node16', moduleResolution: 'Node16' },
  { label: 'NodeNext', module: 'NodeNext', moduleResolution: 'NodeNext' },
  { label: 'Bundler', module: 'ESNext', moduleResolution: 'Bundler' },
] as const;

const PACKAGE_CONSUMER_CASES: ReadonlyArray<readonly [string, string, string, string]> =
  PACKAGE_CONSUMER_FORMATS.flatMap((format) =>
    PACKAGE_MODULE_RESOLUTIONS.map(
      (resolution) =>
        [
          `${format.label} ${resolution.label}`,
          format.directory,
          resolution.module,
          resolution.moduleResolution,
        ] as const
    )
  );

const CONSUMER_RUNTIME_IMPORTS = PUBLIC_RUNTIME_EXPORTS.map((name) => `  ${name},`).join('\n');
const CONSUMER_TYPE_IMPORTS = PUBLIC_TYPE_EXPORTS.map((name) => `  type ${name},`).join('\n');

const CONSUMER_SOURCE = `import {
${CONSUMER_RUNTIME_IMPORTS}
${CONSUMER_TYPE_IMPORTS}
} from 'oasmock-sdk';

const options: IMockSDKOptions = {};
const sdk = new MockSDK('${DEFAULT_OASMOCK_URL}', options);
const method: TMethod = 'GET';
const protocol: TProtocol = 'http';
const historyMethod: THistoryMethod = 'async';
const request: MockSDKRequest = sdk.onRequest('/orders', method);
const filters: IStreamFilters = { protocols: protocol, methods: [method] };
const stateValues: TStateValues = { count: { increment: 1 }, obsolete: null };
const responseData: IResponseData = { code: 200, body: { ok: true } };
const historyItem: IRequestHistoryItem = { method: historyMethod, protocol };
const eventName: SDKEvent = SDKEvent.ANY;
const clearOptions: IClearExamplesOptions = { batchSize: 4, timeout: '10s' };
const delay: TDurationString | TDurationMs = '250ms';
const ttl: TDurationString | TDurationSec = 30;
const legacyDuration: TDuration = delay;
const conditionType: TConditionType = 'query';
const legacyConditionType: ConditionType = conditionType;
const apiErrorOptions: IOASMockApiErrorOptions = { message: 'api-error', exampleId: 'ex-1' };
const validationErrorOptions: IOASMockValidationErrorOptions = { message: 'validation-error' };
const trigger: AsyncTrigger = { kind: 'event', name: 'user.created' };
const consumerActions: IConsumerActions = {
  disconnectConsumer: async () => {},
  pushToChannel: async () => {},
};
const consumerInit: IMockSDKConsumerInit = {
  sdk: consumerActions,
  connectionId: 'conn-1',
  channel: '/orders',
};
const exampleRegistrar: IExampleRegistrar = sdk;
const asyncExampleRegistrar: IAsyncExampleRegistrar = sdk;
const asyncChannelActions: IAsyncChannelActions = {
  addAsyncExample: (params) => sdk.addAsyncExample(params),
  pushToChannel: (channel, pushOptions) => sdk.pushToChannel(channel, pushOptions),
  getConsumerList: (channel) => sdk.getConsumerList(channel),
};
const consumer = new MockSDKConsumer(consumerInit);
const asyncChannel = new MockSDKAsyncChannel(asyncChannelActions, '/orders', 'ws');
const asyncExample = new MockSDKAsyncExample(asyncExampleRegistrar, '/orders', 'ws', trigger);
const requestFromRegistrar = new MockSDKRequest(exampleRegistrar, { path: '/orders' });
const unsubscribe: Unsubscribe = sdk.on(filters, () => {});
unsubscribe();
void [
  delay,
  ttl,
  legacyDuration,
  ManagementStream,
  MockSDKAsyncChannel,
  MockSDKAsyncEventExample,
  MockSDKAsyncExample,
  MockSDKAsyncReplyExample,
  MockSDKConsumer,
  OASMockApiError,
  OASMockValidationError,
  request,
  clearOptions,
  stateValues,
  responseData,
  historyItem,
  eventName,
  conditionType,
  legacyConditionType,
  apiErrorOptions,
  validationErrorOptions,
  consumer,
  asyncChannel,
  asyncExample,
  requestFromRegistrar,
];
`;

const INVALID_CONSUMER_SOURCE = `import { MockSDK } from 'oasmock-sdk';

const sdk = new MockSDK(123);
void sdk;
`;

let workspaceDir: string | undefined;

function getConsumerDir(directory: string): string {
  if (!workspaceDir) {
    throw new Error('Packed consumer workspace was not prepared');
  }
  return join(workspaceDir, directory);
}

async function preparePackedConsumer(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'oasmock-sdk-package-'));
  const packDir = join(root, 'pack');
  const unpackDir = join(root, 'unpacked');

  try {
    await mkdir(packDir, { recursive: true });
    await mkdir(unpackDir, { recursive: true });

    const { stdout } = await runCommand('npm', [
      'pack',
      '--json',
      '--ignore-scripts',
      '--pack-destination',
      packDir,
    ]);
    const filename = parsePackedTarballFilename(stdout);
    const tarballPath = join(packDir, filename);
    if (!existsSync(tarballPath)) {
      throw new Error(`npm pack reported a missing tarball: ${tarballPath}`);
    }

    await runCommand('tar', ['-xzf', tarballPath, '--strip-components=1', '-C', unpackDir]);

    await Promise.all(
      PACKAGE_CONSUMER_FORMATS.map(async (format) => {
        const consumerDir = join(root, format.directory);
        const packageDir = join(consumerDir, 'node_modules', 'oasmock-sdk');
        await mkdir(join(consumerDir, 'node_modules'), { recursive: true });
        await cp(unpackDir, packageDir, { recursive: true });
        await writeFile(
          join(consumerDir, 'package.json'),
          JSON.stringify({ private: true, type: format.packageType })
        );
        await writeFile(join(consumerDir, 'consumer.ts'), CONSUMER_SOURCE);
        await writeFile(join(consumerDir, 'invalid-consumer.ts'), INVALID_CONSUMER_SOURCE);
      })
    );
    return root;
  } catch (error) {
    await rm(root, { recursive: true, force: true });
    throw error;
  }
}

async function typeCheckConsumer(
  directory: string,
  fileName: string,
  module: string,
  moduleResolution: string
): Promise<void> {
  await runCommand(
    process.execPath,
    [
      TYPE_SCRIPT,
      '--noEmit',
      '--strict',
      '--skipLibCheck',
      'false',
      '--target',
      'ES2022',
      '--lib',
      'ES2022,DOM',
      '--module',
      module,
      '--moduleResolution',
      moduleResolution,
      fileName,
    ],
    getConsumerDir(directory)
  );
}

function probeScript(loadLine: string): string {
  return [
    loadLine,
    'console.log(JSON.stringify({',
    '  keys: Object.keys(m).sort(),',
    '  mockSdkType: typeof m.MockSDK,',
    '  mockSdkRequestType: typeof m.MockSDKRequest,',
    `  canOnRequest: typeof new m.MockSDK("${DEFAULT_OASMOCK_URL}").onRequest === "function",`,
    '  sdkEventValues: [m.SDKEvent.CONNECT, m.SDKEvent.RECEIVE, m.SDKEvent.ANY],',
    '}));',
  ].join('\n');
}

const ESM_PROBE = probeScript('const m = await import("oasmock-sdk");');
const CJS_PROBE = probeScript('const m = require("oasmock-sdk");');

async function runNodeProbe(args: string[]): Promise<LoadResult> {
  const { stdout, stderr } = await runCommand('node', args);
  try {
    return JSON.parse(stdout.trim()) as LoadResult;
  } catch {
    throw new Error(`Node probe produced invalid output. stdout: ${stdout}, stderr: ${stderr}`);
  }
}

async function loadViaEsm(): Promise<LoadResult> {
  return runNodeProbe(['--input-type=module', '-e', ESM_PROBE]);
}

async function loadViaCjs(): Promise<LoadResult> {
  return runNodeProbe(['-e', CJS_PROBE]);
}

function expectPublicApi(result: LoadResult): void {
  expect(result).toEqual({
    keys: [...PUBLIC_RUNTIME_EXPORTS].sort(),
    mockSdkType: 'function',
    mockSdkRequestType: 'function',
    canOnRequest: true,
    sdkEventValues: ['connect', 'receive', '*'],
  });
}

describe('Build artifacts', () => {
  beforeAll(async () => {
    workspaceDir = await preparePackedConsumer();
  }, DEFAULT_TIMEOUTS.INTEGRATION_HOOK);

  afterAll(async () => {
    if (workspaceDir) {
      await rm(workspaceDir, { recursive: true, force: true });
    }
  });

  /*
  Scenario: dist contains published module artifacts and declaration entries
  Given the build has run
  When the dist/ directory is inspected
  Then the ESM, CJS, ESM declaration, and CJS declaration artifacts are present
  */
  it('should produce ESM, CJS, and declaration artifacts in dist/', () => {
    expect(existsSync(ESM_ARTIFACT)).toBe(true);
    expect(existsSync(CJS_ARTIFACT)).toBe(true);
    expect(existsSync(TYPES_ARTIFACT)).toBe(true);
    expect(existsSync(CJS_TYPES_ARTIFACT)).toBe(true);
  });

  /*
  Scenario: Loading the package through the ESM entry point
  Given the built package
  When it is loaded with ESM import()
  Then it exposes functional MockSDK and MockSDKRequest exports
  */
  it('should expose the public API via ESM import()', async () => {
    const result = await loadViaEsm();
    expectPublicApi(result);
  });

  /*
  Scenario: Loading the package through the CJS entry point
  Given the built package
  When it is loaded with CJS require()
  Then it exposes functional MockSDK and MockSDKRequest exports
  */
  it('should expose the public API via CJS require()', async () => {
    const result = await loadViaCjs();
    expectPublicApi(result);
  });

  /*
  Scenario: ESM and CJS entry points expose the same exports
  Given the built package
  When loaded through both module systems
  Then the export names match exactly
  */
  it('should expose the same export names through both entry points', async () => {
    const [esm, cjs] = await Promise.all([loadViaEsm(), loadViaCjs()]);
    expect(esm.keys).toEqual(cjs.keys);
  });

  /*
  Scenario: Packed ESM and CJS declarations resolve under Node16, NodeNext, and Bundler module resolution
  Given a packed oasmock-sdk tarball extracted into clean ESM and CJS consumer projects
  When each consumer fixture imports the public API with each module resolution
  Then strict type-checking succeeds with skipLibCheck disabled
  */
  it.each(
    PACKAGE_CONSUMER_CASES
  )('should type-check %s packed declarations', async (_label, directory, module, moduleResolution) => {
    await typeCheckConsumer(directory, 'consumer.ts', module, moduleResolution);
  });

  /*
  Scenario: Packed ESM and CJS declarations preserve concrete public API types
  Given a packed oasmock-sdk tarball extracted into clean ESM and CJS consumer projects
  When each consumer fixture calls MockSDK with an invalid argument under each resolution
  Then type-checking fails with TS2345 instead of treating the API as any
  */
  it.each(
    PACKAGE_CONSUMER_CASES
  )('should reject a known type error for %s packed declarations', async (_label, directory, module, moduleResolution) => {
    await expect(
      typeCheckConsumer(directory, 'invalid-consumer.ts', module, moduleResolution)
    ).rejects.toThrow(/TS2345/);
  });
});
