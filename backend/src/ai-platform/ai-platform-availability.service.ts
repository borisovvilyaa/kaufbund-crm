import { ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class AiPlatformAvailabilityService {
  constructor(private readonly config: ConfigService) {}

  assertAvailable() {
    if (!this.config.get<boolean>('aiPlatformV2.enabled', false)) {
      throw new ServiceUnavailableException('AI Platform V2 is disabled');
    }
    if (
      this.config.get<string>('nodeEnv') === 'production' &&
      (!this.config.get<boolean>('aiPlatformV2.productionAllowed', false) ||
        !this.config.get<boolean>('aiPlatformV2.retentionApproved', false))
    ) {
      throw new ServiceUnavailableException(
        'AI Platform V2 production rollout is not approved',
      );
    }
  }

  assertPrivateBetaUser(userId: string) {
    if (this.config.get<string>('nodeEnv') === 'production') return;
    if (!this.config.get<boolean>('aiPlatformV2.privateBetaEnabled', false)) {
      return;
    }
    const allowedIds = this.config.get<string[]>('aiPlatformV2.privateBetaUserIds', []);
    if (!allowedIds.includes(userId)) {
      throw new ForbiddenException('AI private beta access denied');
    }
  }

  isEnabled() {
    try {
      this.assertAvailable();
      return true;
    } catch {
      return false;
    }
  }

  externalProviderPayloadsAllowed() {
    const approvedBusinessEgress = this.config.get<boolean>(
      'aiPlatformV2.externalProviderPayloadsAllowed',
      false,
    );
    if (this.config.get<string>('nodeEnv') === 'production') {
      return approvedBusinessEgress;
    }
    return approvedBusinessEgress || this.config.get<boolean>(
      'aiPlatformV2.isolatedSyntheticBetaEgress',
      false,
    );
  }

  gateBEnabled() {
    return (
      this.isEnabled() &&
      (this.config.get<string>('nodeEnv') === 'production' ||
        this.config.get<boolean>('aiPlatformV2.gateBEnabled', false))
    );
  }
}
