import { errorMessage } from '../../errors';
import type { IManageEnvelope, IStreamDebugRecord, TStreamDebugLogger } from '../../types';
import { malformedEnvelopeReason } from './envelope-metadata';

/**
 * Parses inbound management stream frames and reports ignored malformed
 * frames through the diagnostic hook without throwing.
 */
export class EnvelopeStreamParser {
  constructor(private readonly onDebug?: TStreamDebugLogger) {}

  parse(event: unknown): IManageEnvelope | undefined {
    const data = (event as { data?: unknown } | null)?.data;
    if (typeof data !== 'string') {
      this.notifyDebug({
        event: 'inbound-frame-ignored',
        reason: 'unsupported-data',
        message: `Ignoring management stream frame with non-string data (${typeof data})`,
        data,
      });
      return undefined;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch (error) {
      this.notifyDebug({
        event: 'inbound-frame-ignored',
        reason: 'invalid-json',
        message: `Ignoring management stream frame with invalid JSON: ${errorMessage(error)}`,
        data,
        error,
      });
      return undefined;
    }

    const malformed = malformedEnvelopeReason(parsed);
    if (malformed) {
      this.notifyDebug({
        event: 'inbound-frame-ignored',
        reason: 'invalid-envelope',
        message: `Ignoring management stream frame with invalid envelope: ${malformed}`,
        data: parsed,
      });
      return undefined;
    }

    return parsed as IManageEnvelope;
  }

  private notifyDebug(record: IStreamDebugRecord): void {
    try {
      this.onDebug?.(record);
    } catch {
      // A diagnostic hook must not break dispatch or reconnection.
    }
  }
}
