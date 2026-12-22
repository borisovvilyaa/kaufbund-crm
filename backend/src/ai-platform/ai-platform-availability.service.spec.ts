import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { AiPlatformAvailabilityService } from './ai-platform-availability.service.js';

function service(values: Record<string, unknown>) {
  return new AiPlatformAvailabilityService({
    get: (key: string, fallback: unknown) => values[key] ?? fallback,
  } as never);
}

describe('AiPlatformAvailabilityService private-beta gate', () => {
  it('allows only server-configured user IDs when private beta is enabled', () => {
    const availability = service({
      'aiPlatformV2.privateBetaEnabled': true,
      'aiPlatformV2.privateBetaUserIds': ['approved-user-id'],
    });
    expect(() => availability.assertPrivateBetaUser('approved-user-id')).not.toThrow();
    expect(() => availability.assertPrivateBetaUser('other-user-id')).toThrow(ForbiddenException);
  });

  it('fails closed when the beta allowlist is empty', () => {
    const availability = service({
      'aiPlatformV2.privateBetaEnabled': true,
      'aiPlatformV2.privateBetaUserIds': [],
    });
    expect(() => availability.assertPrivateBetaUser('any-user-id')).toThrow(ForbiddenException);
  });

  it('allows normal production rollout when global approvals pass and the optional allowlist is disabled', () => {
    const availability = service({
      nodeEnv: 'production',
      'aiPlatformV2.enabled': true,
      'aiPlatformV2.productionAllowed': true,
      'aiPlatformV2.retentionApproved': true,
      'aiPlatformV2.privateBetaEnabled': false,
    });
    expect(() => availability.assertAvailable()).not.toThrow();
    expect(() => availability.assertPrivateBetaUser('authorized-employee')).not.toThrow();
  });

  it('uses employee permissions without a beta allowlist or write release toggle in production', () => {
    const availability = service({
      nodeEnv: 'production',
      'aiPlatformV2.enabled': true,
      'aiPlatformV2.productionAllowed': true,
      'aiPlatformV2.retentionApproved': true,
      'aiPlatformV2.privateBetaEnabled': true,
      'aiPlatformV2.privateBetaUserIds': ['approved-user-id'],
    });
    expect(() => availability.assertPrivateBetaUser('unlisted-user-id')).not.toThrow();
    expect(availability.gateBEnabled()).toBe(true);
  });

  it('only allows the isolated synthetic beta egress exception when configuration has certified the disposable DB', () => {
    expect(service({ 'aiPlatformV2.isolatedSyntheticBetaEgress': true }).externalProviderPayloadsAllowed()).toBe(true);
    expect(service({ 'aiPlatformV2.isolatedSyntheticBetaEgress': false }).externalProviderPayloadsAllowed()).toBe(false);
    expect(service({ 'aiPlatformV2.externalProviderPayloadsAllowed': false }).externalProviderPayloadsAllowed()).toBe(false);
  });

  it('never applies the synthetic egress exception to production', () => {
    expect(service({
      nodeEnv: 'production',
      'aiPlatformV2.isolatedSyntheticBetaEgress': true,
      'aiPlatformV2.externalProviderPayloadsAllowed': false,
    }).externalProviderPayloadsAllowed()).toBe(false);
  });
});
