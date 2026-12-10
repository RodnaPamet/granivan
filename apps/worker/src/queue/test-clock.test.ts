// The test clock (Step 0f, spec 2.1.5): pg-boss's TestClock follows 0b2's SteppingClock, so a
// test moves granivan's time and pg-boss's together; production never sets pg-boss's clock.
import { Instant, SteppingClock } from '@granivan/core';
import { linkClocks } from './test-clock.ts';
import { constructorOptions } from './pgboss-adapter.ts';
import { readRepoFile, repoFiles } from '../../../../tests/helpers/repo-files.ts';

test('the linked pg-boss clock starts at the stepping clock and follows it on step()', async () => {
  const stepping = new SteppingClock(Instant.fromEpochMillis(Date.parse('2026-12-10T09:17:00Z')), 0n);
  const linked = linkClocks(stepping);
  expect(linked.pgboss.now()).toBe(Date.parse('2026-12-10T09:17:00Z'));
  stepping.advance(86_400_000_000n);
  await linked.step();
  expect(linked.pgboss.now()).toBe(Date.parse('2026-12-11T09:17:00Z'));
});

test('the production constructor sets no clock', () => {
  const o = constructorOptions({ host: 'h', port: 1, database: 'd', user: 'u', password: () => 'p', poolSize: 1, applicationName: 'a', connectTimeoutMs: 100 });
  expect(o).not.toHaveProperty('clock');
});

test('no file but a test imports the test clock', () => {
  const importers = repoFiles()
    .filter((f) => /\.ts$/.test(f) && !f.endsWith('.test.ts') && f !== 'apps/worker/src/queue/test-clock.ts')
    .filter((f) => /from '[^']*test-clock(\.ts)?'/.test(readRepoFile(f)));
  expect(importers).toEqual([]);
});
