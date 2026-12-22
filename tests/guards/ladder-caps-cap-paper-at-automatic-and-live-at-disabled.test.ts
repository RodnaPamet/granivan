// G41 and Step 1g item 4: the execution ladder's source constants cap PAPER at AUTOMATIC and
// LIVE at DISABLED in this phase (the owner's confirmation of 2026-12-12, Step 1R). A change to
// either cap is a change to this guard, reviewed as such. The guard reads the declaration
// itself (bounded with source-blocks) and the module's value, and each planted widening turns
// it red.
import { LADDER_CAPS, readLadder } from '../../packages/core/src/execution-ladder.ts';
import { readRepoFile } from '../helpers/repo-files.ts';

const FILE = 'packages/core/src/execution-ladder.ts';

function capProblems(text: string): string[] {
  const m = /export const LADDER_CAPS:[^=]*=\s*Object\.freeze\(\{([^}]*)\}\);/.exec(text);
  if (m === null) return ['LADDER_CAPS is not one frozen object literal'];
  const body = m[1] ?? '';
  const out: string[] = [];
  if (!/\bPAPER:\s*'AUTOMATIC'/.test(body)) out.push('PAPER is not capped at AUTOMATIC');
  if (!/\bLIVE:\s*'DISABLED'/.test(body)) out.push('LIVE is not capped at DISABLED');
  if ((text.match(/LADDER_CAPS\s*[:=]/g) ?? []).length !== 1) out.push('LADDER_CAPS is declared more than once');
  return out;
}

test('the real constants: PAPER at AUTOMATIC, LIVE at DISABLED, and the reader obeys them', () => {
  expect(capProblems(readRepoFile(FILE))).toEqual([]);
  expect(LADDER_CAPS).toEqual({ PAPER: 'AUTOMATIC', LIVE: 'DISABLED' });
  expect(readLadder('live', { verified: true, binding: 'LIVE', authority: 'AUTOMATIC' }).effective).toBe('DISABLED');
  expect(readLadder('paper', { verified: true, binding: 'PAPER', authority: 'AUTOMATIC' }).effective).toBe('AUTOMATIC');
});

test.each([
  ['LIVE widened', (t: string) => t.replace("LIVE: 'DISABLED'", "LIVE: 'DRY_RUN'"), /LIVE is not capped/],
  ['PAPER narrowed or renamed', (t: string) => t.replace("PAPER: 'AUTOMATIC'", "PAPER: 'APPROVE_EACH'"), /PAPER is not capped/],
  ['a second declaration', (t: string) => `${t}\nexport let LADDER_CAPS = {};\n`, /more than once/],
  ['a computed cap', (t: string) => t.replace(/Object\.freeze\(\{[^}]*\}\)/, 'Object.freeze(computeCaps())'), /not one frozen object literal/],
])('a planted %s turns it red', (_name, plant, want) => {
  expect(capProblems(plant(readRepoFile(FILE))).join('\n')).toMatch(want);
});
