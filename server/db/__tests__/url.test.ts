import { describe, expect, it } from 'vitest';
import postgres from 'postgres';
import { classifyDbTarget } from '@/utils/supabase-project-ref';
import { databaseUrl, withoutRootCert } from '../url';

const supabase = {
  SUPABASE_DATABASE_URL: 'postgres://postgres.mhriprqpyvhjgdssjlfl:old@aws-1-us-east-1.pooler.supabase.com:6543/postgres',
  SUPABASE_DIRECT_URL: 'direct',
};
const both = {
  ...supabase,
  PLANETSCALE_DATABASE_URL:
    'postgresql://postgres.9lymnuxjbiv0:p%40ss%2Fw@aws-us-east-1-4.pg.psdb.cloud:5432/postgres?sslmode=verify-full&sslrootcert=system',
};

describe('withoutRootCert', () => {
  it('takes out only the root certificate, wherever it stands', () => {
    expect(withoutRootCert('postgres://a@b/c?sslmode=x&sslrootcert=system')).toBe('postgres://a@b/c?sslmode=x');
    expect(withoutRootCert('postgres://a@b/c?sslrootcert=system&sslmode=x')).toBe('postgres://a@b/c?sslmode=x');
    expect(withoutRootCert('postgres://a@b/c?sslrootcert=system')).toBe('postgres://a@b/c');
    expect(withoutRootCert(' postgres://a@b/c\n')).toBe('postgres://a@b/c');
  });
});

describe('databaseUrl', () => {
  it('stays on Supabase until the switch is set, even with both strings present', () => {
    expect(databaseUrl(both)).toBe(supabase.SUPABASE_DATABASE_URL);
    expect(databaseUrl({ SUPABASE_DIRECT_URL: 'direct' })).toBe('direct');
    expect(databaseUrl({})).toBeUndefined();
  });

  it('gives postgres.js options PlanetScale accepts', () => {
    const { options } = postgres(databaseUrl({ ...both, HARVOUS_DATABASE: 'planetscale' })!);
    expect(options.port).toEqual([6432]);
    expect(options.ssl).toBe('verify-full');
    expect(options.pass).toBe('p@ss/w');
    // Anything extra here is sent to the server as a database setting, and refused.
    expect(Object.keys(options.connection)).toEqual(['application_name']);
  });

  it('is still recognised as the live database', () => {
    expect(classifyDbTarget(databaseUrl({ ...both, HARVOUS_DATABASE: 'planetscale' })).kind).toBe('production');
  });

  it('never falls back to the old database once switched', () => {
    expect(() => databaseUrl({ ...supabase, HARVOUS_DATABASE: 'planetscale' })).toThrow(/PLANETSCALE_DATABASE_URL/);
  });
});
