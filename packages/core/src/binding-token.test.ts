// Step 0e item 5: whole-token matching, against the shared vectors (Python runs the same file).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as fc from 'fast-check';
import { REPO_ROOT } from '../../../tests/helpers/repo-files.ts';
import { bindingTokensIn, endsInBinding, tokensOf, type Binding } from './binding-token.ts';

interface TokenCase {
  text: string;
  tokens: string[];
  bindings: Binding[];
  ends_in?: Binding | null;
}
const cases = (JSON.parse(readFileSync(join(REPO_ROOT, 'evals/config/vectors.json'), 'utf8')) as { tokens: TokenCase[] }).tokens;

test.each(cases.map((c) => [JSON.stringify(c.text), c] as const))('token vector %s', (_n, c) => {
  expect(tokensOf(c.text)).toEqual(c.tokens);
  expect(bindingTokensIn(c.text)).toEqual(c.bindings);
  for (const b of ['paper', 'live'] as const) expect(endsInBinding(c.text, b)).toBe(c.ends_in === b);
});

test('a name of non-binding words plus -paper ends in paper and carries only paper (property)', async () => {
  const word = fc.stringMatching(/^[a-z][a-z0-9]{0,8}$/).filter((w) => w !== 'paper' && w !== 'live');
  await fc.assert(
    fc.property(fc.array(word, { minLength: 1, maxLength: 5 }), fc.constantFrom('-', '_', '.'), (words, sep) => {
      const name = `${words.join(sep)}-paper`;
      expect(endsInBinding(name, 'paper')).toBe(true);
      expect(bindingTokensIn(name)).toEqual(['paper']);
    }),
  );
});
