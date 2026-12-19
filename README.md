# OASMock TypeScript SDK

TypeScript/JavaScript SDK for programmatic interaction with the [OASMock](https://github.com/mamonth/oasmock) server via its HTTP API.

## Installation

```bash
npm install oasmock-sdk
```

## Compatibility

- Requires OASMock server `oasmock >= 0.1.3`; older OASMock versions are unsupported.
- This SDK release is v2.0.0 and includes breaking SDK API and behavior changes relative to the v0.1.x baseline, including the `THistoryMethod` widening, server-optional history item fields, stream type and behavior changes, stricter client-side validation (`OASMockValidationError` for local validation; state operators are validated locally), and HTTP error behavior (`OASMockApiError` for server validation/API errors; `deleteExample`/`clearExamples` continue to treat `404` as already removed).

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
clean up only their own examples. Server-side mock state is still shared:

```typescript
import { MockSDK } from 'oasmock-sdk'

const root = new MockSDK('http://localhost:19191')

async function runScenario() {
  const scope = root.createScope()
  try {
    await scope.onRequest('/ping').respondWith({ body: { message: 'scoped' } })
    // ... exercise the system under test
  } finally {
    // Surface cleanup failures without masking a scenario error.
    try {
      await scope.clearExamples()
    } catch (cleanupError) {
      console.error('Failed to clear scoped examples', cleanupError)
    }
  }
}
```

`sdk.exampleIds` is the client-based ledger itself (iterable, with local-only
`add`/`remove`/`reset`). `clearExamples()` snapshots that ledger, issues bounded,
timed-out `DELETE` requests (8 in flight and 30s per request by default; override
with `{ concurrency, timeout }`, where `timeout` accepts milliseconds or a
duration string like `'10s'`), and removes successfully deleted IDs; already-absent
examples (404) count as deleted, while failed IDs stay tracked for a later retry.
Explicit deletion errors reject with an `AggregateError` after the remaining
attempts settle, and each entry names the example it belongs to.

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

### v0.1.3 features

#### State management

```typescript
// Write state with path-aware keys and operators; omit namespace for the empty namespace.
// Namespaces are raw schema prefixes: '/v1' stays '/v1' (trailing slashes are trimmed).
// Malformed operator shapes are rejected locally with OASMockValidationError.
await mockSDK.state.set(
  {
    greeting: 'hello',
    'orders.count': { increment: 1 },
    flags: { merge: { beta: true } },
    obsolete: null, // delete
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
// Reply delay/drop are configured on the builder, not in respondWith response data.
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
offLifecycle()
offReady()
offExample()
```

The stream sends a `subscribed` control frame first (no `seq`), has no replay, and
domain envelopes carry an optional, sparse global `seq` when one is assigned
(`IEventEnvelope`, `IPushEnvelope`, and the other domain envelopes declare `seq?: number`).
Malformed inbound frames are ignored without throwing or interrupting delivery; configure
`onStreamDebug` to observe ignored-frame diagnostic records. Readiness is per filter-set connection:
`sdk.onType('subscribed', ...)` does not imply that other filter sockets are ready;
include `'subscribed'` in the same filter set's `types` to await that connection.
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
- Example/reply delays enforce a `0..86400000 ms` (24h) client-side bound;
  `fireEvent()` and `pushToChannel()` accept any non-negative whole-millisecond
  delivery delay (no 24h cap).
- Local input validation rejects with `OASMockValidationError`; server/API
  failures reject with `OASMockApiError` (including delete failures), and
  `clearExamples()` reports per-example failures in an `AggregateError`.
- `IMockSDKOptions` accepts a custom `fetch` for HTTP transport and an
  `onStreamDebug` hook for ignored malformed stream frames. Async example
  builders validate delay/drop at terminal `push`/`respondWith` calls.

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
the source types; run `npm run build` first when exercising the integration
tests.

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