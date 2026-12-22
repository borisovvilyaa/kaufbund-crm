import { JwtService } from '@nestjs/jwt';
import { describe, expect, it } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { createThrottleTracker } from './throttle-tracker.js';

const secret = 'test-secret-with-at-least-thirty-two-characters';
const jwt = new JwtService({ secret });
const context = { getHandler: () => ({}), getClass: () => ({}) } as unknown as ExecutionContext;
const reflector = (isPublic: boolean) => ({ getAllAndOverride: () => isPublic }) as unknown as Reflector;

describe('throttle tracker', () => {
  it('separates verified users sharing an IP and keeps token refreshes in the same bucket', async () => {
    const tracker = createThrottleTracker(secret, reflector(false));
    const token = (sub: string) => jwt.sign({ sub }, { expiresIn: '1h' });
    const req = (t: string) => ({ ip: '127.0.0.1', headers: { cookie: `mks_admin_session=${t}` } });
    expect(await tracker(req(token('alice')), context)).toBe(await tracker(req(token('alice')), context));
    expect(await tracker({ ip: '10.0.0.9', headers: { cookie: `mks_admin_session=${token('alice')}` } }, context)).toBe('user:staff:alice');
    const business = jwt.sign({ sub: 'alice', accountType: 'business' }, { expiresIn: '1h' });
    expect(await tracker({ ip: '127.0.0.1', headers: { cookie: `mks_business_session=${business}` } }, context)).toBe('user:business:alice');
    expect(await tracker(req(token('alice')), context)).not.toBe(await tracker(req(token('bob')), context));
    expect(await tracker({ ip: '127.0.0.1', headers: { authorization: `Bearer ${token('alice')}` } }, context)).toBe('user:staff:alice');
  });
  it('uses the IP for public endpoints, invalid tokens and expired tokens', async () => {
    const privateTracker = createThrottleTracker(secret, reflector(false));
    const publicTracker = createThrottleTracker(secret, reflector(true));
    const valid = jwt.sign({ sub: 'alice' }, { expiresIn: '1h' });
    const expired = jwt.sign({ sub: 'alice' }, { expiresIn: -1 });
    const req = (t: string) => ({ ip: '127.0.0.1', headers: { cookie: `mks_admin_session=${t}` } });
    expect(await publicTracker(req(valid), context)).toBe('ip:127.0.0.1');
    expect(await privateTracker(req('not-a-token'), context)).toBe('ip:127.0.0.1');
    const forged = new JwtService({ secret: 'wrong-secret' }).sign({ sub: 'alice' }, { expiresIn: '1h' });
    expect(await privateTracker(req(forged), context)).toBe('ip:127.0.0.1');
    expect(await privateTracker(req(expired), context)).toBe('ip:127.0.0.1');
    expect(await privateTracker({ ip: '127.0.0.1' }, context)).toBe('ip:127.0.0.1');
  });
});
