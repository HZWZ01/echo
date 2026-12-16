// Minimal streaming client for POST /v1/responses.
// Used by both the API-key provider and the Sign in with ChatGPT provider.
// Per OpenAI's Sign in with ChatGPT docs: store=false and stream=true on every
// request, and success only on `response.completed`.

import type { BuiltPrompt } from '../../shared/prompt';
import { ProviderError } from './types';

export const OPENAI_API_BASE = 'https://api.openai.com/v1';

type Shape = 'developer' | 'merged';

async function once(
  token: string,
  prompt: BuiltPrompt,
  model: string,
  signal: AbortSignal,
  shape: Shape,
): Promise<string> {
  const input =
    shape === 'developer'
      ? [
          { role: 'developer', content: prompt.instructions },
          { role: 'user', content: prompt.user },
        ]
      : [{ role: 'user', content: `${prompt.instructions}\n\n---\n\n${prompt.user}` }];

  const res = await fetch(`${OPENAI_API_BASE}/responses`, {
    method: 'POST', redirect: 'error',
    signal,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, input, store: false, stream: true, max_output_tokens: 2048 }),
  });
  if (!res.ok || !res.body) {
    let code: string | undefined;
    let msg = `HTTP ${res.status}`;
    try {
      const j: any = await res.json();
      code = j?.error?.code ?? j?.error?.type;
      msg = j?.error?.message ?? msg;
    } catch {
      /* ignore */
    }
    throw new ProviderError(msg, code, res.status);
  }

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let out = '';
  let completed = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf = (buf + dec.decode(value, { stream: true })).replace(/\r\n/g, '\n');
    let i: number;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const data = chunk
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim())
        .join('');
      if (!data || data === '[DONE]') continue;
      let ev: any;
      try {
        ev = JSON.parse(data);
      } catch {
        continue;
      }
      switch (ev.type) {
        case 'response.output_text.delta':
          out += ev.delta ?? '';
          break;
        case 'response.completed':
          completed = true;
          break;
        case 'response.failed':
          throw new ProviderError(
            ev.response?.error?.message ?? 'response failed',
            ev.response?.error?.code,
          );
        case 'response.incomplete':
          throw new ProviderError('response incomplete', ev.response?.incomplete_details?.reason);
        case 'error':
          throw new ProviderError(ev.message ?? 'stream error', ev.code);
      }
    }
  }
  if (!completed) throw new ProviderError('Stream ended without response.completed');
  if (!out.trim()) throw new ProviderError('Empty model response', 'empty');
  return out;
}

/**
 * The plan-usage docs only show a `user` message. We try a developer message first,
 * and if the endpoint rejects the request shape (HTTP 400) fall back to one merged
 * user message. The working shape is remembered for the session.
 */
const preferred = new Map<string, Shape>();
export async function respond(token: string, prompt: BuiltPrompt, model: string, signal: AbortSignal) {
  signal = AbortSignal.any([signal, AbortSignal.timeout(90000)]);
  try {
    return await once(token, prompt, model, signal, preferred.get(model) ?? 'developer');
  } catch (e) {
    if (e instanceof ProviderError && e.status === 400 && !preferred.has(model) &&
        /developer|unsupported[_ ]role/i.test(e.message + ' ' + e.code)) {
      const result = await once(token, prompt, model, signal, 'merged');
      preferred.set(model, 'merged');
      return result;
    }
    throw e;
  }
}

export async function listModels(token: string): Promise<{ id: string; label: string }[]> {
  const res = await fetch(`${OPENAI_API_BASE}/models`, { signal: AbortSignal.timeout(15000), redirect: 'error', headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new ProviderError(`Could not list models (HTTP ${res.status})`, undefined, res.status);
  const j: any = await res.json();
  // Plan tokens: { models: [{ slug, display_name, visibility }] }. API keys: { data: [{ id }] }.
  if (Array.isArray(j.models)) {
    return j.models
      .filter((m: any) => m.visibility === undefined || m.visibility === 'list')
      .map((m: any) => ({ id: m.slug ?? m.id, label: m.display_name ?? m.slug ?? m.id }));
  }
  if (Array.isArray(j.data)) {
    return j.data
      .map((m: any) => String(m.id))
      .filter((id: string) => /^(gpt|o\d|chatgpt)/.test(id) && !/(audio|realtime|tts|transcribe|image|embedding|search|moderation)/.test(id))
      .sort()
      .map((id: string) => ({ id, label: id }));
  }
  return [];
}
