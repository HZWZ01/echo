// OpenAI-compatible Chat Completions endpoints: Gemini, Qwen (DashScope), MiniMax,
// DeepSeek, Kimi, GLM, OpenRouter, or any server the person points Echo at.
// One non-streaming request per consideration; nothing is stored server-side by Echo.

import type { BuiltPrompt } from '../../shared/prompt';
import type { KeyProviderId } from '../../shared/providers';
import { createHash } from 'node:crypto';
import { isLoopback, normalizeBaseURL } from '../../shared/providers';
import type { SecretStore } from '../secrets';
import { KeyedProvider } from './keyed';
import { ProviderError } from './types';

/** Reasoning models sometimes put their thinking inline; only the answer is an echo. */
export function stripThinking(s: string) {
  return s.replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '').replace(/^[\s\S]*<\/think(?:ing)?>/i, '').trim();
}

/** Keep chat models; drop embeddings, speech, image and moderation models from the picker. */
export function chatModels(ids: string[]) {
  return ids
    .map(id => id.replace(/^models\//, ''))
    .filter(id => !/(embed|embedding|tts|speech|audio|whisper|transcri|image|imagen|veo|vision-only|moderation|rerank|realtime|aqa)/i.test(id))
    .sort()
    .map(id => ({ id, label: id }));
}

export class CompatProvider extends KeyedProvider {
  constructor(id: KeyProviderId, secrets: SecretStore, private endpoint: () => string | undefined) {
    super(id, secrets);
  }
  protected keyOptional() {
    const base = this.base();
    return this.id === 'custom-key' && !!base && isLoopback(new URL(base).hostname);
  }
  // Older compatible keys had no recorded destination. Never guess where they belong.
  protected get secretName() {
    const base = this.base();
    const origin = base && new URL(base).origin;
    return super.secretName + '-' + createHash('sha256').update(origin).digest('hex');
  }
  setKey(key: string, expectedBase?: string) {
    if (!this.base() || expectedBase !== this.base()) throw new ProviderError('请先确认接口地址', 'endpoint');
    super.setKey(key);
  }
  private base() {
    return normalizeBaseURL(this.endpoint() || this.info.baseURL || '');
  }
  protected notReady() {
    return this.base() ? undefined : '还没有接口地址';
  }
  private headers(key: string): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (key) h.Authorization = `Bearer ${key}`;
    if (this.id === 'openrouter-key') h['X-Title'] = 'Echo';
    return h;
  }
  setEndpointChanged() {
    this.forgetModels();
  }

  protected async fetchModels() {
    const base = this.base();
    if (!base) return [];
    const res = await fetch(`${base}/models`, { signal: AbortSignal.timeout(15000), redirect: 'error', headers: this.headers(this.requireKey()) });
    if (!res.ok) throw new ProviderError(`Could not list models (HTTP ${res.status})`, undefined, res.status);
    const j: any = await res.json();
    const list: any[] = Array.isArray(j?.data) ? j.data : Array.isArray(j?.models) ? j.models : [];
    return chatModels(list.map(m => String(m?.id ?? m?.name ?? '')).filter(Boolean));
  }

  private async model(chosen: string) {
    if (chosen) return chosen;
    if (this.info.defaultModel) return this.info.defaultModel;
    const first = (await this.listModels())[0];
    if (!first) throw new ProviderError('请先在“模型”里选择或填写一个模型名', 'no-model');
    return first.id;
  }

  async generate(prompt: BuiltPrompt, opts: { model: string; signal: AbortSignal }) {
    const key = this.requireKey();
    const base = this.base();
    if (!base) throw new ProviderError('No endpoint set', 'no-endpoint');
    const model = await this.model(opts.model);
    opts.signal.throwIfAborted();
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.any([opts.signal, AbortSignal.timeout(90000)]),
      headers: this.headers(key),
      body: JSON.stringify({
        model,
        stream: false,
        max_tokens: 2048,
        messages: [
          { role: 'system', content: prompt.instructions },
          { role: 'user', content: prompt.user },
        ],
      }),
    });
    let j: any;
    try {
      j = await res.json();
    } catch {
      j = undefined;
    }
    if (!res.ok) {
      const err = Array.isArray(j) ? j[0]?.error : j?.error;
      throw new ProviderError(err?.message ?? `HTTP ${res.status}`, err?.code ?? err?.type, res.status);
    }
    // MiniMax reports some failures inside a 200 response.
    if (j?.base_resp && j.base_resp.status_code) throw new ProviderError(j.base_resp.status_msg ?? 'request failed', String(j.base_resp.status_code));
    const choice = j?.choices?.[0];
    const content = choice?.message?.content;
    const text = typeof content === 'string' ? content
      : Array.isArray(content) ? content.map((c: any) => c?.text ?? '').join('') : '';
    if (choice?.finish_reason === 'content_filter' || choice?.message?.refusal)
      throw new ProviderError('model declined', 'refusal');
    if (choice?.finish_reason === 'length') throw new ProviderError('response incomplete', 'length');
    if (!choice) throw new ProviderError('No reply in response');
    const answer = stripThinking(text);
    if (!answer) throw new ProviderError('Empty model response', 'empty');
    return answer;
  }
}
