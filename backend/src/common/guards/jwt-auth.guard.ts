import { ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { isObservable, lastValueFrom } from 'rxjs';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      const request = context.switchToHttp().getRequest<{ headers?: { authorization?: string; cookie?: string } }>();
      const hasCredential = Boolean(request.headers?.authorization?.startsWith('Bearer ') || request.headers?.cookie?.split(';').some((part) => /^\s*mks_(admin|business)_session=/.test(part)));
      if (hasCredential) {
        const result = super.canActivate(context);
        if (typeof result === 'boolean') return result;
        if (isObservable(result)) return lastValueFrom(result).catch(() => true);
        return result.catch(() => true);
      }
      return true;
    }
    return super.canActivate(context);
  }
}
