// What tests/guards/no-calendar-library-or-session-time-outside-the-generator.test.ts scans
// for (Step 1g0 item 3; G3): a calendar library loaded or declared, and a session time written
// by hand, in production code outside py/quant's generator. Pure, so the guard's planted
// failures run the same code as its scan of the repository.

/** The one place that loads the calendar library and writes session facts: py/quant's generator. */
export const GENERATOR = 'py/quant/src/granivan_quant/calendar/';

/**
 * Where a calendar library may be declared, and which: the generator's package declares
 * pandas-market-calendars (pinned exactly); the lockfile pins it and exchange-calendars, which
 * it depends on. Any other library, or any other manifest, is a finding.
 */
export const LIBRARY_MANIFESTS: Readonly<Record<string, readonly string[]>> = {
  'py/quant/pyproject.toml': ['pandas-market-calendars'],
  'uv.lock': ['pandas-market-calendars', 'exchange-calendars'],
};

/**
 * Calendar, holiday and trading-hours libraries. Python modules and their distribution names;
 * npm packages. pandas' own holiday calendars (`pandas.tseries.holiday`) count: they are a
 * calendar library inside an allowed one.
 */
export const CALENDAR_LIBRARIES: readonly string[] = [
  'pandas_market_calendars',
  'pandas-market-calendars',
  'exchange_calendars',
  'exchange-calendars',
  'trading_calendars',
  'trading-calendars',
  'workalendar',
  'holidays',
  'python-holidays',
  'business_calendar',
  'business-calendar',
  'pandas.tseries.holiday',
  'date-holidays',
  'nyse-holidays',
  'market-holidays',
  'us-holidays',
  '@date/holidays-us',
  'moment-business-days',
  'date-fns-holiday-us',
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/@-]/g, '\\$&');
const NAME = `(?:${CALENDAR_LIBRARIES.map(escape).join('|')})`;

/** A load of one of the libraries: Python import or importlib, JS import, require or dynamic import. */
const LOADS: readonly RegExp[] = [
  new RegExp(`^\\s*(?:from\\s+${NAME}(?:[.\\s]|$)|import\\s+${NAME}(?:[.\\s,]|$))`, 'm'),
  new RegExp(`import_module\\(\\s*["']${NAME}["']`),
  new RegExp(`__import__\\(\\s*["']${NAME}["']`),
  new RegExp(`(?:from|import|require\\(|import\\()\\s*["']${NAME}(?:/[^"']*)?["']`),
];

/** A declaration of one library in a manifest: its quoted name, alone or with extras and a version. */
const declares = (name: string): RegExp => new RegExp(`["']${escape(name)}(?:\\[[^\\]]*\\])?\\s*(?:[=<>~!]=?[^"']*)?["']|^name\\s*=\\s*["']${escape(name)}["']`, 'm');

/**
 * A session time written by hand: the regular open and close and the early close (09:30,
 * 16:00, 16:15, 13:00 New York; MK-9, MK-17, MK-18) as a clock-time string, as a Python
 * time()/datetime.time() of those hours, or as a UTC instant at one of those times on either
 * side of daylight saving (13:30/14:30, 20:00/21:00, 20:15/21:15, 17:00/18:00, 17:15/18:15).
 */
const SESSION_TIMES: readonly RegExp[] = [
  /["'`](?:0?9:30|16:00|16:15|13:00|13:15)(?::00)?(?:[^0-9"'`][^"'`]*)?["'`]/,
  /\btime\(\s*(?:9\s*,\s*30|16\s*,\s*(?:0|15)|13\s*,\s*(?:0|15))\s*[,)]/,
  /T(?:13:30|14:30|20:00|21:00|20:15|21:15|17:00|18:00|17:15|18:15):00(?:\.0+)?(?:Z|[+-]00:?00)/,
];

const MANIFEST = /(^|\/)(package\.json|package-lock\.json|pyproject\.toml|uv\.lock|requirements[^/]*\.txt)$/;
const CODE = /\.(ts|tsx|mts|cts|js|mjs|cjs|py)$/;

export function isManifest(file: string): boolean {
  return MANIFEST.test(file);
}

export function isCode(file: string): boolean {
  return CODE.test(file);
}

/** Tests, fixtures and shared vectors: a test may write a session time it checks against. */
export function isTestFile(file: string): boolean {
  return file.startsWith('tests/') || /(^|\/)tests\//.test(file) || /\.test\.(ts|mts|js|mjs)$/.test(file) || /\.type-test\.ts$/.test(file) || /^py\/[^/]+\/tests\//.test(file) || file.startsWith('evals/') || file.includes('/fixtures/');
}

/** A removed span keeps its line breaks, so a finding's line number is the file's. */
const keepLines = (span: string): string => '\n'.repeat(span.split('\n').length - 1);

/** Source text without its comments and Python docstrings (a comment may name a time; code may not). */
export function stripComments(file: string, text: string): string {
  if (file.endsWith('.py')) {
    return text
      .replace(/("""|''')[\s\S]*?\1/g, keepLines)
      .split('\n')
      .map((line) => line.replace(/(^|\s)#.*$/, '$1'))
      .join('\n');
  }
  return text
    .replace(/\/\*[\s\S]*?\*\//g, keepLines)
    .split('\n')
    .map((line) => line.replace(/(^|[^:"'`])\/\/.*$/, '$1'))
    .join('\n');
}

export interface Finding {
  readonly file: string;
  readonly what: string;
}

/**
 * The findings over a population: a library loaded in code or declared in a manifest outside
 * the allowed places, and a session time in production code outside the generator, unless
 * the file is a declared exception (file → reason).
 */
export function calendarFindings(files: ReadonlyMap<string, string>, exceptions: Readonly<Record<string, string>>): Finding[] {
  const out: Finding[] = [];
  for (const [file, text] of files) {
    if (file.startsWith(GENERATOR)) continue;
    if (isManifest(file)) {
      const allowed = Object.hasOwn(LIBRARY_MANIFESTS, file) ? (LIBRARY_MANIFESTS[file] as readonly string[]) : [];
      if (CALENDAR_LIBRARIES.some((name) => !allowed.includes(name) && declares(name).test(text))) out.push({ file, what: 'declares a calendar library' });
      continue;
    }
    if (!isCode(file)) continue;
    const code = stripComments(file, text);
    if (LOADS.some((r) => r.test(code))) out.push({ file, what: 'loads a calendar library' });
    if (isTestFile(file) || Object.hasOwn(exceptions, file)) continue;
    const lines = code.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] as string;
      if (SESSION_TIMES.some((r) => r.test(line))) out.push({ file, what: `writes a session time by hand at line ${String(i + 1)}` });
    }
  }
  return out;
}
