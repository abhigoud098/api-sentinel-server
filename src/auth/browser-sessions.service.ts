import { API_PATH, AUTH_PATH } from '../api-paths';
import {
  Injectable,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'node:crypto';
import type { Response, Request, CookieOptions } from 'express';
import { RedisService } from '../redis/redis.service';
import type { UserType } from '../common/types';
import { browserRequest, sessionKey } from '../common/browser-session';

const ttl = 7 * 24 * 3600;
const accessLifetime = 900;
const random = () => randomBytes(32).toString('hex');
const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');
type Identity = { sub: number; type: UserType };
type RecordData = Identity & { hash: string; expires: number };

@Injectable()
export class BrowserSessions {
  constructor(
    private readonly redis: RedisService,
    private readonly jwt: JwtService,
  ) {}
  private options(req: Request, path = API_PATH): CookieOptions {
    return {
      httpOnly: true,
      secure:
        req.secure ||
        process.env.NODE_ENV === 'production' ||
        process.env.SERVER_URL?.startsWith('https://') === true,
      sameSite: 'lax',
      path,
    };
  }
  private issue(
    res: Response,
    sid: string,
    refresh: string,
    record: RecordData,
    access: string,
  ) {
    const remaining = record.expires - Date.now();
    const options = this.options(res.req);
    res.set('Cache-Control', 'no-store');
    res.cookie('session', sid, { ...options, maxAge: remaining });
    res.cookie('authToken', access, {
      ...options,
      maxAge: Math.min(remaining, accessLifetime * 1000),
    });
    res.cookie('refreshToken', refresh, {
      ...this.options(res.req, AUTH_PATH),
      maxAge: remaining,
    });
    return {
      type: record.type,
      expiresIn: Math.min(accessLifetime, Math.ceil(remaining / 1000)),
    };
  }
  private sign({ sub, type }: Identity, sid: string) {
    return this.jwt.signAsync(
      { sub, type, sid },
      { expiresIn: accessLifetime, jwtid: random() },
    );
  }
  async start(res: Response, accessToken: string) {
    const { sub, type } = await this.jwt.verifyAsync<Identity>(accessToken);
    const sid = random(),
      refresh = random();
    const record = {
      sub,
      type,
      hash: digest(refresh),
      expires: Date.now() + ttl * 1000,
    };
    const access = await this.sign(record, sid);
    await this.redis.client.set(
      sessionKey(sid),
      JSON.stringify(record),
      'EX',
      ttl,
    );
    const old = res.req.cookies?.session;
    if (typeof old === 'string' && /^[a-f0-9]{64}$/.test(old))
      await this.redis.client.del(sessionKey(old));
    return this.issue(res, sid, refresh, record, access);
  }
  async refresh(res: Response) {
    const req = res.req;
    if (!browserRequest(req)) throw new ForbiddenException();
    const { session: sid, refreshToken } = req.cookies ?? {};
    if (
      typeof sid !== 'string' ||
      typeof refreshToken !== 'string' ||
      !/^[a-f0-9]{64}$/.test(sid) ||
      !/^[a-f0-9]{64}$/.test(refreshToken)
    )
      throw new UnauthorizedException();
    const key = sessionKey(sid);
    const raw = await this.redis.client.get(key);
    if (!raw) throw new UnauthorizedException();
    const record = JSON.parse(raw) as RecordData;
    if (record.expires <= Date.now() || record.hash !== digest(refreshToken))
      throw new UnauthorizedException();
    const next = random();
    record.hash = digest(next);
    const access = await this.sign(record, sid);
    // Rotate exactly once without extending the session or reviving a logout.
    const rotated = await this.redis.client.eval(
      "if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2],'KEEPTTL') return 1",
      1,
      key,
      raw,
      JSON.stringify(record),
    );
    if (rotated !== 1) throw new UnauthorizedException();
    return this.issue(res, sid, next, record, access);
  }
  async end(res: Response) {
    const req = res.req;
    if (!browserRequest(req)) throw new ForbiddenException();
    res.set('Cache-Control', 'no-store');
    // Remove cookies issued before the API prefix was introduced.
    res.clearCookie('session', this.options(req, '/'));
    res.clearCookie('authToken', this.options(req, '/'));
    res.clearCookie('refreshToken', this.options(req, '/auth'));
    res.clearCookie('session', this.options(req));
    res.clearCookie('authToken', this.options(req));
    res.clearCookie('refreshToken', this.options(req, AUTH_PATH));
    const sid = req.cookies?.session;
    if (typeof sid === 'string' && /^[a-f0-9]{64}$/.test(sid))
      await this.redis.client.del(sessionKey(sid));
    return { status: 'success' };
  }
}
