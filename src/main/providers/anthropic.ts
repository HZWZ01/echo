// Claude through the official Anthropic SDK, with the person's own API key
// (billed to their Claude Console account).

import Anthropic from '@anthropic-ai/sdk';
import type { BuiltPrompt } from '../../shared/prompt';
import type { SecretStore } from '../secrets';
import { KeyedProvider } from './keyed';
import { ProviderError } from './types';

export const DEFAULT_CLAUDE_MODEL = 'claude-opus-5-5';
/** Models that accept server-side refusal fallbacks (`fallbacks: "default"`). */
const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5']);

export class AnthropicProvider extends KeyedProvider {
  private client?: { key: string; client: Anthropic };
  constructor(secrets: SecretStore) {
    super('anthropic-key', secrets);
  }
  private sdk() {
    const key = this.requireKey();
    if (this.client?.key !== key) this.client = { key, client: new Anthropic({ apiKey: key, timeout: 90000, maxRetries: 0, baseURL: 'https://api.anthropic.com', fetchOptions: { redirect: 'error' } }) };
    return this.client.client;
  }

  protected async fetchModels() {
    const out: { id: string; label: string }[] = [];
    for await (const m of this.sdk().models.list({}, { timeout: 15000 })) out.push({ id: m.id, label: m.display_name || m.id });
    return out;
  }

  async generate(prompt: BuiltPrompt, opts: { model: string; signal: AbortSignal }) {
    const model = opts.model || DEFAULT_CLAUDE_MODEL;
    const fallback = FALLBACK_MODELS.has(model);
    let msg;
    try {
      msg = await this.sdk().beta.messages.create(
        {
          model,
          max_tokens: 16000,
          system: prompt.instructions,
          messages: [{ role: 'user', content: prompt.user }],
          ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
        },
        { signal: opts.signal },
      );
    } catch (e) {
      if (e instanceof Anthropic.APIError) {
        const body: any = e.error;
        throw new ProviderError(body?.error?.message ?? e.message, body?.error?.type, e.status);
      }
      throw e;
    }
    if (msg.stop_reason === 'refusal') throw new ProviderError('model declined', 'refusal');
    if (msg.stop_reason === 'max_tokens') throw new ProviderError('response incomplete', 'length');
    const answer = msg.content.map(b => (b.type === 'text' ? b.text : '')).join('').trim();
    if (!answer) throw new ProviderError('Empty model response', 'empty');
    return answer;
  }
}
