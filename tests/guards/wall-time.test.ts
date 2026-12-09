import { percentile, summarise } from '../../scripts/ci/lib/wall-time.ts';

test('nearest-rank percentiles', () => {
  const s = [60, 120, 180, 240, 300, 360, 420, 480, 540, 600];
  expect(percentile(s, 50)).toBe(300);
  expect(percentile(s, 90)).toBe(540);
  expect(percentile([], 90)).toBeNull();
});

test('a window with no run is reported as not measured, never as within budget', () => {
  expect(summarise([], 7)).toMatch(/\| 0 \| no runs \| no runs \| NOT MEASURED/);
});

test('a p90 above 15 minutes is reported over budget', () => {
  const run = (id: number, minutes: number) => ({ id, startedAt: '2027-01-01T00:00:00Z', updatedAt: new Date(Date.parse('2027-01-01T00:00:00Z') + minutes * 60_000).toISOString() });
  expect(summarise([run(1, 5), run(2, 16)], 7)).toMatch(/OVER the 15-minute budget/);
});
