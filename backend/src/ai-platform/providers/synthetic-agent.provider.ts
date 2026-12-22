import { Injectable } from '@nestjs/common';
import type { AiAgentProvider, AiAgentProviderResult } from './ai-agent-provider.interface.js';

/** Deterministic test double. It is never registered for production runtime calls. */
@Injectable()
export class SyntheticAgentProvider implements AiAgentProvider {
  readonly name = 'synthetic-mock';
  readonly model = 'synthetic-fixture';
  private readonly responses: AiAgentProviderResult[] = [];
  private responder: ((args: Parameters<AiAgentProvider['respond']>[0]) => Promise<AiAgentProviderResult> | AiAgentProviderResult) | null = null;

  enqueue(response: AiAgentProviderResult) { this.responses.push(response); }

  /** Test-only protocol driver. It can branch on prior function_call_output items. */
  setResponder(responder: (args: Parameters<AiAgentProvider['respond']>[0]) => Promise<AiAgentProviderResult> | AiAgentProviderResult) {
    this.responder = responder;
  }

  async respond(args: Parameters<AiAgentProvider['respond']>[0]): Promise<AiAgentProviderResult> {
    if (this.responder) return this.responder(args);
    const response = this.responses.shift();
    if (!response) throw new Error('Synthetic provider fixture exhausted');
    return response;
  }
}
