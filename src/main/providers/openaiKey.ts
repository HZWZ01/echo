// Official OpenAI API with the person's own API key (billed to their API account).

import type { BuiltPrompt } from '../../shared/prompt';
import type { SecretStore } from '../secrets';
import { KeyedProvider } from './keyed';
import { listModels, respond } from './responses';

export const DEFAULT_KEY_MODEL = 'gpt-5-mini';

export class OpenAIKeyProvider extends KeyedProvider {
  constructor(secrets: SecretStore) {
    super('openai-key', secrets);
  }
  protected fetchModels() {
    return listModels(this.requireKey());
  }
  async generate(prompt: BuiltPrompt, opts: { model: string; signal: AbortSignal }) {
    return respond(this.requireKey(), prompt, opts.model || DEFAULT_KEY_MODEL, opts.signal);
  }
}
