// The one superuser helper works from a tamper directory, and its migrator connection is
// the migrator.
import { withSuperuserForTamperTest } from '../helpers/db/tamper.ts';

jest.setTimeout(30_000);

test('withSuperuserForTamperTest connects as the cluster superuser, and t.migrator as migrator_paper', async () => {
  await withSuperuserForTamperTest(async (t) => {
    const su = await t.superuser.query<{ u: string; s: boolean }>(
      'SELECT current_user::text AS u, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS s',
    );
    expect(su[0]?.s).toBe(true);
    const m = await t.migrator('paper');
    expect(await m.query('SELECT current_user::text AS u')).toEqual([{ u: 'migrator_paper' }]);
  });
});
