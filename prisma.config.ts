// The Prisma CLI's configuration: the multi-file schema folder and the migrations
// folder. No datasource URL: `prisma generate` and `prisma validate` need none, and a
// password never goes into a URL (OD-91). The CLI never applies a migration to a
// granivan database; scripts/db/migrate.ts does (OD-94). This is the only Prisma
// config candidate (tests/guards/prisma-config-has-one-candidate.test.ts).
export default { schema: 'prisma/schema', migrations: { path: 'prisma/migrations' } };
