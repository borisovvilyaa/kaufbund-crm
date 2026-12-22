import { Injectable } from '@nestjs/common';
import type {
  AiProvider,
  AiProviderMessage,
  AiProviderResponse,
} from './ai-provider.interface.js';

@Injectable()
export class LocalSafeProvider implements AiProvider {
  readonly name = 'local-safe-disabled';

  async generate(args: {
    messages: AiProviderMessage[];
    maxOutputTokens: number;
    signal?: AbortSignal;
  }): Promise<AiProviderResponse> {
    void args.messages;
    void args.maxOutputTokens;
    void args.signal;
    return {
      text: 'External model providers are disabled. Use deterministic read-only business tools.',
      finishReason: 'SAFETY',
      usage: { inputTokens: 0, outputTokens: 0 },
    };
  }
}
