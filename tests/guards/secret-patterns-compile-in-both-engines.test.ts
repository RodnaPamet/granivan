// Every pattern in .secret-patterns compiles in JavaScript and in Python's re, and the
// loader refuses a pattern outside the syntax both engines read the same way. Step
// 0f's logger and egress scanner read the file in both languages, so a pattern only one
// engine accepts would be a rule that one half of the system silently lacks.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { loadSecretPatterns, subsetProblems } from '../../scripts/ci/lib/secret-scan.ts';
import { REPO_ROOT } from '../helpers/repo-files.ts';
import { readRepoSecretPatterns } from './lib/secret-vectors.ts';

jest.setTimeout(60_000);

interface Candidate {
  id: string;
  source: string;
  flags: string;
}

const venvPython = resolve(REPO_ROOT, '.venv/bin/python');
const hasVenv = spawnSync(venvPython, ['--version']).status === 0;

// Python's verdict, compiled as tests/py/secret_patterns.py compiles: re.ASCII plus
// the line's flags, with any warning treated as a refusal. -I keeps the repository's
// own modules off sys.path.
const PY_COMPILE = String.raw`
import json, re, sys, warnings
bits = {"i": re.IGNORECASE, "m": re.MULTILINE, "s": re.DOTALL}
out = {}
for c in json.load(sys.stdin):
    flags = re.ASCII
    for f in c["flags"]:
        flags |= bits[f]
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error")
            re.compile(c["source"], flags)
        out[c["id"]] = None
    except (re.error, Warning) as err:
        out[c["id"]] = str(err) or type(err).__name__
json.dump(out, sys.stdout)
`;

function pythonVerdicts(candidates: readonly Candidate[]): Record<string, string | null> {
  const run = spawnSync(venvPython, ['-I', '-c', PY_COMPILE], { input: JSON.stringify(candidates), encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`python failed: ${run.stderr}`);
  return JSON.parse(run.stdout) as Record<string, string | null>;
}

function javascriptVerdict(c: Candidate): string | null {
  try {
    new RegExp(c.source, c.flags);
    return null;
  } catch (err) {
    return (err as Error).message;
  }
}

/** The candidates that only one engine accepts, or that neither does, with each engine's refusal. */
function engineDisagreements(candidates: readonly Candidate[]): string[] {
  const py = pythonVerdicts(candidates);
  return candidates.flatMap((c) => {
    const js = javascriptVerdict(c);
    const pyVerdict = py[c.id];
    if (pyVerdict === undefined) return [`${c.id}: Python gave no verdict`];
    if (js === null && pyVerdict === null) return [];
    return [`${c.id}: JavaScript ${js === null ? 'accepts' : `refuses (${js})`}, Python ${pyVerdict === null ? 'accepts' : `refuses (${pyVerdict})`}`];
  });
}

const pythonTest = hasVenv || process.env['CI'] !== undefined ? test : test.skip;

pythonTest('every pattern in .secret-patterns compiles in JavaScript and in Python', () => {
  const candidates = readRepoSecretPatterns().map(({ id, source, flags }) => ({ id, source, flags }));
  expect(candidates.length).toBeGreaterThan(0);
  expect(engineDisagreements(candidates)).toEqual([]);
});

pythonTest('a pattern that only one engine accepts is reported', () => {
  const planted = [
    { id: 'javascript-named-group', source: '(?<name>a)', flags: '' },
    { id: 'python-named-group', source: '(?P<name>a)', flags: '' },
    // Inside the subset, and still refused by Python: a lookbehind of variable width.
    { id: 'variable-lookbehind', source: '(?<=a+)b', flags: '' },
    { id: 'both-accept', source: '(?<=ab)c', flags: 'i' },
  ];
  expect(subsetProblems('(?<=a+)b', '')).toEqual([]);
  expect(engineDisagreements(planted).map((d) => d.split(':')[0])).toEqual(['javascript-named-group', 'python-named-group', 'variable-lookbehind']);
  expect(engineDisagreements(planted)[0]).toMatch(/JavaScript accepts, Python refuses/);
  expect(engineDisagreements(planted)[1]).toMatch(/JavaScript refuses .*, Python accepts/);
});

describe('the loader refuses a regex outside the shared subset', () => {
  test.each([
    ['\\d', 'a class escape both engines read differently', 'the escape \\d'],
    ['\\s', 'Python\'s \\s is not JavaScript\'s', 'the escape \\s'],
    ['\\bkey', 'a word boundary', 'the escape \\b'],
    ['\\Akey', 'an anchor in Python, a letter in JavaScript', 'the escape \\A'],
    ['(a)\\1', 'a back reference or an octal escape', 'the escape \\1'],
    ['\\x4', 'a short hex escape', '\\x needs two hex digits'],
    ['kéy', 'a character outside ASCII', 'outside printable ASCII'],
    ['a\tb', 'a raw tab', 'outside printable ASCII'],
    ['(?<n>a)', 'a JavaScript named group', 'is not in the shared subset'],
    ['(?P<n>a)', 'a Python named group', 'is not in the shared subset'],
    ['(?i)key', 'a leading inline flag', 'is not in the shared subset'],
    ['(?s:a.b)', 'an inline flag other than i', 'is not in the shared subset'],
    ['key$', 'an end anchor', '"$"'],
    ['a.b', 'a dot without the s flag', '"." without the s flag'],
    ['a{,3}', 'a quantifier with no lower bound', 'that is not a quantifier'],
    ['a{3,1}', 'bounds the wrong way round', 'the wrong way round'],
    ['a{', 'a bare brace', 'that is not a quantifier'],
    ['a}', 'an unescaped closing brace', 'an unescaped "}"'],
    ['a]', 'an unescaped closing bracket', 'an unescaped "]"'],
    ['*a', 'nothing to repeat', 'nothing to repeat'],
    ['a**', 'a quantifier after a quantifier', 'after another quantifier'],
    ['a++', 'a possessive quantifier in Python', 'after another quantifier'],
    ['(?=a)*', 'a quantified lookaround', 'a quantified lookaround'],
    ['[]a]', 'an empty class', 'an empty class'],
    ['[[a]', 'a bracket inside a class', 'an unescaped "[" inside a class'],
    ['[a--b]', 'a set difference', '"--" inside a class'],
    ['[a&&b]', 'a set intersection', '"&&" inside a class'],
    ['[a~~b]', 'a symmetric difference', '"~~" inside a class'],
    ['[a||b]', 'a set union', '"||" inside a class'],
    ['[\\w]', 'a class escape inside a class', '(inside a class)'],
    ['[abc', 'an unclosed class', 'an unclosed "["'],
    ['(abc', 'an unclosed group', 'an unclosed "("'],
    ['abc)', 'an unmatched paren', 'an unmatched ")"'],
    ['abc\\', 'a trailing backslash', 'a trailing backslash'],
  ])('%s (%s)', (source, _why, reason) => {
    expect(subsetProblems(source, '').join('\n')).toContain(reason);
    expect(() => loadSecretPatterns(`planted | ${source} | \n`)).toThrow(/is not valid/);
  });

  test('^ under the m flag is refused, ^ without it is not', () => {
    expect(subsetProblems('^key', 'm').join('\n')).toContain('"^" under the m flag');
    expect(subsetProblems('^key', '')).toEqual([]);
  });

  test('. under the s flag is accepted', () => {
    expect(subsetProblems('a.b', 's')).toEqual([]);
  });

  test('what the subset admits', () => {
    for (const source of ['(?:a|b)+?', '(?i:key)[_.-]?id', '(?<![A-Za-z])x(?![0-9])', '(?<=x)y', '[^\\n"\']{3,}', '\\x60\\t\\n\\r\\.\\-\\/', 'a{2}b{2,}c{2,4}', '^\\$\\{\\}\\[\\]']) {
      expect([source, subsetProblems(source, '')]).toEqual([source, []]);
    }
  });
});

describe('the loader refuses a malformed file', () => {
  test.each([
    ['no-separators', 'expected "id | regex | flags"'],
    ['one | a', 'expected "id | regex | flags"'],
    ['Upper | a | ', 'is not lower-case words'],
    ['two--dashes | a | ', 'is not lower-case words'],
    ['empty |  | ', 'the regex is empty'],
    ['global | a | g', 'the flag "g" is not one of i, m, s'],
    ['unicode | a | u', 'the flag "u" is not one of i, m, s'],
    ['sticky | a | y', 'the flag "y" is not one of i, m, s'],
    ['twice | a | ii', 'the flag "i" is repeated'],
  ])('%s', (line, reason) => {
    expect(() => loadSecretPatterns(`# comment\n${line}\n`)).toThrow(reason);
  });

  test('a repeated id, and a file with no pattern', () => {
    expect(() => loadSecretPatterns('same | a | \nsame | b | \n')).toThrow('the id "same" is used twice');
    expect(() => loadSecretPatterns('# only comments\n\n')).toThrow('holds no pattern');
  });

  test('a regex may contain "|": the id ends at the first and the flags start after the last', () => {
    const [p] = loadSecretPatterns('alternation | a|b | i\n');
    expect([p?.id, p?.source, p?.flags]).toEqual(['alternation', 'a|b', 'i']);
  });

  test('every id in the real file is lower-case words joined by "-", and unique', () => {
    const ids = readRepoSecretPatterns().map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);
  });
});
