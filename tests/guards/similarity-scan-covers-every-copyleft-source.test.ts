// G33: deploy/similarity-sources.yaml lists every repository whose licence column in
// docs/roadmap/04-port-github.md or its appendix reads GPL, AGPL, LGPL or no licence,
// as a source or as an exclusion with a reason; it names nothing those docs do not; and
// every source's commit is a full SHA or `unpinned`, nothing in between. Names the docs
// add only in prose are listed by hand (the file's header says how they were found);
// this guard holds the licence columns.
import { SOURCES_FILE, UNPINNED, parseSimilaritySources, type SimilaritySources } from '../../scripts/ci/lib/similarity.ts';
import { COPYLEFT_OR_NONE, copyleftLicenceRows, mentions, uncoveredRows, unknownNames } from './lib/similarity-sources.ts';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';

const PORT = 'docs/roadmap/04-port-github.md';
const APPENDIX = 'docs/roadmap/04-port-github-appendix.md';
const DOCS = [PORT, APPENDIX] as const;

const text = readRepoFile(SOURCES_FILE);
const parsed = parseSimilaritySources(text);
const config = parsed.sources as SimilaritySources;

describe('the sources file', () => {
  test('parses, with every required key on every entry', () => {
    expect(parsed.problems).toEqual([]);
    expect(config.sources.length).toBeGreaterThan(10);
  });

  test('every commit is a full SHA or unpinned, and nothing else', () => {
    for (const s of config.sources) expect(s.commit === UNPINNED || /^[0-9a-f]{40}$/.test(s.commit)).toBe(true);
  });

  test('min_token_run carries its reason in a comment', () => {
    const comment = text.match(/^# min_token_run: (\d+) tokens\.(.*)$/m);
    expect(Number(comment?.[1])).toBe(config.minTokenRun);
    expect(text.slice(0, text.indexOf('\nmin_token_run:'))).toMatch(/^# .*Measured on \d{4}-\d{2}-\d{2}/m);
  });

  test('every source is copyleft or unlicensed by the licence it records', () => {
    expect(config.sources.filter((s) => !COPYLEFT_OR_NONE.test(s.licence)).map((s) => s.repository)).toEqual([]);
  });

  test('every not_compared path is a file git lists', () => {
    const files = new Set(repoFiles());
    expect(config.notCompared.filter((n) => !files.has(n.path)).map((n) => n.path)).toEqual([]);
  });
});

describe('every copyleft or unlicensed licence-column row is covered', () => {
  test.each(DOCS)('%s', (doc) => {
    expect(uncoveredRows(doc, readRepoFile(doc), config)).toEqual([]);
  });

  test('the rows are read: the main file has more than twenty, each naming a known source', () => {
    const rows = copyleftLicenceRows(readRepoFile(PORT));
    expect(rows.length).toBeGreaterThan(20);
    expect(rows.some((r) => mentions(r.subject, 'Lumiwealth/lumibot'))).toBe(true);
  });

  test('dropping a source uncovers its rows', () => {
    const without = { ...config, sources: config.sources.filter((s) => s.repository !== 'Lumiwealth/lumibot') };
    expect(uncoveredRows(PORT, readRepoFile(PORT), without).join('\n')).toMatch(/GPL-3\.0 \*\*\(not usable\)\*\*/);
  });

  test('dropping an exclusion uncovers its rows', () => {
    const without = { ...config, excluded: config.excluded.filter((x) => x.name !== 'lballabio/QuantLib') };
    expect(uncoveredRows(APPENDIX, readRepoFile(APPENDIX), without)).toHaveLength(1);
  });

  test('every name in the sources file is written, as is, in the docs', () => {
    expect(unknownNames(config, DOCS.map((d) => readRepoFile(d)).join('\n'))).toEqual([]);
  });

  test('a name the docs do not write is refused', () => {
    const extra = { ...config, excluded: [...config.excluded, { name: 'example-owner/never-named', licence: 'GPL', reason: 'r', namedAs: [] }] };
    expect(unknownNames(extra, DOCS.map((d) => readRepoFile(d)).join('\n'))).toEqual([expect.stringContaining('"example-owner/never-named" is not named')]);
  });
});

describe('the licence-column reader', () => {
  const table = (rows: string): string => `| From | Licence | Use |\n| --- | --- | --- |\n${rows}`;

  test.each([
    ['GPL-3.0', 'x/gpl'],
    ['AGPL-3.0-only (study only)', 'x/agpl'],
    ['LGPL-3.0 / MIT', 'x/lgpl'],
    ['none (all rights reserved)', 'x/none'],
    ['no licence file', 'x/nolicence'],
    ['NOASSERTION', 'x/noassertion'],
  ])('reads "%s" as copyleft or unlicensed', (licence, from) => {
    expect(copyleftLicenceRows(table(`| ${from} | ${licence} | idea |\n`))).toEqual([{ line: 3, licence, subject: `${licence} | ${from}` }]);
  });

  test.each(['MIT', 'Apache-2.0', 'BSD-3-Clause', 'BSL-1.1'])('skips %s', (licence) => {
    expect(copyleftLicenceRows(table(`| x/y | ${licence} | idea |\n`))).toEqual([]);
  });

  test('skips a fenced block and a table with no column naming a repository', () => {
    expect(copyleftLicenceRows(`\`\`\`\n${table('| x/y | GPL | idea |\n')}\`\`\`\n`)).toEqual([]);
    expect(copyleftLicenceRows('| Licence | Rule |\n| --- | --- |\n| GPL | never copy |\n')).toEqual([]);
  });

  test('a row covered only by a name inside a longer word is not covered', () => {
    const sources = { ...config, sources: [{ repository: 'x/gpl', licence: 'GPL', commit: UNPINNED, why: 'w', namedAs: [] }], excluded: [] };
    expect(uncoveredRows('d.md', table('| x/gpl-fork | GPL | idea |\n'), sources)).toHaveLength(1);
    expect(uncoveredRows('d.md', table('| x/gpl.v2 | GPL | idea |\n'), sources)).toHaveLength(1);
    expect(uncoveredRows('d.md', table('| fork-x/gpl | GPL | idea |\n'), sources)).toHaveLength(1);
    expect(uncoveredRows('d.md', table('| see x/gpl. | GPL | idea |\n'), sources)).toEqual([]);
    expect(uncoveredRows('d.md', table('| x/gpl | GPL | idea |\n'), sources)).toEqual([]);
  });
});

describe('a planted mistake in the sources file is refused', () => {
  const entry = 'repository: example-owner/example\n    licence: GPL\n    commit: unpinned\n    why: a test';
  const file = (over: { run?: string; source?: string; extra?: string } = {}): string =>
    `min_token_run: ${over.run ?? '100'}\nsources:\n  - ${over.source ?? entry}\nexcluded: []\nnot_compared: []\n${over.extra ?? ''}`;

  test('the planted base is valid', () => {
    expect(parseSimilaritySources(file()).problems).toEqual([]);
  });

  test.each<[string, string, RegExp]>([
    ['a branch name for a commit', file({ source: entry.replace('unpinned', 'main') }), /commit must be a full 40-character SHA or unpinned, not "main"/],
    ['HEAD for a commit', file({ source: entry.replace('unpinned', 'HEAD') }), /not "HEAD"/],
    ['a short SHA', file({ source: entry.replace('unpinned', 'abc1234') }), /not "abc1234"/],
    ['an upper-case SHA', file({ source: entry.replace('unpinned', 'A'.repeat(40)) }), /full 40-character SHA/],
    ['a missing why', file({ source: entry.replace('\n    why: a test', '') }), /why is required/],
    ['a missing commit', file({ source: entry.replace('\n    commit: unpinned', '') }), /commit is required/],
    ['an unknown key', file({ source: `${entry}\n    branch: main` }), /unknown key branch/],
    ['a URL for a repository', file({ source: entry.replace('example-owner/example', 'https://github.com/example-owner/example') }), /repository must be owner\/name/],
    ['an unresolved source with no named_as', file({ source: entry.replace('example-owner/example', 'unresolved') }), /needs named_as/],
    ['a pinned unresolved source', file({ source: `${entry.replace('example-owner/example', 'unresolved').replace('unpinned', 'a'.repeat(40))}\n    named_as: [x]` }), /cannot be pinned/],
    ['no min_token_run', file().replace('min_token_run: 100\n', ''), /min_token_run is required/],
    ['a min_token_run below the range', file({ run: '5' }), /min_token_run must be an integer from 20 to 500/],
    ['a fractional min_token_run', file({ run: '100.5' }), /min_token_run must be an integer/],
    ['an empty sources list', file().replace(/sources:\n {2}- [\s\S]*?\nexcluded/, 'sources: []\nexcluded'), /sources is empty/],
    ['a second listing of a name', file({ source: `${entry}\n    named_as: [Example-Owner/Example]` }), /is already listed at sources\[0\]/],
    ['a glob in not_compared', file().replace('not_compared: []', 'not_compared:\n  - path: "*.lock"\n    reason: r'), /must name one file exactly/],
    ['an unknown top-level key', file({ extra: 'pinned_by: someone\n' }), /unknown key pinned_by/],
  ])('%s', (_name, yamlText, problem) => {
    const result = parseSimilaritySources(yamlText);
    expect(result.sources).toBeUndefined();
    expect(result.problems.join('\n')).toMatch(problem);
  });
});
