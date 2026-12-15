import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ArcadeConfig } from './config.js';

export const UNLOCK_COOKIE = 'nra_unlock';
export const ADMIN_COOKIE = 'nra_admin';

interface RateBucket {
  failures: number;
  resetAt: number;
}

export class AuthService {
  private rateMap = new Map<string, RateBucket>();

  constructor(private config: ArcadeConfig) {}

  private sign(scope: 'unlock' | 'admin', salt: string): string {
    const issued = Date.now().toString(36);
    const payload = `${scope}.${issued}`;
    const sig = crypto
      .createHmac('sha256', this.config.sessionSecret)
      .update(`${payload}.${salt}`)
      .digest('base64url');
    return `${payload}.${sig}`;
  }

  private verify(token: string | undefined, scope: 'unlock' | 'admin', salt: string): boolean {
    if (!token) return false;
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const [s, issued, sig] = parts;
    if (s !== scope || !issued || !sig) return false;
    const expected = crypto
      .createHmac('sha256', this.config.sessionSecret)
      .update(`${s}.${issued}.${salt}`)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  private textEqual(a: string, b: string): boolean {
    const ha = crypto.createHash('sha256').update(a).digest();
    const hb = crypto.createHash('sha256').update(b).digest();
    return crypto.timingSafeEqual(ha, hb);
  }

  checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
    const now = Date.now();
    const b = this.rateMap.get(ip);
    if (!b || now > b.resetAt) return { allowed: true, retryAfterSec: 0 };
    if (b.failures >= 10) return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((b.resetAt - now) / 1000)) };
    return { allowed: true, retryAfterSec: 0 };
  }

  recordFailure(ip: string): void {
    const now = Date.now();
    const b = this.rateMap.get(ip);
    if (!b || now > b.resetAt) this.rateMap.set(ip, { failures: 1, resetAt: now + 5 * 60_000 });
    else b.failures += 1;
  }

  clearFailures(ip: string): void {
    this.rateMap.delete(ip);
  }

  isPasscodeRequired(): boolean {
    return this.config.accessPasscode.length > 0;
  }

  isAdminEnabled(): boolean {
    return this.config.adminPasscode.length > 0;
  }

  verifyAccessPasscode(input: string): boolean {
    return !this.isPasscodeRequired() || this.textEqual(input.trim(), this.config.accessPasscode);
  }

  verifyAdminPasscode(input: string): boolean {
    return this.isAdminEnabled() && this.textEqual(input.trim(), this.config.adminPasscode);
  }

  createUnlockToken(): string {
    return this.sign('unlock', this.config.accessPasscode);
  }

  createAdminToken(): string {
    return this.sign('admin', this.config.adminPasscode);
  }

  isUnlockTokenValid(token?: string): boolean {
    return !this.isPasscodeRequired() || this.verify(token, 'unlock', this.config.accessPasscode);
  }

  isAdminTokenValid(token?: string): boolean {
    return this.isAdminEnabled() && this.verify(token, 'admin', this.config.adminPasscode);
  }

  isRequestUnlocked(req: FastifyRequest): boolean {
    const queryUnlock =
      req.query && typeof req.query === 'object' && typeof (req.query as Record<string, unknown>).unlock === 'string'
        ? ((req.query as Record<string, unknown>).unlock as string)
        : undefined;
    const t =
      req.cookies?.[UNLOCK_COOKIE] ??
      (typeof req.headers['x-unlock-token'] === 'string' ? req.headers['x-unlock-token'] : undefined) ??
      queryUnlock;
    return this.isUnlockTokenValid(t);
  }

  isRequestAdmin(req: FastifyRequest): boolean {
    const t = req.cookies?.[ADMIN_COOKIE] ?? (typeof req.headers['x-admin-token'] === 'string' ? req.headers['x-admin-token'] : undefined);
    return this.isAdminTokenValid(t);
  }

  setAuthCookie(req: FastifyRequest, reply: FastifyReply, name: string, value: string): void {
    const isHttps = req.headers['x-forwarded-proto'] === 'https' || req.protocol === 'https';
    reply.setCookie(name, value, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttps,
      path: '/',
      maxAge: 60 * 60 * 24 * 180,
    });
  }

  parseCookieHeader(cookieHeader?: string): Record<string, string> {
    const out: Record<string, string> = {};
    if (!cookieHeader) return out;
    for (const part of cookieHeader.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k) out[k] = decodeURIComponent(v);
    }
    return out;
  }
}
