import { JwtService } from '@nestjs/jwt';
import { normalizeIp } from '@nestjs/throttler/dist/ip.js';
import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';

type RequestHeaders = { ip?: string; headers?: { cookie?: string; authorization?: string } };
type SessionClaims = { sub?: unknown; accountType?: unknown };

/** Verified sessions get independent buckets; public routes and invalid tokens remain IP limited. */
export function createThrottleTracker(secret: string, reflector: Reflector) {
  const jwt = new JwtService({ secret });
  return async (request: RequestHeaders, context: ExecutionContext): Promise<string> => {
    const ip = `ip:${normalizeIp(request.ip || '0.0.0.0')}`;
    if (reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()])) return ip;
    const cookie = request.headers?.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith('mks_business_session=') || part.startsWith('mks_admin_session='));
    const token = cookie ? cookie.slice(cookie.indexOf('=') + 1) : request.headers?.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return ip;
    try {
      const claims = await jwt.verifyAsync<SessionClaims>(token, { algorithms: ['HS256'] });
      if (typeof claims.sub === 'string' && claims.sub.length > 0) return `user:${claims.accountType === 'business' ? 'business' : 'staff'}:${claims.sub}`;
    } catch { /* Invalid and expired tokens cannot choose a bucket. */ }
    return ip;
  };
}
