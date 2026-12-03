/**
 * @file run_migrations.js
 * @description Executes all SQL migrations in supabase/migrations/ sequentially
 * against PostgreSQL / Supabase using DATABASE_URL.
 *
 * Usage (PowerShell):
 *   cd C:\Users\TAHAR\Desktop\travelgo-main\backend
 *   $env:DATABASE_URL="postgresql://..."
 *   npm.cmd run migrate
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { PostgresStoreAdapter } from '../services/postgres_store.js';

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_MIGRATIONS_DIR = path.resolve(__dirname, '../../../supabase/migrations');

/**
 * Load key=value pairs from .env into process.env without overwriting existing env vars.
 */
export function loadDotEnvIfPresent(envPaths) {
  for (const envPath of envPaths) {
    if (!fs.existsSync(envPath)) continue;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

/**
 * Splits a SQL migration into sequential query batches when PostgreSQL requires
 * an enum ALTER TYPE ... ADD VALUE transaction to commit before subsequent usage.
 */
export function splitMigrationSql(sql) {
  if (!sql.includes('ADD VALUE')) {
    return [sql];
  }
  const marker = '-- 2. Create account_status enum idempotently';
  const markerIdx = sql.indexOf(marker);
  if (markerIdx > 0) {
    return [sql.slice(0, markerIdx).trim(), sql.slice(markerIdx).trim()].filter(Boolean);
  }
  return [sql];
}

/**
 * Runs all .sql migration files in sorted chronological order.
 */
export async function runMigrations({
  connectionString = process.env.DATABASE_URL || '',
  migrationsDir = DEFAULT_MIGRATIONS_DIR,
  pool: providedPool = null,
  fromPrefix = '',
  logger = console
} = {}) {
  if (!providedPool && !PostgresStoreAdapter.isRealConnectionString(connectionString)) {
    throw new Error(
      'Valid DATABASE_URL is required (e.g. $env:DATABASE_URL="postgresql://postgres.<ref>:<password>@...supabase.com:5432/postgres").'
    );
  }

  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations directory not found: ${migrationsDir}`);
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter(f => f.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b))
    .filter(f => !fromPrefix || f >= fromPrefix);

  if (files.length === 0) {
    throw new Error(`No .sql migration files found in ${migrationsDir}`);
  }

  const isLocal = connectionString.includes('localhost') || connectionString.includes('127.0.0.1');
  const pool =
    providedPool ||
    new Pool({
      connectionString,
      ssl: isLocal ? false : { rejectUnauthorized: false }
    });

  const applied = [];
  try {
    for (const file of files) {
      const fullPath = path.join(migrationsDir, file);
      const sql = fs.readFileSync(fullPath, 'utf8');
      const chunks = splitMigrationSql(sql);

      for (let i = 0; i < chunks.length; i++) {
        try {
          await pool.query(chunks[i]);
        } catch (err) {
          throw new Error(`Migration failed in ${file} (batch ${i + 1}/${chunks.length}): ${err.message}`);
        }
      }
      applied.push(file);
      logger.log(`[MIGRATE] [OK] ${file}`);
    }
    return { appliedCount: applied.length, files: applied };
  } finally {
    if (!providedPool) {
      await pool.end();
    }
  }
}

async function main() {
  loadDotEnvIfPresent([
    path.resolve(process.cwd(), '.env'),
    path.resolve(__dirname, '../../.env'),
    path.resolve(__dirname, '../../../.env')
  ]);

  const fromIdx = process.argv.indexOf('--from');
  const fromPrefix = fromIdx !== -1 ? process.argv[fromIdx + 1] || '' : '';

  try {
    const result = await runMigrations({ fromPrefix });
    console.log(`[MIGRATE] Completed ${result.appliedCount} SQL migration(s) successfully.`);
  } catch (err) {
    console.error(`[MIGRATE] ERROR: ${err.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main();
}
