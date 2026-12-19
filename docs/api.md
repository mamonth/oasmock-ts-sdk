## API Reference

Full reference for `MockSDK` / `MockSDKRequest` and the public type definitions. Concept semantics shared with the OASMock server (runtime expressions, example behavior) are referenced from the [OASMock docs](https://github.com/mamonth/oasmock) rather than restated here.

> **Compatibility**: requires OASMock server `oasmock >= 0.1.3`; older OASMock versions are unsupported. This SDK release is v2.0.0 and includes breaking API/behavior changes from the v0.1.x baseline (see the compatibility note in [README](../README.md#compatibility)).

> **Experimental**: the async (AsyncAPI) management API — `asyncChannel`, async example builders,
> `fireEvent`, `pushToChannel`, consumer management — and the management notification stream
> (`sdk.onEvent`, `sdk.onType`, `sdk.on`) are **experimental**. Their signatures, semantics, and envelope shapes may
> change without a backward-compatibility guarantee. The sync (`onRequest`/`setExample`) and
> history (`getRequestList`/`getLastRequest`) APIs are stable, except for the intentional
> v0.1.3 `THistoryMethod` widening documented below.
>
> **Breaking change (v0.1.3)**: `IRequestHistoryItem.method` widened from `TMethod` to
> `THistoryMethod = TMethod | 'async'`, and the server-optional history fields (`ts`, `url`,
> `method`, `headers`) are now optional instead of fabricated with fallback values. HTTP records
> keep their existing method values, while AsyncAPI exchanges report `'async'`. TypeScript code
> that assigns `method` to `TMethod`, indexes a `Record<TMethod, ...>`, or exhaustively switches
> over HTTP verbs must narrow or handle `'async'` (and `undefined`); see
> [History method migration](#history-method-migration).

### Class `MockSDK`

#### Constructor

```typescript
constructor(baseUrl: string, options?: IMockSDKOptions)
```

Creates a new SDK instance pointing to the mock server at `baseUrl`. The SDK automatically appends `/_mock` to the provided URL.

`IMockSDKOptions` has five optional fields:

- `wsFactory?: (url: string) => WebSocketLike` – injects a WebSocket factory for the management stream. Defaults to the global `WebSocket` (browser / Node 22+). Needed for environments without a global `WebSocket`.
- `fetch?: typeof fetch` – custom fetch implementation used by the HTTP control API. Defaults to the global `fetch`. Scopes share the parent client unless they supply a different `fetch` (including explicitly `undefined` to disable an inherited one).
- `trackExamples?: boolean` – when `true` (default), IDs of examples created through this instance are tracked in the client-based `exampleIds` ledger for later bulk cleanup. The ledger grows until IDs are deleted or cleared; disable tracking for long-lived instances.
- `onStreamError?: (error: Error) => void` – optional diagnostic hook invoked when the management stream fails, e.g. a slow subscriber closed with WebSocket code `1013` (`reply queue full`). Such closes reconnect with a longer backoff.
- `onStreamDebug?: (record: IStreamDebugRecord) => void` – optional diagnostic hook invoked when a malformed inbound stream frame is ignored (`unsupported-data`, `invalid-json`, or `invalid-envelope`). Ignored frames never throw and never invoke `onStreamError`.

Scopes inherit `wsFactory`, `trackExamples`, `onStreamError`, `onStreamDebug`, and `fetch` by default. Passing any of the hook fields (or `fetch`) as an own property on the scope options overrides the inherited value; passing `undefined` explicitly disables an inherited hook/fetch.

#### Methods

##### `onRequest(path: string, method?: TMethod): MockSDKRequest`

Returns a `MockSDKRequest` builder for the given path and HTTP method (default `'GET'`).

##### `createScope(options?: IMockSDKOptions): MockSDK`

Creates a client that shares this instance's `baseUrl`, HTTP transport, and (by default) `wsFactory`/`trackExamples`/hooks, but has its own example ledger — **client-based ledger isolation**. Server-side mock state is still shared, so scopes isolate cleanup ownership, not request matching. Management streams are per client: a scope that subscribes to the management stream opens its own WebSocket for each distinct filter set. Use scopes to isolate concurrent test scenarios. The returned scope is always a base `MockSDK`; a subclass that needs a scope of its own type overrides the protected `createScopeInstance()` hook and calls the protected `buildScope()` helper:

```typescript
import { MockSDK, type IMockSDKOptions } from 'oasmock-sdk'

class CustomMockSDK extends MockSDK {
  protected override createScopeInstance(options?: IMockSDKOptions): CustomMockSDK {
    return this.buildScope(CustomMockSDK, options)
  }
}

const scope = sdk.createScope() // base MockSDK; default behavior
await scope.onRequest('/ping').respondWith({ body: { ok: true } })
await scope.clearExamples() // only removes examples created through this scope
```

##### `runInScope<T>(scenario: (scope: MockSDK) => Promise<T> | T): Promise<T>`

Creates a fresh scope via `createScope()`, awaits `scenario(scope)`, and then always runs `scope.clearExamples()` and `scope.close()` (closing management streams even when `clearExamples()` fails). Returns the scenario result. If only the scenario throws, its error is rethrown; if only cleanup fails, the cleanup error is thrown; if both fail, the promise rejects with an `AggregateError` containing both errors. Prefer this helper for scoped scenarios; when managing a scope manually, call `clearExamples()` and `close()` in `finally`.

```typescript
const result = await sdk.runInScope(async (scope) => {
  await scope.onRequest('/ping').respondWith({ body: { message: 'scoped' } })
  return exerciseSystemUnderTest()
})
```

##### `close(): void` / `dispose(): void`

Closes every management-stream WebSocket and clears reconnect timers for this client. Safe to call repeatedly; subscribing again after closing opens fresh connections. `dispose()` is an alias for `close()`.

##### `exampleIds: IExampleIds`

Client-based ledger of example IDs created through this instance (when `trackExamples` is not `false`). It is iterable and supports local-only mutations that never contact the server:

```typescript
interface IExampleIds extends Iterable<string> {
  readonly size: number
  has(id: string): boolean
  add(id: string): this      // track an ID, no network
  remove(id: string): boolean // untrack an ID, no network
  reset(): void             // forget all IDs, no network
}
```

These mutations only change local tracking. `reset()` does not delete server-side
examples; use `clearExamples()` (or `deleteExample()`) for that.

##### `clearExamples(options?: IClearExamplesOptions): Promise<IExampleCleanupResult>`

Snapshots the client-based ledger and deletes every example in it via bounded batches of `DELETE /_mock/examples/{id}` (oasmock has no bulk-delete endpoint). Each request has a hard timeout bounded to the `setTimeout`-safe maximum (`2147483647` ms): the timeout aborts the request and fails that attempt even if the transport ignores the abort signal. Successfully deleted IDs (including `404`, already absent) are removed from the ledger; failed IDs stay tracked so a later `clearExamples()` can retry them. IDs added while cleanup is in flight are not part of the snapshot and stay tracked. If any explicit deletion error occurs (neither 2xx nor 404), the returned promise rejects with an `AggregateError` after the remaining attempts settle; each error entry is an `OASMockApiError` whose message names the example and whose `exampleId` carries its ID (with HTTP `status`/`details` when available). Non-object options, invalid concurrency, non-positive/non-integer timeouts, and timeouts above `2147483647` ms reject locally with `OASMockValidationError`.

```typescript
interface IClearExamplesOptions {
  concurrency?: number  // max in-flight DELETEs per batch, default 8
  timeout?: TDuration   // per-delete timeout (ms or e.g. '30s'), default 30000, max 2147483647
}

interface IExampleCleanupResult {
  deleted: string[] // includes already-absent (404) examples
}
```

Deletions run in fixed-size batches of `concurrency`; a slow or hung request in
one batch delays the start of the next (it is not replaced by a queued one).

##### `asyncChannel(address: string, protocol?: TAsyncProtocol): IAsyncChannel`

Binds to an AsyncAPI channel. The address must include the schema prefix as mounted on the server (e.g. `/schema-prefix/user/updates`). `protocol` defaults to `'ws'` (`'http'` and `'signalr'` supported — `'signalr'` targets a channel served by a SignalR hub). Returns a channel facade with `onEvent`, `onInterval`, `onReply`, `push`, `fireEvent`, and `getConsumerList`.

##### `asyncConsumers`

Facade for the connected consumer ledger:

```typescript
sdk.asyncConsumers.getList(): Promise<IConsumer[]>
sdk.asyncConsumers.disconnect(connectionId: string, options?: IDisconnectOptions): Promise<void>
```

##### `state: IStateApi`

Management state API facade (v0.1.3). Namespaces are the server's raw schema prefixes: a leading slash is significant (`'/v1'` addresses `/state//v1`), while trailing slashes are trimmed (`'/v1/'` → `'/v1'`). Namespaces that normalize to `.` or `..` are rejected as URL dot-segments. Omitting/empty addresses the empty namespace (`/state` and `/state/`). `clearNamespace()` with no namespace clears the empty namespace; `clearAll()` clears every namespace. Values pass through to the server, which evaluates runtime expressions against a pre-apply snapshot and supports operators.

`state.set()` validates values locally before any HTTP call: the map must be an object, entries must not be `undefined`, and operator objects (`value`, `increment`, `append`, `merge`) must have valid shapes (`increment` a finite number, `append` an array, `merge` a non-null plain object). Local validation failures reject with `OASMockValidationError`.

```typescript
interface IStateApi {
  list(): Promise<TStateSnapshot>                 // GET /_mock/state (all namespaces)
  get(namespace?: string): Promise<TStateMap>      // GET /_mock/state[/{namespace}]
  set(values: TStateValues, namespace?: string): Promise<void>
  clearNamespace(namespace?: string): Promise<void> // DELETE /_mock/state[/{namespace}]
  clearAll(): Promise<void>                        // DELETE /_mock/state
}

type TStateOperator =
  | { value: unknown }
  | { increment: number }
  | { append: unknown[] }
  | { merge: Record<string, unknown> };

type TStateWriteValue =
  | TStateOperator
  | null
  | string
  | number
  | boolean
  | unknown[]
  | { [key: string]: unknown };

type TStateValues = Record<string, TStateWriteValue>;
```

Plain values replace, `null` deletes, operator objects apply an operation. Invalid operator shapes reject locally with `OASMockValidationError`; server errors (`400`/`413`, etc.) reject with `OASMockApiError`.

```typescript
await sdk.state.set({ greeting: 'hello', 'orders.count': { increment: 1 }, obsolete: null }, '/v1')
const values = await sdk.state.get('/v1')
const all = await sdk.state.list()
await sdk.state.clearNamespace()       // clears the empty namespace
await sdk.state.clearNamespace('/v1')
await sdk.state.clearAll()
```

##### `setExample(conditions: IRequestConditions, exampleData: IResponseData): Promise<string>`

Low‑level method to add a mock example. Returns a promise that resolves with the example ID.

##### `addAsyncExample(params: IAsyncExampleRequest): Promise<string>`

Low‑level method to register an AsyncAPI example from explicit request parameters and return its example ID. Channel builders (`onEvent`, `onInterval`, `onReply`) are the usual interface; use this to construct the request directly. `protocol` defaults to `'ws'` and is included in the normalized request. Local validation errors reject with `OASMockValidationError`.

```typescript
interface IAsyncExampleRequest {
  channel: string;
  protocol?: TAsyncProtocol;
  conditions?: TAsyncConditions;
  interval?: number;
  delay?: TDuration;   // ms or duration string, 0..86400000 ms
  code?: number;
  headers?: Record<string, string | string[]>;
  drop?: TDropKind;
  once?: boolean;
  ttl?: TDuration;     // number = seconds, or duration string
  validate?: boolean;
  payload: unknown;
}

const exampleId = await sdk.addAsyncExample({
  channel: '/schema-prefix/user/updates',
  conditions: { '{$event.name}': 'user.created' },
  payload: { userId: '42' },
})
```

##### `deleteExample(exampleId: string): Promise<void>`

Removes a dynamically added example and its `once` marker, cancelling any recurring (interval) delivery registered under that ID. Success is decided by the HTTP status: `2xx` and `404` (already removed) are treated as success and the ID is untracked from `exampleIds`; any other status rejects with an `OASMockApiError` carrying the example ID in `exampleId`, HTTP `status`, and raw `details` where available. This replaces the earlier body-based `success` check.

##### `fireEvent(name: string, options?: IFireEventOptions): Promise<void>`

Fires a named event (`POST /_mock/events`). Fires are broadcast over all loaded schemas unless `options.global` is explicitly `false`.

```typescript
interface IFireEventOptions {
  payload?: Record<string, unknown>;
  delay?: TDuration;   // ms or duration string; non-negative whole ms, no 24h cap
  global?: boolean;    // default true
}
```

##### `pushToChannel(channel: string, options?: IPushMessageOptions): Promise<void>`

Directly pushes a message to a channel's consumers (targeted via `connectionId` or broadcast).

```typescript
interface IPushMessageOptions {
  connectionId?: string;
  payload?: unknown;   // any JSON value (object, array, or scalar), delivered verbatim
  delay?: TDuration;   // ms or duration string; non-negative whole ms, no 24h cap
}
```

The payload may be any JSON value — object, array, or scalar — delivered verbatim as the channel message / SignalR stream `item`. Object payloads are templated with `{$state.*}`/`{$env.*}`; arrays and scalars pass through untouched.

Example/reply delays share the `0..86400000 ms` (24h) client-side bound. `fireEvent()` and `pushToChannel()` accept any non-negative whole-millisecond delivery delay (numeric values must be integers; duration strings are rounded), matching the server's non-negative integer requirement with no 24h cap.

##### `getConsumerList(channel?: string): Promise<IConsumer[]>`

Returns the currently connected consumers (all channels when `channel` is omitted) as `IConsumer` wrappers.

##### `disconnectConsumer(connectionId: string, options?: IDisconnectOptions): Promise<void>`

Force‑disconnects a consumer. `IDisconnectOptions` accepts `code`, `reason`, and `abrupt` (simulates a network drop).

##### `onEvent(...)`, `onType(...)`, `on(...)`: management stream subscription

Subscribes to the management WebSocket stream. Each distinct normalized filter set opens its own WebSocket lazily on the first subscription and closes it when its last handler is unsubscribed; subscriptions with an identical server filter query share one socket. Unlike a projected union, each socket connects with its exact filters, so the server enforces channel and correlated request filters per subscription set. An unexpected close reconnects with the same filter query, and client-side matching is retained as a secondary exactness check.

Recommended API: `onEvent(event, handler, options?)` for event names, `onType(kind, handler, options?)` for domain/control envelope types, and `on(filters, handler)` for a full filter object. `on(filters, handler)` infers the envelope type when `types` is a single literal type (`types: 'request'` or `types: ['request'] as const`). The legacy `on('push' | 'consumer' | 'schedule', handler, options?)` type selectors are **deprecated** compatibility aliases; use `onType(...)` instead. Any other string passed to `on(...)` is an event name.

Malformed inbound frames (non-string data, invalid JSON, or an invalid envelope shape) are ignored without throwing or interrupting delivery; configure `onStreamDebug` to receive a structured `IStreamDebugRecord` for each ignored frame.

```typescript
// event envelopes by event name (e.g. a fired event 'user.created')
const off = sdk.onEvent('user.created', (envelope: IEventEnvelope) => { ... });
off(); // unsubscribe

// a string outside the legacy aliases is an event name, even when it matches
// an envelope type name such as 'request'
sdk.onEvent('request', (envelope) => { ... });

// domain and control envelope types
sdk.onType('push', (envelope) => { ... });
sdk.onType('consumer', (envelope) => { ... });
sdk.onType('schedule', (envelope) => { ... });
sdk.onType('request', (envelope) => { ... });
sdk.onType('response', (envelope) => { ... });
sdk.onType('example', (envelope) => { ... });
sdk.onType('subscribed', () => { /* stream ready; control frame has no seq */ });

// filter object (types/protocols accept a single value or an array)
const offLifecycle = sdk.on(
  { types: ['request', 'response'], protocols: 'http' },
  (envelope) => {
    if (envelope.type === 'request') console.log(envelope.request?.requestId);
    if (envelope.type === 'response') console.log(envelope.response?.statusCode);
  }
);
const offFiltered = sdk.onType('request', handler, { methods: 'POST', pathPrefixes: '/orders' });

// legacy compatibility aliases (equivalent to onType)
sdk.on('push', (envelope) => { ... });
sdk.on('consumer', (envelope) => { ... });
sdk.on('schedule', (envelope) => { ... });

// any string outside the legacy aliases is an event name (equivalent to onEvent)
sdk.on('user.created', (envelope) => { ... });
```

`onEvent(event, handler, options?)` selects event envelopes by event name, merging `options.events` with `event` and forcing `types` to `['event']`. `onType(kind, handler, options?)` selects exactly one domain or control envelope type (`'push'`, `'consumer'`, `'schedule'`, `'request'`, `'response'`, `'example'`, `'subscribed'`) and forces `types` to `[kind]`. For both, `options` accepts the other `IStreamFilters` fields but omits `types`; any `types` supplied from JavaScript is ignored. `on(filters, handler)` subscribes with a full filter object and may include `types`.

Supported `IStreamFilters` fields mirror the server connect-time filters: `events`, `channels`, `types`, `methods`, `paths`, `pathGlobs`, `pathPrefixes`, `protocols`, `responseCodes`, `bodyFields`, `queryFields`. Values within one filter are ORed and different filters are ANDed; a filter whose field is inapplicable to an envelope does not exclude it. Filter normalization mirrors the server query parser: plural string fields (`types`, `methods`, `paths`, `pathGlobs`, `pathPrefixes`, `protocols`) and `bodyFields`/`queryFields` values are trimmed with empty entries dropped; `channels` keep raw values with empty entries dropped; `events` keep raw values and map `''` to the `*` wildcard. During client-side matching, missing or empty method/protocol values pass those filters (as do absent/empty channels). `protocols` and integer `responseCodes` are validated before connecting. Glob patterns are compiled through a bounded LRU regex cache (512 entries), and correlated request contexts are retained in a bounded cache (1000 entries). The first frame is always a `subscribed` control frame (no `seq`, no replay); domain envelopes (`event`, `push`, `consumer`, `schedule`, `request`, `response`, `example`) declare an optional `seq?: number` and carry a sparse global monotonic sequence when one is assigned. Readiness is per filter connection: `sdk.onType('subscribed', ...)` opens its own filter-set socket and does not guarantee that other filter sockets are ready; include `'subscribed'` (or a glob matching it) in the same filter set's `types` to observe readiness for that connection. A `subscribed` subscriber added to an already-ready shared connection receives the stored control frame. Slow subscribers closed with code `1013` schedule a delayed reconnect and notify `onStreamError`; subscriber handler exceptions are isolated and reported to the same hook without interrupting delivery to other subscribers or reconnection.

`SDKEvent.CONNECT`/`SDKEvent.RECEIVE` are the built‑in trigger names sent as `event` envelopes, but the server only emits them while a matching event-driven subscriber exists (e.g. an `onEvent(SDKEvent.CONNECT)` example). For connection lifecycle use `sdk.onType('consumer', ...)`, which always emits `connected`/`disconnected` envelopes.

##### `getRequestList(options?: IGetRequestHistoryOptions): Promise<IRequestHistoryItem[]>`

Retrieves the request history, optionally filtered by the provided options. v0.1.3 returns newest-first by default (`order: 'asc'` for oldest-first) and includes `protocol`, `direction`, `resolvedPath`, `responseCode`, and `delay` metadata. History items carry an optional, sparse `seq` (`seq?: number`, drawn from the global live-event sequence), which is the cursor used by the exclusive, direction-aware `fromSeq` option. Fields the server schema marks optional are returned only when present — the SDK no longer fabricates `ts`/`url`/`method`/`headers` defaults. Malformed request-history options (non-object options, invalid relative time strings, or non-string `bodyFields`/`queryFields` entries) are locally validated and reject with `OASMockValidationError`; malformed server records and API errors reject with `OASMockApiError`. Management calls under `/_mock/*` are not recorded.

AsyncAPI exchanges are returned with `method: 'async'`. This is an intentional v0.1.3
widening of `IRequestHistoryItem.method` from `TMethod` to `THistoryMethod`; see
[History method migration](#history-method-migration).

##### `getLastRequest(options?: IGetRequestHistoryOptions): Promise<IRequestHistoryItem | undefined>`

Retrieves the most recent matching request from the history (always requests `order: 'desc'`, `limit: 1`, ignoring caller-supplied `order`/`limit`/`offset`). Its result uses the same `THistoryMethod` union as `getRequestList()`.

##### History method migration

`IGetRequestHistoryOptions.method` accepts `'async'` as well as HTTP verbs. HTTP-only
handling of returned records should narrow explicitly:

```typescript
import type { IRequestHistoryItem, THistoryMethod, TMethod } from 'oasmock-sdk';

function isHttpMethod(method: THistoryMethod): method is TMethod {
  return method !== 'async';
}

// Narrowing before HTTP-only use (method is optional on history items)
if (request.method !== undefined && isHttpMethod(request.method)) {
  const method: TMethod = request.method;
  // ...
} else {
  // request.method === 'async' or omitted by the server
}

// Handler-table lookup
const handlers: Record<TMethod, (item: IRequestHistoryItem) => void> = { /* ... */ };
if (request.method !== undefined && isHttpMethod(request.method)) {
  handlers[request.method](request);
} else {
  // handle async/missing method explicitly
}
```

Exhaustive HTTP switches must add an `'async'` branch (or a default) before the
`never` check. This tightening is intentional: a filtered history response can contain
both HTTP and AsyncAPI records, so `method` cannot safely stay `TMethod`.

##### Static `toConditionKey(type: string, value: string): string`

Utility to create a runtime-expression condition key (e.g., `'query'`, `'id'` → `'{$request.query.id}'`, `'event'`, `'name'` → `'{$event.name}'`). See [runtime expressions](https://github.com/mamonth/oasmock/blob/main/docs/extensions.md) for supported types.

### Interface `IAsyncChannel`

```typescript
interface IAsyncChannel {
  onEvent(event: SDKEvent | string): IAsyncEventExample;
  onInterval(timer: TDuration): IAsyncExample;
  onReply(): IAsyncReplyExample;
  push(payload: unknown, options?: Omit<IPushMessageOptions, 'payload'>): Promise<void>;
  fireEvent(name: string, opts?: IFireEventOptions): Promise<void>;
  getConsumerList(): Promise<IConsumer[]>;
}

interface IAsyncReplyExample {
  withConditions(conditions: TAsyncConditions): this;
  withDelay(timer: TDuration): this;
  withDrop(drop: TDropKind): this;
  respondWith(response: IAsyncReplyResponse): Promise<string>;
  respondWithOnce(response: IAsyncReplyResponse): Promise<string>;
}
```

### Async example builders

```typescript
interface IAsyncExample {
  withConditions(conditions: TAsyncConditions): this; // rejects on interval examples
  push(payload: unknown, opts?: IAsyncPushOptions): Promise<string>;
}

interface IAsyncEventExample extends IAsyncExample {
  withDelay(timer: TDuration): this;
  pushOnce(payload: unknown, opts?: Omit<IAsyncPushOptions, 'once'>): Promise<string>; // one-shot; marker consumed at match time
}

interface IAsyncPushOptions {
  ttl?: TDuration;    // number = seconds, or duration string
  validate?: boolean;
  once?: boolean;     // consumed atomically at match time; non-matches do not consume
}
```

Notes:

- Concrete event names pin the identity to `{$event.name}` (must be a template-free non-empty literal). `SDKEvent.ANY` is supported when conditions supply an event context (e.g. `{$event.data}` or `{$event.<field>}`); wildcard identity is validated locally before registration.
- `{$event.<field>}` selects a payload field; `{$event.data}` is the whole payload. Per-connection conditions (`{$connection.id|channel|path|query.*|header.*}`) act as a recipient filter and are evaluated at delivery; without them delivery broadcasts.
- `onReply()` registers an AsyncAPI dynamic reply. Reply conditions use `{$request.*}`, `{$message.*}`, or `{$channel.*}` (optionally combined with `{$connection.*}` on WS/SignalR; rejected on HTTP); omitting conditions registers an unconditional reply. Dynamic replies take precedence over static spec replies. Reply context keys/values support embedded string templates; `{$event.name}` identity values containing templates are rejected.
- `delay` accepts integer ms or a duration string (`500ms`, `2s`, `1m`; rounded to whole ms) within `0..86400000 ms`; `drop` (`reset|close`) is valid only on response/reply examples, never emission/interval examples. Builders defer delay/drop validation to terminal `push()`/`respondWith()`/`respondWithOnce()` calls, matching condition validation timing. Sync `IResponseData` accepts both delay and drop and now accepts `ttl` as seconds or a duration string (whole seconds); reply examples configure `delay`/`drop` only through the builder's `withDelay()`/`withDrop()` methods, and their response data uses `IAsyncReplyResponse` (without `delay`/`drop`). Response header arrays are normalized to a single comma-separated string value.
- Interval examples are single‑trigger: `withConditions` throws, and `interval` requires a positive whole millisecond value.
- The low-level `addAsyncExample()` applies the same local validation and normalization as the builders: `delay`/`ttl` are resolved, `interval` is validated, non-empty conditions must be valid event- or reply-context conditions, and `drop` is rejected on interval/emission/event-context examples. Local validation errors are `OASMockValidationError`.
- `once` (via `pushOnce`/`respondWithOnce`, the `once` option, or `x-mock-once`) marks an example one-time. The once marker is consumed atomically at match time, globally across connections and for both dynamic and static examples, before rendering/scheduling; render errors, cancellation, or failure keep it consumed, while non-matching/condition-failure evaluations do not consume it.
- `deleteExample(id)` removes sync/async/reply examples and their `once` markers, and stops periodic (interval) delivery.

### `IConsumer`

```typescript
interface IConsumerStream {
  connectionId?: string;
  invocationId?: string;
  streamId?: string;
}

interface IConsumer {
  connectionId: string;
  channel: string;
  protocol: 'ws' | 'signalr';
  streams?: IConsumerStream[];
  path?: string;   // concrete SignalR hub upgrade path (incl. per-account path params)
  disconnect(options?: IDisconnectOptions): Promise<void>;
  push(payload: unknown): Promise<void>;
}
```

`getList()`/`getConsumerList()` return a point‑in‑time snapshot; `disconnect()`/`push()` issue fresh server calls each time. Malformed consumer records — missing or empty `connectionId`/`channel` or invalid `protocol` — reject with `OASMockApiError` instead of being coerced to empty values, even where the generated API schema marks fields optional. The optional `path` field is present on SignalR consumers and carries the concrete hub upgrade path (including captured path‑parameter values such as a per‑account `accountId` segment), enabling a targeted push to select one logical account's connections on a shared hub channel.

### Management stream envelopes

```typescript
type IManageEnvelope =
  | ISubscribedEnvelope // { type: 'subscribed', ts? } (first frame, no seq)
  | IEventEnvelope      // { type: 'event',    seq?, ... }
  | IPushEnvelope       // { type: 'push',     seq?, ... }
  | IConsumerEnvelope   // { type: 'consumer', seq?, path/query/headers/closeCode/closeReason ... }
  | IScheduleEnvelope   // { type: 'schedule', seq?, ... }
  | IRequestEnvelope    // { type: 'request',  seq?, request: { action: 'accepted', requestId, ... } }
  | IResponseEnvelope   // { type: 'response', seq?, response: { action: 'sent', requestId, statusCode, ... } }
  | IExampleEnvelope;   // { type: 'example',  seq?, example: { action: 'picked', exampleId, ... } }
```

Stream filters (`IStreamFilters`): `events`, `channels`, `types`, `methods`, `paths`, `pathGlobs`, `pathPrefixes`, `protocols`, and `responseCodes` accept a single value or an array; `bodyFields` and `queryFields` map each field name to a single value or an array of values. Filter normalization mirrors server parity (trim plural/field-map values and drop empties; map `events` `''` to `*`; drop empty channels; empty method/protocol values pass matching), and glob matching uses a bounded LRU regex cache. The SDK history option type (`IGetRequestHistoryOptions.bodyFields`/`queryFields`) accepts a single string per field only, matching the OpenAPI history schema; array values are rejected locally with `OASMockValidationError`.

Shapes follow the [AsyncAPI control spec](https://github.com/mamonth/oasmock/blob/main/api/asyncapi.yaml).

### Class `MockSDKRequest`

Builder for defining a mock example with chainable condition methods.

#### Properties

- `conditions: IRequestConditions` – the accumulated conditions.
- `readonly sdk: MockSDK` – reference to the parent SDK instance.

#### Methods

##### `withHeaders(headers: HeaderRecord): this`

Adds header conditions.

##### `withSearchParams(params: URLSearchParamsInit): this`

Adds query parameter conditions.

##### `withCookies(cookies: CookieRecord): this`

Adds cookie conditions.

##### `respondWith(responseData: IResponseData): Promise<string>`

Adds the example with the given response data. Returns the example ID.

##### `respondWithOnce(responseData: IResponseData): Promise<string>`

Adds a one‑time example (`once: true`) and returns the example ID. The once marker is consumed atomically at match time, even if rendering or scheduling is cancelled or fails; non-matches do not consume it.

## Type Definitions

```typescript
type TMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE' | 'HEAD' | 'OPTIONS';

type TAsyncProtocol = 'ws' | 'http' | 'signalr';

/** ms-based for delay/interval; seconds-based for ttl — number = server-native unit */
type TDuration = number | string;

interface IResponseData {
  once?: boolean;
  validate?: boolean;
  ttl?: TDuration;     // number = seconds, or duration string (whole seconds)
  code?: number;
  body?: string | number | boolean | unknown[] | { [key: string]: unknown };
  headers?: Record<string, string | string[]>; // string arrays are joined with ', ' on the wire
  delay?: TDuration;   // local delay for sync responses; integer ms or duration string, 0..86400000 ms
  drop?: TDropKind;    // 'reset' | 'close'; sync response examples only
}

type IAsyncReplyResponse = Omit<IResponseData, 'delay' | 'drop'>;

interface IRequestConditions {
  path: string;
  method?: TMethod;
  [key: string]: unknown;
}

interface IRequestHistoryItem {
  seq?: number;                  // optional, sparse; cursor used by fromSeq
  ts?: number;
  url?: string;
  method?: THistoryMethod;       // TMethod | 'async'
  protocol?: TProtocol;          // 'http' | 'ws' | 'signalr'
  direction?: 'in' | 'out';
  resolvedPath?: string;
  responseCode?: number;
  delay?: number;
  body?: string | number | boolean | unknown[] | { [key: string]: unknown };
  headers?: Record<string, string | string[]>;
}

interface IGetRequestHistoryOptions {
  path?: string;
  pathGlob?: string;
  pathPrefix?: string;
  method?: THistoryMethod;
  protocol?: TProtocol;
  responseCode?: number;
  bodyFields?: Record<string, string>;
  queryFields?: Record<string, string>;
  order?: 'asc' | 'desc';        // newest first by default
  fromSeq?: number;              // exclusive, direction-aware cursor
  limit?: number;
  offset?: number;
  since?: number | string;  // milliseconds or relative string (e.g. '-10s')
  till?: number | string;   // milliseconds or relative string (e.g. '+2h')
}

type HeaderRecord = Record<string, string | string[]>;

type CookieRecord = Record<string, string>;

type URLSearchParamsInit =
  | URLSearchParams
  | string
  | Record<string, string | readonly string[]>
  | Iterable<[string, string]>;
```

The semantics of `once`, `validate`, `ttl`, `code`, and conditions mirror the server's [`AddExampleRequest`](https://github.com/mamonth/oasmock/blob/main/api/openapi.yaml).

## Error Handling

SDK methods reject with typed errors:

- `OASMockApiError` — HTTP/API failures and malformed server responses. Server validation errors (`400`/`413`, etc.) carry the server message in `error.message`, the HTTP `status`, and the raw `details` payload. `deleteExample()` and `clearExamples()` failures are also `OASMockApiError` instances naming the example, with `exampleId` set to the failed example ID and `status`/`details` when available; both continue to treat `404` as already-removed success. Malformed server records (e.g. history/consumer records) also reject with `OASMockApiError`.
- `OASMockValidationError` — local input validation failures before any network request (invalid durations/ttl/delay, non-string namespaces, malformed conditions/options/field maps, async options, state operator shapes, history field filters, timeouts above `2147483647` ms, empty IDs/names).
- `AggregateError` — `clearExamples()` partial failures (and `runInScope()` when both the scenario and cleanup fail); `clearExamples()` entries are `OASMockApiError` instances with `exampleId` set to the failed example ID. Successfully deleted IDs are already removed from the ledger; failed IDs remain tracked.

`OASMockApiError` and `OASMockValidationError` are exported from the package root.