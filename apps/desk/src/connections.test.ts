// T-DESK-1 (Step 0e, spec 2.3): in every desk profile, with the brake false, the live
// connection is closed and neither the client factory nor the password-file resolver is
// called for live; with the brake true (a test argument, never the constant) both open.
// Every readFrom result carries its binding.
import type { Binding } from '@granivan/core';
import type { DbClient, DbClientOptions } from '@granivan/db';
import { checkProcessConfig, type DeskConfig } from '@granivan/runtime';
import { lookupProcess, type ProcessEntry } from '@granivan/core';
import { renderYaml, validConfig, type Profile } from '../../../tests/helpers/runtime-config.ts';
import { openDeskConnections, readFrom, deskLiveConnectionCheck, type DeskConnectionDeps } from './connections.ts';

const desk = lookupProcess('desk') as ProcessEntry;

function deskConfig(profile: Profile): DeskConfig {
  const c = checkProcessConfig(
    { entry: desk, file: 'desk.yaml', text: renderYaml(validConfig('desk', profile)), dev: profile === 'dev', secretsRoot: '/run/secrets', secrets: { names: [], stats: new Map(), contents: new Map() } },
    { skipSecrets: true },
  );
  if (c.kind !== 'desk') throw new Error('not a desk config');
  return c;
}

function spies() {
  const created: DbClientOptions[] = [];
  const resolved: Binding[] = [];
  const deps: DeskConnectionDeps = {
    createDbClient: (o) => {
      created.push(o);
      const client: DbClient = { binding: o.binding, role: o.role, transaction: async (fn) => fn({} as never), close: async () => {} };
      return client;
    },
    passwordFile: (root, b) => (resolved.push(b), `${root}/db-desk-${b}`),
  };
  return { deps, created, resolved };
}

describe.each(['dev', 'paper', 'live'] as const)('profile %s', (profile) => {
  test('brake false: paper open, live closed, nothing built or resolved for live', async () => {
    const { deps, created, resolved } = spies();
    const config = deskConfig(profile);
    const conns = openDeskConnections(config, false, '/run/secrets', deps);
    expect(conns.paper.state).toBe('open');
    expect(conns.live).toEqual({ binding: 'live', state: 'closed', reason: 'LIVE_NOT_ENABLED' });
    expect(created.map((o) => [o.binding, o.role, o.database])).toEqual([['paper', 'desk_paper', 'granivan_paper']]);
    expect(resolved).toEqual(['paper']);
    expect(await deskLiveConnectionCheck(conns.live, config, 1000).run(new AbortController().signal)).toEqual({ status: 'ok', live: 'closed' });
  });

  test('brake true (test argument): both open, each labelled', async () => {
    const { deps, created, resolved } = spies();
    const conns = openDeskConnections(deskConfig(profile), true, '/run/secrets', deps);
    expect(created.map((o) => [o.binding, o.role, o.database, o.passwordFile])).toEqual([
      ['paper', 'desk_paper', 'granivan_paper', '/run/secrets/db-desk-paper'],
      ['live', 'desk_live', 'granivan_live', '/run/secrets/db-desk-live'],
    ]);
    expect(resolved).toEqual(['paper', 'live']);
    if (conns.live.state !== 'open') throw new Error('live should be open');
    expect(await readFrom(conns.paper, async () => 1)).toEqual({ binding: 'paper', value: 1 });
    expect(await readFrom(conns.live, async () => 2)).toEqual({ binding: 'live', value: 2 });
  });
});
