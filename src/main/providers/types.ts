import type { ProviderId, ProviderStatus } from '../../shared/types';
import type { BuiltPrompt } from '../../shared/prompt';

export interface GenerateOptions {
  model: string;
  signal: AbortSignal;
}

export interface Provider {
  id: ProviderId;
  /** true if text leaves this machine. */
  remote: boolean;
  status(): Promise<ProviderStatus>;
  /** true while this source must not be used in the background (for example, consent not given yet). */
  blocked?(): boolean;
  listModels(): Promise<{ id: string; label: string }[]>;
  generate(prompt: BuiltPrompt, opts: GenerateOptions): Promise<string>;
}

export class ProviderError extends Error {
  constructor(message: string, public code?: string, public status?: number) {
    super(message);
  }
}
