// Connects to PlanetScale exactly as the API will: same driver, same options, same pooler. psql
// succeeding in move.sh does not prove this, because postgres.js reads a connection string differently.
import postgres from 'postgres';
import { databaseUrl } from './url.ts';

const url = databaseUrl({ ...process.env, HARVOUS_DATABASE: 'planetscale' });
const sql = postgres(url, { max: 3, prepare: false, connect_timeout: 15, onnotice: () => {} });

try {
  const [{ version }] = await sql`select current_setting('server_version') as version`;
  // Several at once, and a transaction, because the pooler hands connections around between them.
  // Postgres's own tables, because an attempt that stopped halfway leaves none of Harvous's.
  await Promise.all(
    ['pg_class', 'pg_type', 'pg_index'].map((name) => sql`select count(*) from pg_class where relname = ${name}`),
  );
  await sql.begin(async (tx) => tx`select pg_advisory_xact_lock(${42})`);
  const started = performance.now();
  for (let i = 0; i < 20; i++) await sql`select 1`;
  console.log(`REPORT the API's driver connects: Postgres ${version}`);
  console.log(`REPORT ${((performance.now() - started) / 20).toFixed(1)} ms for a round trip`);
  const [{ max }] = await sql`select current_setting('max_connections') as max`;
  console.log(`REPORT the server allows ${max} connections`);
  console.log('REPORT result: ok');
} catch (error) {
  // Never the message: a connection error can quote the connection string.
  console.log(`REPORT result: FAILED with ${error?.code ?? error?.name}`);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
