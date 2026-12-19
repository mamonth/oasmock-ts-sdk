import type { IManageEnvelope } from '../../types';
import type { IStreamRequestContext } from './request-context-cache';

export type TEnvelopeType = IManageEnvelope['type'];

type EnvelopeByType<T extends TEnvelopeType> = Extract<IManageEnvelope, { type: T }>;
type ContextLookup = (requestId: string | undefined) => IStreamRequestContext | undefined;

export const STREAM_HOST_TYPES = [
  'push',
  'consumer',
  'schedule',
  'request',
  'response',
  'example',
] as const;

export const STREAM_CONTROL_TYPE = 'subscribed' as const;

export const STREAM_SELECTOR_TYPES = [...STREAM_HOST_TYPES, STREAM_CONTROL_TYPE] as const;

interface IEnvelopeMetadata<T extends TEnvelopeType> {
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

type EnvelopeMetadataMap = {
  [K in TEnvelopeType]: IEnvelopeMetadata<K>;
};

const ENVELOPE_METADATA: EnvelopeMetadataMap = {
  subscribed: {},
  event: {},
  push: {
    channel: (envelope) => envelope.push.channel,
  },
  consumer: {
    action: (envelope) => envelope.consumer.action,
    channel: (envelope) => envelope.consumer.channel,
    protocol: (envelope) => envelope.consumer.protocol,
    expandQueryType: true,
  },
  schedule: {
    action: (envelope) => envelope.schedule.action,
    channel: (envelope) => envelope.schedule.channel,
    expandQueryType: true,
  },
  request: {
    action: (envelope) => envelope.request.action,
    protocol: (envelope) => envelope.request.protocol,
    requestId: (envelope) => envelope.request.requestId,
    ownRequestContext: (envelope) => ({
      method: envelope.request.method,
      path: envelope.request.path,
      resolvedPath: envelope.request.resolvedPath,
      protocol: envelope.request.protocol,
      query: envelope.request.query,
      body: envelope.request.body,
      rawBody: envelope.request.rawBody,
    }),
    expandQueryType: true,
  },
  response: {
    action: (envelope) => envelope.response.action,
    protocol: (_envelope, context) => context?.protocol,
    requestId: (envelope) => envelope.response.requestId,
    lookupRequestContext: (envelope, lookup) => lookup(envelope.response.requestId),
    expandQueryType: true,
    requestContextActions: ['sent'],
  },
  example: {
    action: (envelope) => envelope.example.action,
    channel: (envelope) => envelope.example.channel,
    protocol: (envelope, context) => envelope.example.protocol ?? context?.protocol,
    requestId: (envelope) => envelope.example.requestId,
    lookupRequestContext: (envelope, lookup) => lookup(envelope.example.requestId),
    expandQueryType: true,
    requestContextActions: ['picked'],
  },
};

export const STREAM_ENVELOPE_TYPES: readonly TEnvelopeType[] = Object.keys(
  ENVELOPE_METADATA
) as TEnvelopeType[];

export interface IRequestContextCaptureTarget {
  readonly type: TEnvelopeType;
  readonly action: string;
}

export const REQUEST_CONTEXT_CAPTURE_TARGETS: readonly IRequestContextCaptureTarget[] =
  STREAM_ENVELOPE_TYPES.flatMap((type) =>
    (ENVELOPE_METADATA[type].requestContextActions ?? []).map((action) => ({ type, action }))
  );

type IEnvelopeDescriptor = IEnvelopeMetadata<TEnvelopeType>;

function isEnvelopeType(type: string): type is TEnvelopeType {
  return Object.hasOwn(ENVELOPE_METADATA, type);
}

function descriptorFor(envelope: IManageEnvelope): IEnvelopeDescriptor | undefined {
  if (!isEnvelopeType(envelope.type)) return undefined;
  return ENVELOPE_METADATA[envelope.type] as unknown as IEnvelopeDescriptor;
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
  const metadata = isEnvelopeType(pattern)
    ? (ENVELOPE_METADATA[pattern] as unknown as IEnvelopeDescriptor)
    : undefined;
  return metadata?.expandQueryType ? `${pattern}.*` : pattern;
}

export const REQUEST_ACCEPTED_TYPE = 'request.accepted';
export const REQUEST_CAPTURE_TYPE = expandQueryTypePattern('request');
