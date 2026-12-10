// G12: a key that only the dev profile declares is refused, by name, in the paper and live
// profiles. The keys come from the schemas; at least one dev-only key exists
// (worker's dev_fake_broker), so the population is never empty.
import { SCHEMAS_BY_KIND } from '../../packages/runtime/src/config/schemas/index.ts';
import { checkProcessConfig } from '../../packages/runtime/src/config/check.ts';
import { lookupProcess, type ProcessEntry, type ProcessKind } from '../../packages/core/src/process-registry.ts';
import { renderYaml, setPath, validConfig, processNameOf } from '../helpers/runtime-config.ts';
import { devOnlyKeyProblems, schemaLeafPaths } from './lib/config-schema-rules.ts';

const KINDS = Object.keys(SCHEMAS_BY_KIND) as ProcessKind[];
const sample = () => false;

test('the dev-only keys exist, and each schema set refuses them outside dev', () => {
  const devOnly = KINDS.flatMap((k) => {
    const paper = new Set(schemaLeafPaths(SCHEMAS_BY_KIND[k].paper));
    return schemaLeafPaths(SCHEMAS_BY_KIND[k].dev).filter((p) => !paper.has(p)).map((p) => `${k}:${p}`);
  });
  expect(devOnly).toContain('worker:dev_fake_broker');
  expect(KINDS.flatMap((k) => devOnlyKeyProblems(k, SCHEMAS_BY_KIND[k], (p) => validConfig(k, p), sample))).toEqual([]);
});

test('through the checker: each dev-only key in a paper and a live file refuses CONFIG_REFUSED naming it', () => {
  for (const kind of KINDS) {
    const paper = new Set(schemaLeafPaths(SCHEMAS_BY_KIND[kind].paper));
    for (const keyPath of schemaLeafPaths(SCHEMAS_BY_KIND[kind].dev).filter((p) => !paper.has(p))) {
      for (const profile of ['paper', 'live'] as const) {
        const entry = lookupProcess(processNameOf(kind, profile)) as ProcessEntry;
        const text = renderYaml(setPath(validConfig(kind, profile), keyPath, false));
        let code: string | undefined;
        let named: string | undefined;
        try {
          checkProcessConfig({ entry, file: 'c.yaml', text, dev: false, secretsRoot: '/run/secrets', secrets: { names: [], stats: new Map(), contents: new Map() } }, { skipSecrets: true });
        } catch (e) {
          code = (e as { code: string }).code;
          named = (e as { fields: { keyPath: string } }).fields.keyPath;
        }
        expect([kind, profile, code, named]).toEqual([kind, profile, 'CONFIG_REFUSED', keyPath]);
      }
    }
  }
});

test('a planted schema set whose paper profile extends dev is reported', () => {
  const real = SCHEMAS_BY_KIND.worker;
  const planted = { dev: real.dev, paper: real.dev, live: real.live };
  expect(devOnlyKeyProblems('worker', planted, (p) => validConfig('worker', p), sample)).toEqual(['worker: the dev-only key dev_fake_broker is accepted by the paper schema']);
});
