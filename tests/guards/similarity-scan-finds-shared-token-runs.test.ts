// G33: the similarity scan reports every file pair that shares a run of at least
// min_token_run tokens, and none that shares less. Its tokens ignore comments and
// whitespace, so reformatting a copied block, or rewriting its comments, does not hide
// it. A run of one or two repeated tokens (zeros and commas, closing brackets) is not
// evidence and seeds nothing. The scan is never complete while a source is unpinned,
// unresolved, unread or shares a run.
//
// Every fixture below is generated here from invented identifiers; none is taken from a
// source.
import {
  ISSUE_BODY_LIMIT,
  ISSUE_TITLE,
  SOURCES_FILE,
  buildIndex,
  codeSpan,
  hitPairs,
  incompleteReasons,
  issueAction,
  parseSimilaritySources,
  renderReport,
  reportJson,
  scanExitCode,
  sharedRuns,
  tokenize,
  type ScanReport,
  type SimilaritySource,
  type SourceScan,
} from '../../scripts/ci/lib/similarity.ts';
import { readRepoFile } from '../helpers/repo-files.ts';

/** `n` tokens of invented statements: `ledgerN = basisN + N ;`, five tokens each. */
function planted(n: number, prefix = 'ledger'): string[] {
  const out: string[] = [];
  for (let i = 0; out.length < n; i += 1) out.push(`${prefix}${i}`, '=', `basis${i}`, '+', String(i + 7), ';');
  return out.slice(0, n);
}

/** Tokens written `perLine` to a line, joined by `sep`. */
const asCode = (tokens: readonly string[], perLine: number, sep = ' '): string => {
  const lines: string[] = [];
  for (let i = 0; i < tokens.length; i += perLine) lines.push(tokens.slice(i, i + perLine).join(sep));
  return `${lines.join('\n')}\n`;
};

/** Filler that shares no token with anything else: `${word}0 ${word}1 ...`, four a statement. */
const filler = (word: string, statements: number): string[] => Array.from({ length: statements * 4 }, (_, i) => `${word}${i}`);

/** A file here and a source file that share exactly `tokens` and nothing around them. */
function pair(tokens: readonly string[]): { here: string; source: string } {
  return {
    here: asCode([...filler('settle', 12), ...tokens, ...filler('report', 12)], 8),
    // Reformatted: other line breaks, no spaces, and comments in between.
    source: `/* header */\n${asCode(filler('quote', 9), 6)}${asCode(tokens, 3, '')
      .split('\n')
      .map((l, i) => (i % 4 === 1 ? `${l} // note ${i}` : l))
      .join('\n')}${asCode(filler('venue', 5), 4)}`,
  };
}

function runsAt(k: number, shared: readonly string[]) {
  const { here, source } = pair(shared);
  return sharedRuns(buildIndex([{ path: 'src/here.ts', text: here }], k), { path: 'lib/there.js', text: source });
}

const configured = parseSimilaritySources(readRepoFile(SOURCES_FILE)).sources;

describe('tokens', () => {
  test('identifiers, numbers and single punctuation; whitespace dropped', () => {
    expect(tokenize('a.ts', 'const lot_7 = 1.5e3+$x;\n').tokens).toEqual(['const', 'lot_7', '=', '1.5e3', '+', '$x', ';']);
    expect(tokenize('a.ts', 'a  =\n\n  b').lines).toEqual([1, 1, 3]);
  });

  test.each([
    ['a.ts', 'let fee = 2; // the broker fee\n/* charged\n once */ let tax = 3;', 'let fee = 2 ; let tax = 3 ;'],
    ['a.py', 'fee = 2  # the broker fee\nmark = "# not a comment"', 'fee = 2 mark = " # not a comment "'],
    ['a.py', 'doc = """# kept\n"""\n# dropped\nx = 1', 'doc = " " " # kept " " " x = 1'],
    ['a.sql', 'select fee -- the broker fee\nfrom lots', 'select fee from lots'],
    ['a.md', 'Fee <!-- hidden\n note --> table', 'Fee table'],
    ['Dockerfile', 'FROM base # a pin\nRUN true', 'FROM base RUN true'],
    ['a.txt', 'fee # kept: no comment syntax', 'fee # kept : no comment syntax'],
  ])('%s drops its own comment syntax', (path, text, expected) => {
    expect(tokenize(path, text).tokens.join(' ')).toBe(expected);
  });

  test('line numbers survive a stripped block comment', () => {
    expect(tokenize('a.ts', '/* one\ntwo\nthree */ x').lines).toEqual([3]);
  });
});

describe('shared runs', () => {
  test.each([20, 37, 100])('a run of exactly %i tokens is found at a threshold of %i', (k) => {
    const runs = runsAt(k, planted(k));
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ file: 'src/here.ts', source: 'lib/there.js', length: k });
  });

  test.each([20, 37, 100])('a run of %i - 1 tokens is not found', (k) => {
    expect(runsAt(k, planted(k - 1))).toEqual([]);
  });

  test('the configured min_token_run: a run of exactly that length is found, one shorter is not', () => {
    const k = configured?.minTokenRun as number;
    expect(k).toBeGreaterThanOrEqual(20);
    expect(runsAt(k, planted(k)).map((r) => r.length)).toEqual([k]);
    expect(runsAt(k, planted(k - 1))).toEqual([]);
  });

  test('a longer run is reported once, at its full length, with the lines it spans', () => {
    const k = 20;
    const runs = runsAt(k, planted(k + 57));
    expect(runs).toHaveLength(1);
    const [run] = runs;
    expect(run?.length).toBe(k + 57);
    // Here: 48 filler tokens at 8 a line, so the run's 77 tokens are tokens 48 to 124: lines 7 to 16.
    expect(run?.fileLines).toEqual([7, 16]);
  });

  test('a run that starts with a uniform stretch is reported from its first token', () => {
    const k = 20;
    const uniform = Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? '0' : ','));
    const runs = runsAt(k, [...uniform, ...planted(k)]);
    expect(runs.map((r) => r.length)).toEqual([30 + k]);
  });

  test('a run of one or two repeated tokens is not evidence, however long', () => {
    const zeros = Array.from({ length: 500 }, (_, i) => (i % 2 === 0 ? '0' : ','));
    const brackets = Array.from({ length: 300 }, () => '}');
    expect(runsAt(20, zeros)).toEqual([]);
    expect(runsAt(20, brackets)).toEqual([]);
  });

  test('two separate runs in one pair are one hit pair, longest first', () => {
    const k = 20;
    const here = asCode([...planted(k + 5, 'alpha'), ...filler('settle', 6), ...planted(k + 40, 'omega')], 7);
    const source = asCode([...planted(k + 40, 'omega'), ...filler('quote', 6), ...planted(k + 5, 'alpha')], 5);
    const runs = sharedRuns(buildIndex([{ path: 'a.ts', text: here }], k), { path: 'b.ts', text: source });
    expect(runs.map((r) => r.length).sort((a, b) => a - b)).toEqual([k + 5, k + 40]);
    const scan: SourceScan = { source: SOURCE, sha: SHA_A, filesCompared: 1, binaryFiles: 0, runs, error: null };
    expect(hitPairs(scan)).toEqual([expect.objectContaining({ file: 'a.ts', source: 'b.ts', runs: 2, tokens: 2 * k + 45 })]);
    expect(hitPairs(scan)[0]?.longest.length).toBe(k + 40);
  });

  test('the same run in two files here is reported against each', () => {
    const k = 20;
    const shared = planted(k + 3);
    const index = buildIndex(
      [
        { path: 'one.ts', text: asCode(shared, 9) },
        { path: 'two.ts', text: asCode([...filler('settle', 3), ...shared], 4) },
        { path: 'three.ts', text: asCode(filler('report', 40), 6) },
      ],
      k,
    );
    expect(sharedRuns(index, { path: 'x.go', text: asCode(shared, 2) }).map((r) => r.file).sort()).toEqual(['one.ts', 'two.ts']);
  });

  test('files that share no run report nothing', () => {
    const index = buildIndex([{ path: 'a.ts', text: asCode(planted(400, 'alpha'), 8) }], 20);
    expect(sharedRuns(index, { path: 'b.ts', text: asCode(planted(400, 'omega'), 8) })).toEqual([]);
  });

  test('a threshold below 2 is refused', () => {
    expect(() => buildIndex([], 1)).toThrow(/at least 2/);
  });
});

const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);
const SOURCE: SimilaritySource = { repository: 'example-owner/example-source', licence: 'GPL-3.0', commit: SHA_A, why: 'a test', namedAs: [] };
const scanOf = (over: Partial<SourceScan> & { source?: SimilaritySource }): SourceScan => ({
  source: SOURCE,
  sha: SHA_A,
  filesCompared: 3,
  binaryFiles: 0,
  runs: [],
  error: null,
  ...over,
});
const reportOf = (...scans: SourceScan[]): ScanReport => ({ minTokenRun: 100, filesHere: 10, scans });
const HIT = { file: 'src/a.ts', fileLines: [3, 14] as const, source: 'lib/b.py', sourceLines: [40, 52] as const, length: 140 };

describe('the report is complete and clean only when every source is pinned, read at its pin, and clean', () => {
  test('pinned, read at its pin, no hit: complete', () => {
    const report = reportOf(scanOf({}));
    expect(incompleteReasons(report)).toEqual([]);
    expect(renderReport(report)).toContain('**Complete and clean.**');
    expect(JSON.parse(reportJson(report))).toMatchObject({ complete: true, sources: [{ pinned: SHA_A, read: SHA_A, hits: [] }] });
  });

  test.each<[string, ScanReport, RegExp]>([
    ['an unpinned source, even when clean', reportOf(scanOf({ source: { ...SOURCE, commit: 'unpinned' }, sha: SHA_B })), new RegExp(`unpinned; read at ${SHA_B}, pin it`)],
    ['a pinned source read at another commit', reportOf(scanOf({ sha: SHA_B })), new RegExp(`pinned to ${SHA_A} but read at ${SHA_B}`)],
    ['an unresolved source', reportOf(scanOf({ source: { ...SOURCE, repository: 'unresolved', commit: 'unpinned', namedAs: ['someproject'] }, sha: null, filesCompared: 0 })), /someproject: the docs name no repository/],
    ['a source that could not be fetched', reportOf(scanOf({ sha: null, filesCompared: 0, error: 'fetch failed: not found' })), /not scanned \(fetch failed: not found\)/],
    ['a source with no file compared', reportOf(scanOf({ filesCompared: 0 })), /no file was compared/],
    ['no file here compared', { ...reportOf(scanOf({})), filesHere: 0 }, /no file of this repository was compared/],
    ['a hit', reportOf(scanOf({ runs: [HIT] })), /1 file pair\(s\) share a run of 100 tokens or more/],
  ])('%s: not complete', (_name, report, reason) => {
    expect(incompleteReasons(report).join('\n')).toMatch(reason);
    expect(renderReport(report)).toContain('**Not complete or not clean**');
    expect(JSON.parse(reportJson(report))).toMatchObject({ complete: false });
  });

  test('a hit names both files, their lines and the run length', () => {
    const md = renderReport(reportOf(scanOf({ runs: [HIT] })));
    expect(md).toContain('| `src/a.ts` | 3-14 | example-owner/example-source | `lib/b.py` | 40-52 | 140 | 1 |');
  });

  test('a path or an error from a source is inert in the report: no mention, no reference, no split cell', () => {
    const hostile = { ...HIT, source: 'docs/@example-team #12 a|b `x`.md' };
    const md = renderReport(reportOf(scanOf({ runs: [hostile] }), scanOf({ sha: null, filesCompared: 0, error: 'fetch failed: @example | #7\nsecond line' })));
    const row = md.split('\n').find((l) => l.includes('example-team')) as string;
    expect(row).toContain('| ``docs/@example-team #12 a\\|b `x`.md`` |');
    // Every | that is not escaped is a cell boundary: seven columns, eight bars.
    expect(row.replace(/\\\|/g, '').split('|').length - 1).toBe(8);
    expect(md).toContain('not read: `fetch failed: @example \\| #7 second line`');
    // No @ or # from a source is left outside a code span.
    const outside = md.replace(/(`+)[\s\S]*?\1/g, '');
    expect(outside).not.toMatch(/@example|#7|#12/);
  });

  test('the sources as configured today are never complete while any is unpinned', () => {
    const scans = (configured?.sources ?? []).map((source) => scanOf({ source, sha: source.commit === 'unpinned' ? SHA_B : source.commit }));
    const unpinned = (configured?.sources ?? []).filter((s) => s.commit === 'unpinned');
    const reasons = incompleteReasons(reportOf(...scans));
    expect(unpinned.length === 0 || reasons.length > 0).toBe(true);
    for (const s of unpinned) {
      expect(reasons.some((r) => r.startsWith(`${s.repository === 'unresolved' ? s.namedAs.join(' / ') : s.repository}: `))).toBe(true);
    }
  });
});

describe('a code span holds any text', () => {
  test.each([
    ['plain', '`plain`'],
    ['a`b', '``a`b``'],
    ['`lead', '`` `lead ``'],
    ['a``b```c', '````a``b```c````'],
    ['a|b', '`a\\|b`'],
    ['two\nlines', '`two lines`'],
  ])('%j', (text, md) => {
    expect(codeSpan(text)).toBe(md);
  });
});

describe('the exit code and the issue follow the whole run', () => {
  const clean = reportOf(scanOf({}));
  const hit = reportOf(scanOf({ runs: [HIT] }));
  const incomplete = reportOf(scanOf({ sha: SHA_B }));
  const URL = 'https://example.invalid/run/1';

  test('exit 0 only when complete and clean', () => {
    expect([scanExitCode(clean), scanExitCode(hit), scanExitCode(incomplete)]).toEqual([0, 1, 1]);
  });

  test.each<[string, ScanReport, number | undefined, string]>([
    ['hits and no open issue open one', hit, undefined, 'open'],
    ['hits and an open issue comment on it', hit, 5, 'comment'],
    ['a complete and clean run closes the open issue', clean, 5, 'close'],
    ['a complete and clean run with no open issue does nothing', clean, undefined, 'none'],
    ['an incomplete run with no hit leaves the open issue alone', incomplete, 5, 'none'],
    ['an incomplete run with no hit and no issue does nothing', incomplete, undefined, 'none'],
  ])('%s', (_name, report, open, kind) => {
    const action = issueAction(report, renderReport(report), URL, open);
    expect(action.kind).toBe(kind);
    if (action.kind === 'open') expect(action.title).toBe(ISSUE_TITLE);
    if (action.kind === 'comment' || action.kind === 'close') expect(action.issue).toBe(5);
    if (action.kind === 'open' || action.kind === 'comment') expect(action.body.endsWith(`Run: ${URL}\n`)).toBe(true);
    if (action.kind === 'close') expect(action.comment).toContain(URL);
  });

  test('a body past the limit is cut, says so, and still names the run', () => {
    const action = issueAction(hit, 'x'.repeat(ISSUE_BODY_LIMIT + 10), URL, undefined);
    expect(action.kind).toBe('open');
    const body = action.kind === 'open' ? action.body : '';
    expect(body.length).toBeLessThan(65_536);
    expect(body).toContain('(cut short; the run log has the full list)');
    expect(body.endsWith(`Run: ${URL}\n`)).toBe(true);
  });
});
