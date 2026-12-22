// Where a stream resumes (Step 1h item 4; §9.2): after the client's (chain_id, seq) when it is
// this chain's and at or below the head; otherwise a reset to the head.
import { resumeFrom } from './stream.ts';

const CHAIN = '0b6f0c4e-1d2a-4c3b-9a8f-7e6d5c4b3a21';

test.each([
  ['no id', undefined, { after: 10n, reset: false }],
  ['an empty id', '', { after: 10n, reset: false }],
  ['the head', `${CHAIN}:10`, { after: 10n, reset: false }],
  ['a seq below the head', `${CHAIN}:3`, { after: 3n, reset: false }],
  ['zero', `${CHAIN}:0`, { after: 0n, reset: false }],
  ['a seq past the head', `${CHAIN}:11`, { after: 10n, reset: true }],
  ['another chain', `system:3`, { after: 10n, reset: true }],
  ['a leading zero', `${CHAIN}:03`, { after: 10n, reset: true }],
  ['no seq', CHAIN, { after: 10n, reset: true }],
] as const)('%s', (_n, id, want) => {
  expect(resumeFrom(id, CHAIN, 10n)).toEqual(want);
});
