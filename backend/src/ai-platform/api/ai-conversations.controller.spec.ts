import { describe, expect, it } from 'vitest';
import { AiConversationsController } from './ai-conversations.controller.js';

describe('AiConversationsController request limits', () => {
  it('limits conversation creation and message submission to five requests per minute', () => {
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', AiConversationsController.prototype.create)).toBe(5);
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', AiConversationsController.prototype.create)).toBe(60_000);
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', AiConversationsController.prototype.sendMessage)).toBe(5);
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', AiConversationsController.prototype.sendMessage)).toBe(60_000);
  });
});
