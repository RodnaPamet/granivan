// The client of the dev stack's replay clock service (Step 1a2); twin of
// granivan_core/replay_clock.py. `GET /v1/now` answers one canonical JSON object,
// {"at": <instant>, "day": <calendar date>, "rate": <whole number>}: the replayed instant
// when the answer was made and how many replayed seconds pass in one real second.
//
// startReplayClock reads it once (a process that cannot does not start:
// REPLAY_CLOCK_UNREACHABLE) and then every poll_interval_ms, each reading handed to a
// ReplayClock (packages/core/src/clock.ts). A failed poll is counted and the next runs on
// schedule: a fresh reading, never a retried call. Only a dev-profile file can name the
// service (`dev_replay_clock`, refused in paper and live; packages/runtime/CLAUDE.md).
import http from 'node:http';
import { CalendarDate, GranivanError, Instant, ReplayClock } from '@granivan/core';

export const REPLAY_NOW_PATH = '/v1/now';

export interface ReplayClockTarget {
  readonly host: string;
  readonly port: number;
  readonly pollIntervalMs: number;
  readonly timeoutMs: number;
}

export interface ReplayReading {
  readonly at: Instant;
  readonly day: CalendarDate;
  readonly rate: number;
}

export interface RunningReplayClock {
  readonly clock: ReplayClock;
  /** Polls that failed since start (each is followed by the next on schedule). */
  failedPolls(): number;
  stop(): void;
}

/** One `/v1/now` answer; throws on anything else. */
export function parseReplayReading(body: string): ReplayReading {
  const doc: unknown = JSON.parse(body);
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) throw new Error('the replay clock answer is not an object');
  const fields = doc as Record<string, unknown>;
  if (Object.keys(fields).sort().join(',') !== 'at,day,rate') throw new Error('the replay clock answer has the wrong keys');
  const rate = fields['rate'];
  if (typeof rate !== 'number' || !Number.isSafeInteger(rate) || rate < 1) throw new Error('the replay rate is not a whole number of at least 1');
  return { at: Instant.parse(fields['at']), day: CalendarDate.parse(fields['day']), rate };
}

export function readReplayClock(t: ReplayClockTarget): Promise<ReplayReading> {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: t.host, port: t.port, path: REPLAY_NOW_PATH, timeout: t.timeoutMs, agent: false }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d: string) => {
        body += d;
        if (body.length > 4096) req.destroy(new Error('the replay clock answer is too long'));
      });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`the replay clock answered ${String(res.statusCode)}`));
        try {
          resolve(parseReplayReading(body));
        } catch (err) {
          reject(err instanceof Error ? err : new Error('the replay clock answer is invalid'));
        }
      });
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('the replay clock did not answer in time')));
    req.on('error', reject);
  });
}

export async function startReplayClock(t: ReplayClockTarget): Promise<RunningReplayClock> {
  let first: ReplayReading;
  try {
    first = await readReplayClock(t);
  } catch {
    throw new GranivanError('REPLAY_CLOCK_UNREACHABLE', `no reading from ${t.host}:${String(t.port)}`);
  }
  const clock = new ReplayClock(first.at, first.rate);
  let failed = 0;
  let inFlight = false;
  const timer = setInterval(() => {
    if (inFlight) return;
    inFlight = true;
    readReplayClock(t).then(
      (r) => {
        inFlight = false;
        clock.setReading(r.at, r.rate);
      },
      () => {
        inFlight = false;
        failed += 1;
      },
    );
  }, t.pollIntervalMs);
  timer.unref();
  return { clock, failedPolls: () => failed, stop: () => clearInterval(timer) };
}
