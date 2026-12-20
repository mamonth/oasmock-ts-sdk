import type { IManageEnvelope } from '../../types';
import { isRecord } from '../guards';
import type { IStreamRequestContext } from './request-context-cache';

export type TEnvelopeType = IManageEnvelope['type'];
export type TStreamHostType = Exclude<TEnvelopeType, 'event' | 'subscribed'>;

type EnvelopeByType<T extends TEnvelopeType> = Extract<IManageEnvelope, { type: T }>;
type ContextLookup = (requestId: string | undefined) => IStreamRequestContext | undefined;

interface IEnvelopeMetadata<T extends TEnvelopeType> {
  readonly host?: true;
  readonly payloadKey?: keyof EnvelopeByType<T> & string;
  readonly action?: (envelope: EnvelopeByType<T>) => string | undefined;
  readonly channel?: (envelope: EnvelopeByType<T>) => string | undefined;
  readonly protocol?: (
    envelope: EnvelopeByType<T>,
    context?: IStreamRequestContext
  ) => string | undefined;
  readonly requestId?: (envelope: EnvelopeByType<T>) => string | undefined;
  readonly ownRequestContext?: (envelope: EnvelopeByType<T>) => IStreamRequestContext;
  readonly lookupRequestContext?: (
    envelope: EnvelopeByType<T>,
    lookup: ContextLookup
  ) => IStreamRequestContext | undefined;
  readonly expandQueryType?: true;
  readonly requestContextActions?: readonly string[];
}

type EnvelopeMetadataMap = { [K in TEnvelopeType]: IEnvelopeMetadata<K> };

const ENVELOPE_METADATA = {
  subscribed: {},
  event: {
    payloadKey: 'event',
  },
  push: {
    host: true,
    payloadKey: 'push',
    channel: (envelope) => envelope.push.channel,
  },
  consumer: {
    host: true,
    payloadKey: 'consumer',
    action: (envelope) => envelope.consumer.action,
    channel: (envelope) => envelope.consumer.channel,
    protocol: (envelope) => envelope.consumer.protocol,
    expandQueryType: true,
  },
  schedule: {
    host: true,
    payloadKey: 'schedule',
    action: (envelope) => envelope.schedule.action,
    channel: (envelope) => envelope.schedule.channel,
    expandQueryType: true,
  },
  request: {
    host: true,
    payloadKey: 'request',
    action: (envelope) => envelope.request.action,
    protocol: (envelope) => envelope.request.protocol,
    requestId: (envelope) => envelope.request.requestId,
    ownRequestContext: (envelope) => ({
      method: envelope.request.method,
      path: envelope.request.path,
      resolvedPath: envelope.request.resolvedPath,
      protocol: envelope.request.protocol,
      query: envelope.request.query,
      ...(envelope.request.headers !== undefined ? { headers: envelope.request.headers } : {}),
      body: envelope.request.body,
      rawBody: envelope.request.rawBody,
    }),
    expandQueryType: true,
  },
  response: {
    host: true,
    payloadKey: 'response',
    action: (envelope) => envelope.response.action,
    protocol: (_envelope, context) => context?.protocol,
    requestId: (envelope) => envelope.response.requestId,
    lookupRequestContext: (envelope, lookup) => lookup(envelope.response.requestId),
    expandQueryType: true,
    requestContextActions: ['sent'],
  },
  example: {
    host: true,
    payloadKey: 'example',
    action: (envelope) => envelope.example.action,
    channel: (envelope) => envelope.example.channel,
    protocol: (envelope, context) => envelope.example.protocol ?? context?.protocol,
    requestId: (envelope) => envelope.example.requestId,
    lookupRequestContext: (envelope, lookup) => lookup(envelope.example.requestId),
    expandQueryType: true,
    requestContextActions: ['picked'],
  },
} satisfies EnvelopeMetadataMap;

export const STREAM_CONTROL_TYPE = 'subscribed' as const;

export const STREAM_ENVELOPE_TYPES: readonly TEnvelopeType[] = Object.keys(
  ENVELOPE_METADATA
) as TEnvelopeType[];

function metadataForType(type: TEnvelopeType): IEnvelopeMetadata<TEnvelopeType> {
  return ENVELOPE_METADATA[type] as IEnvelopeMetadata<TEnvelopeType>;
}

export const STREAM_HOST_TYPES: readonly TStreamHostType[] = STREAM_ENVELOPE_TYPES.filter(
  (type) => metadataForType(type).host === true
) as TStreamHostType[];

export const STREAM_SELECTOR_TYPES: readonly (TStreamHostType | typeof STREAM_CONTROL_TYPE)[] = [
  ...STREAM_HOST_TYPES,
  STREAM_CONTROL_TYPE,
];

/**
 * Set view of STREAM_ENVELOPE_TYPES for fast membership checks.
 */
export const STREAM_ENVELOPE_TYPE_SET: ReadonlySet<string> = new Set(STREAM_ENVELOPE_TYPES);

/**
 * Set view of STREAM_SELECTOR_TYPES for fast membership checks.
 */
export const STREAM_SELECTOR_TYPE_SET: ReadonlySet<string> = new Set(STREAM_SELECTOR_TYPES);

export interface IRequestContextCaptureTarget {
  readonly type: TEnvelopeType;
  readonly action: string;
}

export const REQUEST_CONTEXT_CAPTURE_TARGETS: readonly IRequestContextCaptureTarget[] =
  STREAM_ENVELOPE_TYPES.flatMap((type) =>
    (metadataForType(type).requestContextActions ?? []).map((action) => ({ type, action }))
  );

function isEnvelopeType(type: string): type is TEnvelopeType {
  return Object.hasOwn(ENVELOPE_METADATA, type);
}

function descriptorForType(type: TEnvelopeType): IEnvelopeMetadata<TEnvelopeType> {
  return metadataForType(type);
}

function descriptorFor(envelope: IManageEnvelope): IEnvelopeMetadata<TEnvelopeType> | undefined {
  if (!isEnvelopeType(envelope.type)) return undefined;
  return descriptorForType(envelope.type);
}

/**
 * Validates the minimal inbound envelope shape before dispatch. Payload keys
 * are derived from ENVELOPE_METADATA and shared with envelope extraction.
 */
export function malformedEnvelopeReason(value: unknown): string | undefined {
  if (!isRecord(value)) return 'expected a JSON object';
  if (typeof value.type !== 'string') return 'expected a string type';
  if (!isEnvelopeType(value.type)) return `unknown envelope type: ${value.type}`;
  const payloadKey = descriptorForType(value.type).payloadKey;
  if (payloadKey && !isRecord(value[payloadKey])) {
    return `expected ${payloadKey} to be an object`;
  }
  return undefined;
}

export function extractEnvelopeAction(envelope: IManageEnvelope): string | undefined {
  return descriptorFor(envelope)?.action?.(envelope);
}

export function resolveCanonicalEnvelopeType(envelope: IManageEnvelope): string {
  const action = extractEnvelopeAction(envelope);
  return action ? `${envelope.type}.${action}` : envelope.type;
}

export function extractEnvelopeChannel(envelope: IManageEnvelope): string | undefined {
  return descriptorFor(envelope)?.channel?.(envelope);
}

export function resolveEnvelopeProtocol(
  envelope: IManageEnvelope,
  context?: IStreamRequestContext
): string | undefined {
  return descriptorFor(envelope)?.protocol?.(envelope, context);
}

export function extractEnvelopeRequestId(envelope: IManageEnvelope): string | undefined {
  return descriptorFor(envelope)?.requestId?.(envelope);
}

export function extractEnvelopeOwnRequestContext(
  envelope: IManageEnvelope
): IStreamRequestContext | undefined {
  return descriptorFor(envelope)?.ownRequestContext?.(envelope);
}

export function supportsEnvelopeRequestFilters(envelope: IManageEnvelope): boolean {
  const metadata = descriptorFor(envelope);
  return Boolean(metadata?.ownRequestContext || metadata?.lookupRequestContext);
}

export function resolveEnvelopeRequestContext(
  envelope: IManageEnvelope,
  lookup: ContextLookup
): IStreamRequestContext | undefined {
  const metadata = descriptorFor(envelope);
  if (!metadata) return undefined;
  if (metadata.ownRequestContext) return metadata.ownRequestContext(envelope);
  return metadata.lookupRequestContext?.(envelope, lookup);
}

export function expandQueryTypePattern(pattern: string): string {
  const metadata = isEnvelopeType(pattern) ? descriptorForType(pattern) : undefined;
  return metadata?.expandQueryType ? `${pattern}.*` : pattern;
}

export const REQUEST_ACCEPTED_TYPE = 'request.accepted';
export const REQUEST_CAPTURE_TYPE = expandQueryTypePattern('request');
