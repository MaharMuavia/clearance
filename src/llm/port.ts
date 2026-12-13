/**
 * The one way Clearance talks to a model. The call is two pieces of text in and one piece
 * of text out. There is no parameter for tools, so no model behind this port can be offered
 * one: whatever it replies is only ever read as text and checked against a fixed form.
 */

export type LlmPurpose = 'context' | 'injection' | 'impact' | 'arbiter';

export interface LlmCall {
  /** Which seat on the board is asking. Used for logs and tests; never sent to the model. */
  purpose: LlmPurpose;
  model: string;
  system: string;
  user: string;
  maxOutputTokens: number;
}

export interface LlmReply {
  text: string;
  /** Null when the platform did not report usage for the call. */
  inputTokens: number | null;
  outputTokens: number | null;
}

export interface ModelPrice {
  inputCreditsPerMillion: number;
  outputCreditsPerMillion: number;
}

export interface LlmPort {
  chat(call: LlmCall): Promise<LlmReply>;
  /** The current price of a model, or null when the platform does not list it. */
  pricing(model: string): Promise<ModelPrice | null>;
}
