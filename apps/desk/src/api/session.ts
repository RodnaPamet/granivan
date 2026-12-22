// The desk session (Step 1h item 6; OD-99, G12, G30, G40). The desk rests on the VPN alone:
// it listens on loopback, where only Tailscale Serve on the same host reaches it, and reads
// the caller's identity from Serve's `Tailscale-User-Login` header. Exactly one login is
// admitted, read from a host file the configuration names (session.allowed_login_file),
// never from the repository. A missing, empty or unreadable file refuses every request.
//
// A request without the header, or with another login, gets no session: no cookie is set
// and the API answers 401 DESK_SESSION_REFUSED. An admitted request gets a session cookie
// (HttpOnly, Secure, SameSite=Strict, the __Host- prefix) for its login, kept in memory for
// session.ttl_s. Every request still carries the header: the cookie never stands in for it.
// A write (HALT) needs a session the browser already holds, so a cross-site form, which
// carries no SameSite=Strict cookie, never writes.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Clock, Instant } from '@granivan/core';

export const LOGIN_HEADER = 'tailscale-user-login';
export const SESSION_COOKIE = '__Host-granivan-desk';
/** The most sessions held; the oldest goes first. One owner needs a handful. */
export const SESSION_LIMIT = 64;
const LOGIN_RE = /^[\x21-\x7e]{1,256}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** The allowed login, read from its file on every call; null refuses every request (G12). */
export function allowedLoginFromFile(file: string): () => string | null {
  return () => {
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      return null;
    }
    const login = text.trim();
    return LOGIN_RE.test(login) ? login : null;
  };
}

interface Session {
  readonly login: string;
  readonly expiresAt: Instant;
}

export type Admission =
  | { readonly ok: true; readonly login: string; readonly held: boolean; readonly setCookie: string | null }
  | { readonly ok: false; readonly reason: 'NO_ALLOWED_LOGIN' | 'NO_LOGIN_HEADER' | 'LOGIN_NOT_ALLOWED' };

/** The value of one cookie in a Cookie header, or null. */
export function cookieValue(header: string | undefined, name: string): string | null {
  if (header === undefined) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

export class SessionStore {
  readonly #sessions = new Map<string, Session>();
  readonly #clock: Clock;
  readonly #ttlMicros: bigint;
  readonly #allowedLogin: () => string | null;

  constructor(o: { readonly clock: Clock; readonly ttlS: number; readonly allowedLogin: () => string | null }) {
    this.#clock = o.clock;
    this.#ttlMicros = BigInt(o.ttlS) * 1_000_000n;
    this.#allowedLogin = o.allowedLogin;
  }

  /**
   * Admits a request by its login header, and its cookie when it holds one. `held` is true
   * when the request carried a live session of this login; otherwise a new session is
   * opened and `setCookie` carries it.
   */
  admit(headers: { readonly [name: string]: string | undefined }): Admission {
    const allowed = this.#allowedLogin();
    if (allowed === null) return { ok: false, reason: 'NO_ALLOWED_LOGIN' };
    const login = headers[LOGIN_HEADER];
    if (login === undefined || login === '') return { ok: false, reason: 'NO_LOGIN_HEADER' };
    if (login !== allowed) return { ok: false, reason: 'LOGIN_NOT_ALLOWED' };
    const now = this.#clock.now();
    const token = cookieValue(headers['cookie'], SESSION_COOKIE);
    if (token !== null && TOKEN_RE.test(token)) {
      const s = this.#sessions.get(token);
      if (s !== undefined && s.login === login && now.compare(s.expiresAt) < 0) return { ok: true, login, held: true, setCookie: null };
      if (s !== undefined) this.#sessions.delete(token);
    }
    return { ok: true, login, held: false, setCookie: this.#open(login, now) };
  }

  /** Is the session this cookie names still live for this login? (The stream checks on every poll.) */
  live(cookieHeader: string | undefined, login: string): boolean {
    const token = cookieValue(cookieHeader, SESSION_COOKIE);
    const s = token === null ? undefined : this.#sessions.get(token);
    return s !== undefined && s.login === login && this.#clock.now().compare(s.expiresAt) < 0;
  }

  get size(): number {
    return this.#sessions.size;
  }

  #open(login: string, now: Instant): string {
    for (const [t, s] of this.#sessions) if (now.compare(s.expiresAt) >= 0) this.#sessions.delete(t);
    while (this.#sessions.size >= SESSION_LIMIT) {
      const oldest = this.#sessions.keys().next();
      if (oldest.done === true) break;
      this.#sessions.delete(oldest.value);
    }
    const token = randomBytes(32).toString('base64url');
    this.#sessions.set(token, { login, expiresAt: now.plusMicros(this.#ttlMicros) });
    const maxAge = (this.#ttlMicros / 1_000_000n).toString();
    return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;
  }
}
