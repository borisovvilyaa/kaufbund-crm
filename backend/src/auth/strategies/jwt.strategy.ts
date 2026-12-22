import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AuthService } from '../auth.service.js';
import type { AuthUser } from '../types/auth-user.type.js';

function extractSessionCookie(request: {
  headers?: { cookie?: string };
}): string | null {
  const cookie = request.headers?.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('mks_business_session=') || part.startsWith('mks_admin_session='));
  const value = cookie?.slice(cookie.startsWith('mks_business_session=') ? 'mks_business_session='.length : 'mks_admin_session='.length);
  return value || null;
}

interface JwtPayload {
  sub: string;
  email: string;
  accountType?: 'business';
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly authService: AuthService,
  ) {
    super({
      // Keep bearer support for existing API clients; browser sessions use HttpOnly cookies.
      jwtFromRequest: ExtractJwt.fromExtractors([
        extractSessionCookie,
        ExtractJwt.fromAuthHeaderAsBearerToken(),
      ]),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('jwt.secret'),
    });
  }

  async validate(payload: JwtPayload): Promise<AuthUser> {
    if (payload.accountType === 'business') {
      const client = await this.authService.validateBusinessById(payload.sub);
      if (!client) throw new UnauthorizedException('Business account is inactive or not found');
      return client;
    }
    const user = await this.authService.validateUserById(payload.sub);
    if (!user || !user.isActive) {
      throw new UnauthorizedException('User is inactive or not found');
    }
    return user;
  }
}
