import { ServiceUnavailableException } from '@nestjs/common';
import { aiTerminationCode } from './ai-termination.js';

it('distinguishes a blocked transfer from a provider failure without exposing details', () => {
  const code = 'AI_PROVIDER_PAYLOADS_NOT_APPROVED';
  expect(aiTerminationCode(new ServiceUnavailableException(code))).toBe(code);
  expect(aiTerminationCode(new Error('AI_PROVIDER_PRIVATE_DETAIL'))).toBe('AI_PROVIDER_FAILURE');
});
