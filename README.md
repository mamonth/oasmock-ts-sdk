# OASMock TypeScript SDK

TypeScript/JavaScript SDK for programmatic interaction with the [OASMock](https://github.com/mamonth/oasmock) server via its HTTP API.

## Installation

```bash
npm install oasmock-sdk
```

## Compatibility

- Requires OASMock server `oasmock >= 0.1.3`; older OASMock versions are unsupported.
- This SDK release is v2.0.0 and includes breaking SDK API and behavior changes relative to the v0.1.x baseline, including the `THistoryMethod` widening, server-optional history item fields, stream type and behavior changes, stricter client-side validation (`OASMockValidationError` for local validation; state operators are validated locally), and HTTP error behavior (`OASMockApiError` for server validation/API errors; `deleteExample`/`clearExamples` continue to treat `404` as already removed).
- Additional migration and compatibility notes from the v0.1.x baseline:
  - `getLastRequest()` locally validates its options like `getRequestList()`, then always requests `order: 'desc'`, `limit: 1` and omits `offset` regardless of valid caller-supplied `order`, `limit`, and `offset` (previously forwarded).
  - Consumer records with a missing/empty `connectionId` or `channel`, or an invalid/missing `protocol`, now reject with `OASMockApiError` even where the generated schema marks some of those fields optional.
  - Response header arrays in sync and async examples are normalized to a single comma-separated string (`', '` join) on the wire.
  - Local validation is stricter and rejects malformed inputs with `OASMockValidationError` instead of raw `TypeError`s (e.g. non-object options/conditions/field maps, invalid `MockSDK` base URLs that are not absolute `http://`/`https://` URLs or contain query/hash components, unknown or mistyped constructor/scope options, non-string durations/namespaces, timeouts above `2147483647` ms). `null`/`undefined` constructor and scope options remain accepted as "no options". Unknown keys in test-facing option objects (`clearExamples`, `fireEvent`, `pushToChannel`, `disconnectConsumer`, `addAsyncExample`, async `push()` options, and sync/async response data) are also rejected with `OASMockValidationError`, including keys mapped to `undefined`; `IAsyncExampleRequest.kind` is an optional client-side validation discriminator that is never sent to the server.
  - Request builders expose typed `withBody()`, `withState()`, `withEnv()`, and `withCondition()` helpers (alongside the existing escape hatch), and async `push()` options accept `code` and `headers` alongside `ttl`/`validate`/`once` (`drop` is reply-builder only and rejected on push options).
  - `ManagementStream.onEnvelopeType()` is now generic over the envelope type and infers the handler's envelope shape; existing handlers annotated with a wider envelope union remain assignable.

## Basic Usage

```typescript
import { MockSDK } from 'oasmock-sdk'

const mockSDK = new MockSDK('http://localhost:19191')

// One‑time mocking of a response
await mockSDK.onRequest('/some/url', 'POST').respondWithOnce({
  body: { some: 'data' }
})

// Mocking with additional conditions
await mockSDK.onRequest('/some/url')
  .withCookies({ uid: '1' })
  .withHeaders({ authorization: 'Bearer token' })
  .withSearchParams({ test: 'value' })
  .respondWith({
    body: {}
  })

// Retrieve request history
const lastRequest = await mockSDK.getLastRequest({
  path: '/some/url',
  method: 'POST'
})
```

### Isolating examples per test (scopes)

Each SDK instance keeps a client-based ledger of the examples it created.
`createScope()` returns a client that shares the same HTTP transport but has its
own ledger, providing client-based ledger isolation so concurrent tests can
clean up only their own examples. Server-side mock state is still shared.

`runInScope()` is the recommended helper: it creates a scope (with example
tracking enabled, even if the root disabled it), awaits your scenario, always
runs `scope.clearExamples()` and closes scoped management streams (even when
cleanup fails), and returns the scenario result:

```typescript
import { MockSDK } from 'oasmock-sdk'

const root = new MockSDK('http://localhost:19191')

async function runScenario() {
  return root.runInScope(async (scope) => {
    await scope.onRequest('/ping').respondWith({ body: { message: 'scoped' } })
    // ... exercise the system under test
    return 'scenario result'
  })
}
```

When extending `MockSDK`, override the protected `createScopeInstance()` hook
and build the scope with `buildScope()`. Both `createScope()` and the
`runInScope()` callback are then typed as your subclass scope automatically,
with no need to override `createScope()`:

```typescript
import { MockSDK, type IMockSDKOptions } from 'oasmock-sdk'

class CustomMockSDK extends MockSDK {
  protected override createScopeInstance(options?: IMockSDKOptions): CustomMockSDK {
    return this.buildScope(CustomMockSDK, options)
  }

  custom(): string {
    return 'custom'
  }
}

const customSdk = new CustomMockSDK('http://localhost:19191')
const customScope = customSdk.createScope() // CustomMockSDK
await customSdk.runInScope(async (scope) => {
  // scope is CustomMockSDK; result type follows the scenario return type
  return scope.custom()
})
```

`runInScope()` rethrows a scenario error unchanged, throws a cleanup error when
the scenario succeeded, and rejects with an `AggregateError` containing both
errors when both fail. When managing a scope manually, call `clearExamples()`
and `close()` in `finally`:

```typescript
const scope = root.createScope()
try {
  await scope.onRequest('/ping').respondWith({ body: { message: 'scoped' } })
  // ... exercise the system under test
} finally {
  try {
    await scope.clearExamples()
  } finally {
    scope.close()
  }
}
```

`sdk.exampleIds` is the client-based ledger itself (iterable, with local-only
`add`/`remove`/`reset`). `clearExamples()` snapshots that ledger, issues timed-out
`DELETE` requests in fixed-size batches (8 per batch and 30s per request by
default; override with `{ batchSize, timeout }`, where `timeout` accepts
milliseconds or a duration string like `'10s'` up to `2147483647` ms), and
removes successfully deleted IDs; already-absent examples (404) count as
deleted, while failed IDs stay tracked for a later retry. `concurrency` remains
a deprecated alias for `batchSize`; specifying both rejects locally. Non-object
options and invalid `batchSize` or timeout values reject locally with
`OASMockValidationError`. Explicit deletion errors reject with an
`AggregateError` after the remaining attempts settle; each entry is an
`OASMockApiError` naming the example and carrying its `exampleId`.

### Async (AsyncAPI) management

> **Experimental**: the async management API and the notification stream may change without a
> backward-compatibility guarantee.

```typescript
import { MockSDK } from 'oasmock-sdk'

const mockSDK = new MockSDK('http://localhost:19191')

// Event-driven example: pushed when 'user.created' fires
const exampleId = await mockSDK
  .asyncChannel('/schema-prefix/user/updates')  // address includes the schema prefix
  .onEvent('user.created')
  .withDelay('250ms')
  .push({ userId: '{$event.userId}' })

// Fire the named event (global by default)
await mockSDK.fireEvent('user.created', { payload: { userId: '42' } })

// Instant broadcast to the channel's consumers
await mockSDK.asyncChannel('/schema-prefix/user/updates').push({ kind: 'ping' })

// Periodic delivery at a fixed cadence, cancelled via deleteExample
const intervalId = await mockSDK
  .asyncChannel('/schema-prefix/user/updates')
  .onInterval('1s')
  .push({ ping: 'pong' }, { ttl: '30s' })
await mockSDK.deleteExample(intervalId)

// Consumers: list, target, force-disconnect
const consumers = await mockSDK.asyncConsumers.getList()
await consumers[0].push({ direct: 'message' })
await consumers[0].disconnect({ abrupt: true })

// Per-account targeting on a shared SignalR hub: each consumer carries its
// concrete upgrade path (including captured path-params like accountId)
const qaA = (await mockSDK.getConsumerList('/qoden/OpenOrders'))
  .find((c) => c.protocol === 'signalr' && c.path === '/qoden/ws/account/qa-A')
await qaA?.push([{ orderId: 'grid-1' }])  // arrays/scalars delivered verbatim

// Management notification stream (lazy WebSocket)
const off = mockSDK.onType('push', ({ push }) => console.log(push.channel, push.payload))
const offEvents = mockSDK.onEvent('user.created', ({ event }) => console.log(event.name))
off()        // unsubscribe; the connection closes when its last handler is removed
offEvents()  // unsubscribe the event subscription too
```

`IAsyncChannel.push()` delivers a message to the bound channel's consumers. `mockSDK.fireEvent(...)` remains a global event operation; channel-scoped event firing is not currently supported (`POST /_mock/events` has no channel parameter).

### v0.1.3 features

#### State management

```typescript
// Write state with path-aware keys and operators; omit namespace for the empty namespace.
// Namespaces are raw schema prefixes: '/v1' stays '/v1' (trailing slashes are trimmed).
// Operator precedence matches the server: append < merge < increment < value; only the
// winning operator's payload is validated locally, and other co-present payloads and
// extra keys are ignored. `increment` accepts a finite number or numeric string.
// Malformed winning operator payloads reject locally with OASMockValidationError.
await mockSDK.state.set(
  {
    greeting: 'hello',
    'orders.count': { increment: 1 },
    'orders.retries': { increment: '2', append: [9] }, // increment wins over append
    flags: { merge: { beta: true } },
    obsolete: null, // delete
    explicitNull: { value: null },
  },
  '/v1'
)

const namespaceState = await mockSDK.state.get('/v1')
const allState = await mockSDK.state.list()
await mockSDK.state.clearNamespace()      // clears the empty namespace
await mockSDK.state.clearNamespace('/v1')
await mockSDK.state.clearAll()
```

#### Dynamic replies and event/connection matching

```typescript
// Dynamic WS/HTTP reply example (omit withConditions for an unconditional reply).
// Reply delay/drop are configured on the builder, not in respondWith response data;
// passing defined delay/drop there is rejected with OASMockValidationError.
await mockSDK
  .asyncChannel('/schema-prefix/chat', 'ws')
  .onReply()
  .withConditions({
    '{$message.payload.kind}': 'ping',
    '{$connection.header.x-tenant}': 'acme',
  })
  .withDelay('100ms')
  .withDrop('close')
  .respondWith({ body: { kind: 'pong' } })

// Wildcard event identity with event data and per-connection recipient targeting
await mockSDK
  .asyncChannel('/schema-prefix/user/updates')
  .onEvent('*')
  .withConditions({
    '{$event.parity}': { type: 'string' },
    '{$connection.id}': '{$event.connectionId}',
  })
  .push({ kind: 'targeted' })
```

#### Delay and drop on sync examples

```typescript
await mockSDK.onRequest('/slow').respondWith({ body: { ok: true }, delay: '250ms' })
await mockSDK.onRequest('/flaky').respondWith({ drop: 'reset' })
```

#### Request history v2

```typescript
const page = await mockSDK.getRequestList({
  pathPrefix: '/orders',
  method: 'POST',
  protocol: 'http',
  responseCode: 201,
  bodyFields: { 'items.id': '42' },
  queryFields: { page: '2' },
  order: 'desc',
  limit: 50,
})
const older = await mockSDK.getRequestList({ fromSeq: page.at(-1)?.seq, limit: 50 })
```

> **Breaking change (v0.1.3)**: `IRequestHistoryItem.method` is now
> `THistoryMethod = TMethod | 'async'`, and history item fields that the server
> schema marks optional (`ts`, `url`, `method`, `headers`) are optional instead of
> being filled with invented defaults. AsyncAPI exchanges return `'async'`.
> Narrow before assigning to `TMethod`, indexing `Record<TMethod, ...>`, or
> exhausting HTTP verbs:
>
> ```typescript
> import type { THistoryMethod, TMethod } from 'oasmock-sdk'
>
> const isHttpMethod = (method: THistoryMethod): method is TMethod => method !== 'async'
>
> if (request.method !== undefined && isHttpMethod(request.method)) {
>   const method: TMethod = request.method
> } else {
>   // request.method === 'async' or omitted by the server
> }
> ```
>
> See [History method migration](docs/api.md#history-method-migration) for full examples.

#### Live management stream filters

```typescript
// Filter object: values within one filter are ORed, different filters ANDed
const offLifecycle = mockSDK.on(
  { types: ['request', 'response'], protocols: 'http' },
  (envelope) => {
    if (envelope.type === 'request') console.log(envelope.request.requestId)
    if (envelope.type === 'response') console.log(envelope.response.statusCode)
  }
)
const offReady = mockSDK.onType('subscribed', () => console.log('stream subscribed'))
const offExample = mockSDK.onType('example', ({ example }) => console.log(example.exampleId))
const offUserCreated = mockSDK.onEvent('user.created', ({ event }) => console.log(event.name))
offLifecycle()
offReady()
offExample()
offUserCreated()
```

All `sdk.on(string, ...)` forms are **deprecated** compatibility paths: prefer
`onEvent()` for event names, `onType()` for domain/control envelope types, and
`on(filters, handler)` for full filter objects. Runtime behavior is unchanged,
including the `'request'` trap: `sdk.on('request', ...)` is treated as an event
name, not request envelopes. Migration:

```typescript
// DEPRECATED compatibility paths
mockSDK.on('push', handler)          // -> mockSDK.onType('push', handler)
mockSDK.on('user.created', handler)  // -> mockSDK.onEvent('user.created', handler)
mockSDK.on('request', handler)       // event named 'request', not request envelopes
                                     // -> mockSDK.onType('request', handler)
```

The stream sends a `subscribed` control frame first (no `seq`), has no replay, and
domain envelopes carry an optional, sparse global `seq` when one is assigned
(`IEventEnvelope`, `IPushEnvelope`, and the other domain envelopes declare `seq?: number`).
Malformed inbound frames are ignored without throwing or interrupting delivery; configure
`onStreamDebug` to observe ignored-frame diagnostic records. Unknown filter keys (such as a
`type`/`types` typo) are rejected with `OASMockValidationError` instead of being ignored. Filter
normalization mirrors the server query parser: plural string filters and field-map values are
trimmed with empty entries dropped, `channels` drop empty entries, and `events: ''` maps to the `*` wildcard;
missing/empty method or protocol values pass those filters during matching. Glob patterns
use a bounded LRU regex cache (512 entries) and correlated request contexts use a bounded
cache (1000 entries). Readiness is per filter-set connection:
`sdk.onType('subscribed', ...)` does not imply that other filter sockets are ready;
include `'subscribed'` (or a glob matching it) in the same filter set's `types` to await that connection.
Server rejection of malformed examples (`400`/`413`) now surfaces the server
error message through `OASMockApiError`. Call `mockSDK.close()` (or `dispose()`) to close
all management-stream sockets opened by the instance.

### HTTPS / TLS

The v0.1.3 server can serve HTTPS alongside HTTP (`--tls-cert`, `--tls-key`,
`--tls-port`). Point the SDK at the HTTPS listener; the management stream uses
`wss://` automatically:

```typescript
const mockSDK = new MockSDK('https://localhost:8443')
```

Trust the server certificate through the platform store or `NODE_EXTRA_CA_CERTS`
for self-signed certificates.

### Other v0.1.3 changes

- Request history now defaults to newest-first, exposes `seq` cursor paging and
  extra filters/metadata, and no longer records management calls under `/_mock/*`.
- Legacy `/_mock/ws/*` and `/_mock/events/fire` endpoints are removed; the SDK
  uses the canonical `/async/messages`, `/async/consumers`, and `/events` API.
- Server-side options such as raw WebSocket keepalive (`--ws-read-idle`,
  `x-ws-*`), global `--delay`, and RPC procedure-path routing are configured on
  the OASMock server; see the upstream OASMock docs for flags and spec extensions.
- Duration inputs use context-specific named types: `TDurationString` for
  documented duration strings, `TDurationMs` for millisecond numbers (delay,
  interval, timeout), and `TDurationSec` for second numbers (ttl). The legacy
  `TDuration = TDurationString | TDurationMs | TDurationSec` union remains
  exported for backward compatibility.
- Example/reply delays enforce a `0..86400000 ms` (24h) client-side bound;
  `fireEvent()` and `pushToChannel()` accept any non-negative whole-millisecond
  delivery delay (no 24h cap).
- Local input validation rejects with `OASMockValidationError`; server/API
  failures reject with `OASMockApiError` (including delete failures, which carry
  the failed example in `exampleId`), and `clearExamples()` reports per-example
  failures in an `AggregateError` whose entries are `OASMockApiError` instances
  with `exampleId`.
- `IMockSDKOptions` accepts a custom `fetch` for HTTP transport and an
  `onStreamDebug` hook for ignored malformed stream frames. Async example
  builders reject runtime `drop` in `push()`/`pushOnce()` options and runtime
  `delay`/`drop` in `respondWith()`/`respondWithOnce()` response data with
  `OASMockValidationError`; configure reply timing/drop with `withDelay()` and
  `withDrop()`.

## API Reference

See [docs/api.md](docs/api.md) for the full `MockSDK` / `MockSDKRequest` / async API reference, type definitions, and error handling.

## Development

### Building
```bash
npm run build
```

### Testing
```bash
npm test
```

### Linting & Formatting
```bash
npm run lint
npm run format
```

### Type Checking
```bash
npm run typecheck
npm run typecheck:test
```

`npm run typecheck` checks the library sources. `npm run typecheck:test` also
checks unit specs, integration tests, and compile-time API assertions against
the source types. Integration tests rebuild `dist/` automatically, and the build
tests type-check packed ESM and CJS consumer tarballs under Node16, NodeNext,
and Bundler module resolution with `skipLibCheck: false`.

## Releasing

Publishing is tag-driven: the git tag is the single source of truth for the npm version.

1. Create and push a `vX.Y.Z` tag (e.g. `v0.0.7`):
   ```bash
   git tag v0.0.7 && git push origin v0.0.7
   ```
2. The publish workflow derives the version from the tag, validates it as semver, and publishes `oasmock-sdk@X.Y.Z` to npm.

The version committed in `package.json` is not the publish authority — the tag always wins.

## License

MIT