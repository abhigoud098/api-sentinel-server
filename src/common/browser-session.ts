import { ForbiddenException } from '@nestjs/common';
import type { Request } from 'express';
export const sessionKey = (id: string) => 'sentinel:session:' + id;
export function browserRequest(req: Request) {
  if (req.get('X-Sentinel-Session') !== 'cookie') return false;
  const source = req.get('Origin') || req.get('Referer');
  const allowed = [process.env.APP_WEB_URL, process.env.ADMIN_WEB_URL];
  if (
    !source ||
    source === 'null' ||
    !allowed.some(
      (url) => url && new URL(url).origin === new URL(source).origin,
    )
  )
    throw new ForbiddenException();
  return true;
}
