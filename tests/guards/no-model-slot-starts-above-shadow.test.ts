// No model slot is created above SHADOW (G46; Step 1c item 9). The registry of §6's slots
// (packages/core/src/model-slots.ts) holds every slot at an initial authority of OFF or
// SHADOW, every slot of it can be created, and the worker's slots run at OFF. createSlot
// refuses a slot above SHADOW with MODEL_SLOT_ABOVE_SHADOW, so no code path can make one.
// The population check reads every source file git lists outside docs/ and the tests (which
// plant such slots on purpose) and reports an initial authority written above SHADOW.
import { MODEL_SLOTS, createSlot, slotsAboveShadow, type SlotDefinition } from '../../packages/core/src/model-slots.ts';
import { workerSlots } from '../../apps/worker/src/model-slots/index.ts';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';

const WRITES_AUTHORITY = /initial[_]?[Aa]uthority['"]?\s*[:=]\s*['"]([A-Z_]+)['"]/g;
const AT_MOST_SHADOW = new Set(['OFF', 'SHADOW']);

export function sourceProblems(files: ReadonlyMap<string, string>): string[] {
  const out: string[] = [];
  for (const [file, text] of files) for (const m of text.matchAll(WRITES_AUTHORITY)) if (!AT_MOST_SHADOW.has(m[1] as string)) out.push(`${file}: writes an initial authority of ${m[1] as string}`);
  return out;
}

const population = () =>
  new Map(
    repoFiles()
      .filter((f) => !f.startsWith('docs/') && !f.startsWith('tests/') && !f.endsWith('.test.ts') && !/^py\/[^/]+\/tests\//.test(f) && /\.(ts|py|json|ya?ml)$/.test(f))
      .map((f) => [f, readRepoFile(f)]),
  );

test('the registry: every slot starts at OFF or SHADOW, and every one can be created', () => {
  expect(MODEL_SLOTS.length).toBe(10);
  expect(slotsAboveShadow(MODEL_SLOTS)).toEqual([]);
  for (const d of MODEL_SLOTS) expect(createSlot(d).authority).toBe(d.initialAuthority);
  expect(workerSlots().every((s) => s.authority === 'OFF')).toBe(true);
});

test('the repository writes no initial authority above SHADOW', () => {
  expect(sourceProblems(population())).toEqual([]);
});

describe('planted failures', () => {
  const veto: SlotDefinition = { ...(MODEL_SLOTS[2] as SlotDefinition), initialAuthority: 'VETO' };

  test('a slot defined above SHADOW is reported and cannot be created', () => {
    expect(slotsAboveShadow([...MODEL_SLOTS, veto])).toEqual(['analyzer-system-1']);
    expect(() => createSlot(veto)).toThrow(expect.objectContaining({ code: 'MODEL_SLOT_ABOVE_SHADOW' }));
    // An authority outside the ladder is refused too.
    expect(slotsAboveShadow([{ ...veto, initialAuthority: 'ON' as never }])).toEqual(['analyzer-system-1']);
  });

  test('a source file that writes an initial authority above SHADOW is reported', () => {
    const planted = new Map([
      ['packages/core/src/model-slots.ts', "slot('analyzer', 'system-2', 'worker', 'SELECT', '10c'), initialAuthority: 'SELECT',"],
      ['py/quant/slots.py', 'initial_authority = "VETO"'],
      ['apps/worker/src/model-slots/x.ts', "initialAuthority: 'OFF'"],
    ]);
    expect(sourceProblems(planted)).toEqual(['packages/core/src/model-slots.ts: writes an initial authority of SELECT', 'py/quant/slots.py: writes an initial authority of VETO']);
  });
});
