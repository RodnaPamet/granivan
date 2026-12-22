// One session table, and nothing else that knows the market's hours (Step 1g0 item 3; G3).
// py/quant's generator (py/quant/src/granivan_quant/calendar/) is the one place that loads a
// calendar library (pandas_market_calendars, pinned exactly in py/quant's dev group and
// uv.lock) and writes session facts; every process reads the committed table through the one
// reader (packages/core session-table.ts, py/core session_table.py). This guard fails on:
//
//   - a calendar, holiday or trading-hours library loaded anywhere else, tests included
//     (Python import or importlib, JS import or require), or declared in any other manifest;
//   - a session time written by hand in production code outside the generator: 09:30, 16:00,
//     16:15 or 13:00 as a clock-time string or a Python time(), or a UTC instant at one of the
//     session's boundary times. Comments and docstrings are not code and are not scanned.
//
// Tests, fixtures and shared vectors may write the times they check against. A production
// file that must hold such a literal for another reason is a declared exception below, with
// its reason. The population is every code and manifest file git lists outside docs/.
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { GENERATOR, LIBRARY_MANIFESTS, calendarFindings, isCode, isManifest } from './lib/calendar-sources.ts';

/** Production files allowed to hold a session-time literal, each with its reason. */
export const SESSION_TIME_EXCEPTIONS: Readonly<Record<string, string>> = {
  'py/broker_fake/src/granivan_broker_fake/broker.py':
    "DEFAULT_START, the fake broker's own clock start (the dev day's 09:30 open, an instant, not a session fact anyone reads); the dev stack runs it on the replay clock",
  'py/core/src/granivan_core/testing/broker_contract.py': "the broker contract suite's seeded market hours, test support that every broker's own tests run",
};

/** This guard and its reader, which hold the planted library loads as text. */
const SELF = ['tests/guards/no-calendar-library-or-session-time-outside-the-generator.test.ts', 'tests/guards/lib/calendar-sources.ts'];

function population(): Map<string, string> {
  const files = repoFiles().filter((f) => !f.startsWith('docs/') && !SELF.includes(f) && (isCode(f) || isManifest(f)));
  return new Map(files.map((f) => [f, readRepoFile(f)]));
}

test('the repository: no calendar library and no hand-written session time outside the generator', () => {
  const files = population();
  expect(files.size).toBeGreaterThan(500);
  // The generator is in the population and loads the library; its manifests declare it.
  expect([...files.keys()].some((f) => f.startsWith(GENERATOR))).toBe(true);
  expect(files.get(`${GENERATOR}library.py`)).toMatch(/LIBRARY: Final = "pandas_market_calendars"/);
  for (const m of Object.keys(LIBRARY_MANIFESTS)) expect(files.get(m)).toMatch(/pandas-market-calendars/);
  expect(calendarFindings(files, SESSION_TIME_EXCEPTIONS)).toEqual([]);
});

test('every declared exception exists and still holds a session time (an exception that no longer needs one is removed)', () => {
  const files = population();
  for (const [file, reason] of Object.entries(SESSION_TIME_EXCEPTIONS)) {
    expect(files.has(file)).toBe(true);
    expect(reason.length).toBeGreaterThan(30);
    expect(calendarFindings(new Map([[file, files.get(file) ?? '']]), {}).length).toBeGreaterThan(0);
  }
});

describe('planted failures', () => {
  const findings = (entries: Record<string, string>) => calendarFindings(new Map(Object.entries(entries)), SESSION_TIME_EXCEPTIONS).map((f) => `${f.file}: ${f.what}`);

  test.each([
    ['py/quant/src/granivan_quant/skeleton.py', 'import pandas_market_calendars as mcal\n'],
    ['py/quant/src/granivan_quant/x.py', 'from exchange_calendars import get_calendar\n'],
    ['py/core/src/granivan_core/x.py', 'import holidays\n'],
    ['py/core/src/granivan_core/y.py', 'from pandas.tseries.holiday import USFederalHolidayCalendar\n'],
    ['py/quant/src/granivan_quant/z.py', 'm = importlib.import_module("pandas_market_calendars")\n'],
    ['apps/worker/src/observer/hours.ts', "import Holidays from 'date-holidays';\n"],
    ['apps/worker/src/observer/days.ts', "const b = require('moment-business-days');\n"],
    ['py/quant/tests/test_x.py', 'import exchange_calendars\n'],
  ])('a calendar library loaded in %s is reported', (file, text) => {
    expect(findings({ [file]: text })).toEqual([`${file}: loads a calendar library`]);
  });

  test.each([
    ['package.json', '{ "dependencies": { "date-holidays": "3.23.0" } }'],
    ['py/core/pyproject.toml', 'dependencies = ["holidays==0.60"]\n'],
    ['py/quant/pyproject.toml.bak/pyproject.toml', 'dependencies = ["exchange-calendars==4.13.4"]\n'],
    // The generator's own manifest declares pandas-market-calendars only.
    ['py/quant/pyproject.toml', 'dev = ["pandas-market-calendars==5.7.2", "holidays==0.60"]\n'],
    ['uv.lock', 'name = "pandas-market-calendars"\nname = "workalendar"\n'],
  ])('a calendar library declared in %s is reported', (file, text) => {
    expect(findings({ [file]: text })).toEqual([`${file}: declares a calendar library`]);
  });

  test.each([
    ['apps/worker/src/queue/window.ts', "const OPEN = '09:30';"],
    ['services/executor/src/time-exit.ts', 'const close = "16:15";'],
    ['apps/worker/src/observer/close.ts', 'const at = Instant.parse(`${d}T21:00:00.000000Z`);'],
    ['py/quant/src/granivan_quant/exits.py', 'CLOSE = time(16, 0)\n'],
    ['py/quant/src/granivan_quant/early.py', 'EARLY = datetime.time(13, 0)\n'],
    ['packages/core/src/hours.ts', "const close = '2026-12-14T20:00:00Z';"],
  ])('a session time written by hand in %s is reported', (file, text) => {
    expect(findings({ [file]: text })).toEqual([`${file}: writes a session time by hand at line 1`]);
  });

  test('a comment, a docstring, a test, the generator and a declared exception are not findings', () => {
    expect(
      findings({
        'apps/worker/src/a.ts': "// SPY options trade to '16:15' ET (MK-9)\nconst x = 1;\n/* the '09:30' open */",
        'py/quant/src/granivan_quant/b.py': '"""Closes at "16:00" New York."""\nx = 1  # "13:00" early close\n',
        'apps/worker/src/c.test.ts': "const OPEN = '2026-12-14T14:30:00.000000Z';",
        'py/quant/tests/test_d.py': 'OPEN = "09:30"\n',
        'services/executor/tests/fixture.ts': "const at = '2026-12-14T21:00:00Z';",
        [`${GENERATOR}build.py`]: 'from x import time\nCLOSE = time(16, 0)\n',
        [`${GENERATOR}library.py`]: 'm = importlib.import_module("pandas_market_calendars")\n',
        'py/broker_fake/src/granivan_broker_fake/broker.py': 'DEFAULT_START = "2026-12-14T14:30:00.000000Z"\n',
        'uv.lock': 'name = "pandas-market-calendars"\n',
      }),
    ).toEqual([]);
  });

  test("the line of a finding is the file's own, past a multi-line docstring", () => {
    expect(findings({ 'py/quant/src/granivan_quant/e.py': '"""One.\n\nTwo.\n"""\nX = 1\nOPEN = "09:30"\n' })).toEqual(['py/quant/src/granivan_quant/e.py: writes a session time by hand at line 6']);
  });
});
