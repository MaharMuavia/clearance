import { chat, list } from '@forge/llm';
import type { LlmPort } from '../../src/llm/port';

/**
 * Forge LLMs behind the port. Checked against @forge/llm 1.1.1 and the Forge LLMs reference
 * on 13 Dec 2026 (docs/VERIFIED.md): the system prompt is a message with role "system",
 * the reply text is in choices[0].message.content, and usage is reported per call.
 * `tools` and `tool_choice` are never set. Temperature is not set either: the current Claude
 * models on Forge reject it.
 */
export const forgeLlm: LlmPort = {
  async chat(call) {
    const response = await chat({
      model: call.model,
      messages: [
        { role: 'system', content: call.system },
        { role: 'user', content: call.user },
      ],
      max_completion_tokens: call.maxOutputTokens,
    });
    const content = response.choices[0]?.message.content;
    const text = typeof content === 'string' ? content : (content ?? []).map((part) => part.text).join('');
    return {
      text,
      inputTokens: response.usage?.input_tokens ?? null,
      outputTokens: response.usage?.output_tokens ?? null,
    };
  },

  async pricing(model) {
    const { models } = await list();
    const found = models.find((item) => item.model === model);
    if (found === undefined) return null;
    return {
      inputCreditsPerMillion: found.pricing.inputCreditsPerMillionTokens,
      outputCreditsPerMillion: found.pricing.outputCreditsPerMillionTokens,
    };
  },
};

/** The models the platform offers right now: ids, status and price. Costs nothing to call. */
export async function listModels(): Promise<Array<{ model: string; status: string; inputCredits: number; outputCredits: number }>> {
  const { models } = await list();
  return models.map((item) => ({
    model: item.model,
    status: item.status,
    inputCredits: item.pricing.inputCreditsPerMillionTokens,
    outputCredits: item.pricing.outputCreditsPerMillionTokens,
  }));
}
