// Shared plumbing for sources that use the person's own API key:
// the key lives in the encrypted SecretStore, and status() reports it by its last 4 characters.

import type { ProviderStatus } from '../../shared/types';
import type { KeyProviderId, KeyProviderInfo } from '../../shared/providers';
import { keyProvider } from '../../shared/providers';
import type { BuiltPrompt } from '../../shared/prompt';
import type { SecretStore } from '../secrets';
import type { GenerateOptions, Provider } from './types';
import { ProviderError } from './types';

export abstract class KeyedProvider implements Provider {
  remote = true;
  readonly info: KeyProviderInfo;
  constructor(public id: KeyProviderId, protected secrets: SecretStore) {
    this.info = keyProvider(id)!;
  }
  /** OpenAI keeps its original secret name so existing keys keep working. */
  protected get secretName() {
    return this.id === 'openai-key' ? 'openai-api-key' : `${this.id.replace(/-key$/, '')}-api-key`;
  }
  protected key() {
    return this.secrets.get(this.secretName);
  }
  setKey(k: string) {
    if (k.trim()) this.secrets.set(this.secretName, k.trim());
    else this.secrets.delete(this.secretName);
    this.forgetModels();
  }
  /** Whether this source can be used without a key (a local OpenAI-compatible server). */
  protected keyOptional() {
    return false;
  }
  protected notReady(): string | undefined {
    return undefined;
  }
  async status(): Promise<ProviderStatus> {
    const k = this.key();
    const missing = this.notReady();
    const keyText = k ? `key …${k.slice(-4)}${this.secrets.persistent ? '' : '（仅本次运行）'}` : this.keyOptional() ? '未设置 key' : '还没有 key';
    return {
      id: this.id,
      ready: !missing && (!!k || this.keyOptional()),
      label: this.info.label,
      detail: missing ? `${keyText} · ${missing}` : keyText,
    };
  }
  protected requireKey(): string {
    const k = this.key();
    if (!k && !this.keyOptional()) throw new ProviderError('No API key set', 'no-key');
    return k ?? '';
  }

  private models?: { expires: number; request: Promise<{ id: string; label: string }[]> };
  protected forgetModels() {
    this.models = undefined;
  }
  /** Model lists are cached for 10 minutes; a failed request is not cached. */
  async listModels() {
    if (!this.key() && !this.keyOptional()) return [];
    if (this.models && Date.now() < this.models.expires) return this.models.request;
    const request = this.fetchModels();
    this.models = { request, expires: Date.now() + 10 * 60_000 };
    const forget = () => { if (this.models?.request === request) this.models = undefined; };
    void request.then(rows => { if (!rows.length) forget(); }, forget);
    return request;
  }
  protected abstract fetchModels(): Promise<{ id: string; label: string }[]>;
  abstract generate(prompt: BuiltPrompt, opts: GenerateOptions): Promise<string>;
}
