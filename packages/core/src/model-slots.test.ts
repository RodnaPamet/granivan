// The model slots (Step 1c item 9; G22, G46): every slot exists, is created at OFF, answers
// ABSENT without a call, and a slot above SHADOW is refused at creation.
import { GranivanError } from './errors.ts';
import { ABSENT, MODEL_SLOTS, SLOT_AUTHORITIES, createSlot, isAboveShadow, slotsAboveShadow, slotsOf, type SlotDefinition } from './model-slots.ts';

describe('model slots', () => {
  it('names every slot of the layer table once: five layers, two systems', () => {
    const names = MODEL_SLOTS.map((s) => s.name);
    expect(new Set(names).size).toBe(10);
    for (const layer of ['observer', 'analyzer', 'validator', 'executor', 'recorder']) for (const system of ['system-1', 'system-2']) expect(names).toContain(`${layer}-${system}`);
  });

  it('creates every slot at OFF in Phase 1, none above SHADOW (G46)', () => {
    expect(slotsAboveShadow(MODEL_SLOTS)).toEqual([]);
    for (const s of MODEL_SLOTS) expect(createSlot(s).authority).toBe('OFF');
  });

  it('runs the Validator slots in validator-review and the rest in the worker', () => {
    expect(slotsOf('validator-review').map((s) => s.definition.layer)).toEqual(['validator', 'validator']);
    expect(slotsOf('worker')).toHaveLength(8);
  });

  it('answers ABSENT with no call record at OFF (G22: absent is its own answer)', async () => {
    for (const s of slotsOf('worker')) {
      const a = await s.ask();
      expect(a).toEqual({ slot: s.definition.name, authority: 'OFF', answer: ABSENT, callRecordHashes: [] });
    }
  });

  it.each(['VETO', 'SELECT'] as const)('refuses a slot created at %s with MODEL_SLOT_ABOVE_SHADOW', (authority) => {
    const def: SlotDefinition = { ...(MODEL_SLOTS[3] as SlotDefinition), initialAuthority: authority };
    expect(isAboveShadow(authority)).toBe(true);
    expect(slotsAboveShadow([def])).toEqual([def.name]);
    let code: string | undefined;
    try {
      createSlot(def);
    } catch (e) {
      code = e instanceof GranivanError ? e.code : undefined;
    }
    expect(code).toBe('MODEL_SLOT_ABOVE_SHADOW');
  });

  it('allows SHADOW, the highest initial rung, and refuses an authority outside the ladder', () => {
    const shadow: SlotDefinition = { ...(MODEL_SLOTS[0] as SlotDefinition), initialAuthority: 'SHADOW' };
    expect(createSlot(shadow).authority).toBe('SHADOW');
    const bogus = { ...(MODEL_SLOTS[0] as SlotDefinition), initialAuthority: 'ROOT' } as unknown as SlotDefinition;
    expect(slotsAboveShadow([bogus])).toEqual([bogus.name]);
    expect(SLOT_AUTHORITIES).toEqual(['OFF', 'SHADOW', 'VETO', 'SELECT']);
  });
});
