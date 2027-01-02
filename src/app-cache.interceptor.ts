import { AUTH_PATH } from './api-paths';
import { CacheInterceptor } from '@nestjs/cache-manager';
import { ExecutionContext, Injectable } from '@nestjs/common';
import { DISABLE_CACHE_KEY } from '@Common';

@Injectable()
export class AppCacheInterceptor extends CacheInterceptor {
  trackBy(context: ExecutionContext) {
    const hostType = context.getType();
    if (hostType === 'http') {
      const request = context.switchToHttp().getRequest();
      if (
        request.user ||
        request.headers?.['x-sentinel-session'] ||
        request.url.toLowerCase().startsWith(AUTH_PATH + '/')
      )
        return undefined;
      const { method, url, user } = request;
      if (method === 'GET' && /\/me(?:\/|$)/.test(url) && user) {
        return url.concat(`(me=${user.id})`);
      }
    }
    return super.trackBy(context);
  }

  protected isRequestCacheable(context: ExecutionContext): boolean {
    const disabled = this.reflector.getAllAndOverride<boolean>(
      DISABLE_CACHE_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (disabled) return false;
    return super.isRequestCacheable(context);
  }
}
