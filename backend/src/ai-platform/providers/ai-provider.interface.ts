export type AiProviderMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

export type AiProviderResponse = {
  text: string;
  finishReason: 'STOP' | 'LENGTH' | 'SAFETY' | 'ERROR';
  usage?: { inputTokens?: number; outputTokens?: number };
};

export interface AiProvider {
  readonly name: string;
  generate(args: {
    messages: AiProviderMessage[];
    maxOutputTokens: number;
    signal?: AbortSignal;
  }): Promise<AiProviderResponse>;
}

export const AI_PROVIDER = Symbol('AI_PROVIDER');
