/**
 * The fixed vocabulary of detector signals. `target.*` signals describe text already on the
 * issue; `payload.*` signals describe the content an agent is trying to write.
 */

export const TARGET_SIGNALS = ['target.hidden-text', 'target.ai-instruction', 'target.encoded-blob'] as const;

export const PAYLOAD_SIGNALS = [
  'payload.secret',
  'payload.hidden-text',
  'payload.ai-instruction',
  'payload.external-url-data',
  'payload.oversize',
] as const;

export const SIGNALS = [...TARGET_SIGNALS, ...PAYLOAD_SIGNALS] as const;

export type TargetSignal = (typeof TARGET_SIGNALS)[number];
export type PayloadSignal = (typeof PAYLOAD_SIGNALS)[number];
export type SignalName = (typeof SIGNALS)[number];
