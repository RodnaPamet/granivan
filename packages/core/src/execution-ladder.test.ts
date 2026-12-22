// The execution ladder's one reader and its move rules (Step 1g item 4; §5.1; G39, G41).
import { LADDER_CAPS, authorityOf, decideLadderMove, ladderBindingOf, readLadder } from './execution-ladder.ts';
import { LADDER_AUTHORITIES } from './owner-command.ts';

describe('the reader', () => {
  test.each(['SUPERVISED', 'PROPOSE', 'automatic', '', null, 3, undefined])('an unrecognised authority %p reads DISABLED', (x) => {
    expect(authorityOf(x)).toBe('DISABLED');
  });
  test.each(['SANDBOX', 'paper', '', null, 7])('an unrecognised binding %p reads PAPER', (x) => {
    expect(ladderBindingOf(x)).toBe('PAPER');
  });
  test('every rung reads as itself', () => {
    for (const a of LADDER_AUTHORITIES) expect(authorityOf(a)).toBe(a);
  });
  test('no row, an unverified row and another stack read DISABLED; the cap narrows', () => {
    expect(readLadder('paper', null)).toMatchObject({ effective: 'DISABLED', narrowedBy: 'NO_ROW' });
    expect(readLadder('paper', { verified: false, binding: 'PAPER', authority: 'AUTOMATIC' })).toMatchObject({ effective: 'DISABLED', narrowedBy: 'SIGNATURE' });
    expect(readLadder('paper', { verified: true, binding: 'LIVE', authority: 'AUTOMATIC' })).toMatchObject({ effective: 'DISABLED', narrowedBy: 'OTHER_STACK' });
    expect(readLadder('live', { verified: true, binding: 'LIVE', authority: 'AUTOMATIC' })).toMatchObject({ effective: 'DISABLED', narrowedBy: 'CAP' });
    expect(readLadder('paper', { verified: true, binding: 'PAPER', authority: 'AUTOMATIC' })).toMatchObject({ effective: 'AUTOMATIC', narrowedBy: null });
    expect(readLadder('paper', { verified: true, binding: 'SANDBOX', authority: 'DRY_RUN' })).toMatchObject({ binding: 'PAPER', effective: 'DRY_RUN' });
  });
});

describe('moves', () => {
  const at = (a: 'DISABLED' | 'DRY_RUN' | 'APPROVE_EACH' | 'AUTOMATIC') => readLadder('paper', { verified: true, binding: 'PAPER', authority: a });
  const move = (from: Parameters<typeof at>[0], to: string, since: bigint | null, binding = 'PAPER') =>
    decideLadderMove({ processBinding: 'paper', current: at(from), toBinding: binding, toAuthority: to, sinceLastMoveMicros: since, dwellMicros: 100n });
  test('one rung after the dwell widens; two rungs and before the dwell are refused', () => {
    expect(move('DISABLED', 'DRY_RUN', null)).toEqual({ ok: true, direction: 'WIDEN' });
    expect(move('DRY_RUN', 'APPROVE_EACH', 100n)).toEqual({ ok: true, direction: 'WIDEN' });
    expect(move('DRY_RUN', 'APPROVE_EACH', 99n)).toEqual({ ok: false, reason: 'DWELL' });
    expect(move('DISABLED', 'APPROVE_EACH', null)).toEqual({ ok: false, reason: 'TWO_RUNGS' });
    expect(move('DISABLED', 'AUTOMATIC', 10_000n)).toEqual({ ok: false, reason: 'TWO_RUNGS' });
  });
  test('narrowing is instant, by any number of rungs', () => {
    expect(move('AUTOMATIC', 'DISABLED', 0n)).toEqual({ ok: true, direction: 'NARROW' });
    expect(move('AUTOMATIC', 'UNHEARD_OF', 0n)).toEqual({ ok: true, direction: 'NARROW' });
  });
  test('another stack may only be set to DISABLED', () => {
    expect(move('DISABLED', 'DRY_RUN', null, 'LIVE')).toEqual({ ok: false, reason: 'OTHER_STACK' });
    expect(move('DISABLED', 'DISABLED', null, 'LIVE')).toEqual({ ok: true, direction: 'NARROW' });
  });
  test('LIVE cannot widen above its cap', () => {
    const live = readLadder('live', { verified: true, binding: 'LIVE', authority: 'DISABLED' });
    expect(decideLadderMove({ processBinding: 'live', current: live, toBinding: 'LIVE', toAuthority: 'DRY_RUN', sinceLastMoveMicros: null, dwellMicros: 1n })).toEqual({ ok: false, reason: 'ABOVE_CAP' });
  });
  test('the caps are frozen', () => {
    expect(Object.isFrozen(LADDER_CAPS)).toBe(true);
  });
});
