// The desk session (Step 1h item 6; OD-99, G12): one allowed tailnet login, read from a host
// file; a request without the header, or with another login, or with no login configured,
// gets no session; a session is a HttpOnly, Secure, SameSite=Strict cookie that lives ttl_s.
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { FixedClock, Instant, type Clock } from '@granivan/core';
import { allowedLoginFromFile, cookieValue, SESSION_COOKIE, SESSION_LIMIT, SessionStore } from './session.ts';

const T0 = Instant.parse('2026-12-22T15:00:00.000000Z');
const at = (micros: bigint): Clock => new FixedClock(T0.plusMicros(micros));

function store(clock: { current: Clock }, allowed: string | null = 'desk-owner', ttlS = 60) {
  return new SessionStore({ clock: { now: () => clock.current.now(), monotonicNs: () => 0n }, ttlS, allowedLogin: () => allowed });
}

test('the allowed login, and only it, opens a session with a strict cookie', () => {
  const clock = { current: at(0n) };
  const s = store(clock);
  const a = s.admit({ 'tailscale-user-login': 'desk-owner' });
  if (!a.ok || a.setCookie === null) throw new TypeError('expected a new session');
  expect(a.held).toBe(false);
  expect(a.setCookie).toMatch(new RegExp(`^${SESSION_COOKIE}=[A-Za-z0-9_-]{43}; Path=/; Max-Age=60; HttpOnly; Secure; SameSite=Strict$`));
  const cookie = a.setCookie.split(';')[0] as string;
  expect(s.admit({ 'tailscale-user-login': 'desk-owner', cookie })).toEqual({ ok: true, login: 'desk-owner', held: true, setCookie: null });
  expect(s.live(cookie, 'desk-owner')).toBe(true);
  // The cookie never stands in for the header, and never carries another login.
  expect(s.admit({ cookie })).toEqual({ ok: false, reason: 'NO_LOGIN_HEADER' });
  expect(s.admit({ 'tailscale-user-login': 'someone-else', cookie })).toEqual({ ok: false, reason: 'LOGIN_NOT_ALLOWED' });
  expect(s.live(cookie, 'someone-else')).toBe(false);
  // Expired: a new session, never the old one.
  clock.current = at(60_000_000n);
  expect(s.live(cookie, 'desk-owner')).toBe(false);
  const again = s.admit({ 'tailscale-user-login': 'desk-owner', cookie });
  expect(again.ok && again.held).toBe(false);
});

test.each([
  ['no header', {}, 'NO_LOGIN_HEADER'],
  ['an empty header', { 'tailscale-user-login': '' }, 'NO_LOGIN_HEADER'],
  ['another login', { 'tailscale-user-login': 'someone-else' }, 'LOGIN_NOT_ALLOWED'],
  ['a login differing in case', { 'tailscale-user-login': 'Desk-Owner' }, 'LOGIN_NOT_ALLOWED'],
] as const)('%s gets no session', (_n, headers, reason) => {
  const s = store({ current: at(0n) });
  expect(s.admit(headers)).toEqual({ ok: false, reason });
  expect(s.size).toBe(0);
});

test('no allowed login configured refuses every request (G12)', () => {
  const s = store({ current: at(0n) }, null);
  expect(s.admit({ 'tailscale-user-login': 'desk-owner' })).toEqual({ ok: false, reason: 'NO_ALLOWED_LOGIN' });
});

test('the allowed-login file: missing, empty, two words or unreadable is no login; one line is the login', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'granivan-desk-login-'));
  const file = (name: string, text: string) => {
    const f = path.join(dir, name);
    writeFileSync(f, text);
    return f;
  };
  expect(allowedLoginFromFile(path.join(dir, 'missing'))()).toBeNull();
  expect(allowedLoginFromFile(file('empty', '\n'))()).toBeNull();
  expect(allowedLoginFromFile(file('two', 'a b\n'))()).toBeNull();
  const locked = file('locked', 'desk-owner\n');
  chmodSync(locked, 0o000);
  if (process.getuid?.() !== 0) expect(allowedLoginFromFile(locked)()).toBeNull();
  expect(allowedLoginFromFile(file('one', 'desk-owner\n'))()).toBe('desk-owner');
});

test('sessions are bounded; the oldest goes first', () => {
  const s = store({ current: at(0n) });
  const first = s.admit({ 'tailscale-user-login': 'desk-owner' });
  for (let i = 0; i < SESSION_LIMIT; i += 1) s.admit({ 'tailscale-user-login': 'desk-owner' });
  expect(s.size).toBe(SESSION_LIMIT);
  const cookie = first.ok && first.setCookie !== null ? first.setCookie.split(';')[0] : '';
  expect(s.live(cookie, 'desk-owner')).toBe(false);
});

test('cookieValue reads one cookie by name', () => {
  expect(cookieValue('a=1; __Host-granivan-desk=xyz; b=2', SESSION_COOKIE)).toBe('xyz');
  expect(cookieValue('a=1', SESSION_COOKIE)).toBeNull();
  expect(cookieValue(undefined, SESSION_COOKIE)).toBeNull();
});
