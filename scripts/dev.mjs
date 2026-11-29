import { existsSync, readdirSync, readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const pgDataDir = path.join(rootDir, '.pgdata');
const serverEnvPath = path.join(rootDir, 'server', '.env');

function resolveDbTarget() {
  let dbUrl = process.env.DATABASE_URL || '';
  if (!dbUrl && existsSync(serverEnvPath)) {
    const envContent = readFileSync(serverEnvPath, 'utf8');
    const match = envContent.match(/^DATABASE_URL\s*=\s*["']?([^"'\r\n]+)["']?/m);
    if (match) dbUrl = match[1];
  }
  try {
    if (dbUrl) {
      const parsed = new URL(dbUrl);
      return {
        host: parsed.hostname || '127.0.0.1',
        port: Number(parsed.port || 5432),
      };
    }
  } catch {
    // Fall back to local default port if DATABASE_URL cannot be parsed
  }
  return { host: '127.0.0.1', port: 5432 };
}

function isPortOpen(host, port) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(1000);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => {
      socket.destroy();
      resolve(false);
    });
    socket.connect(port, host === 'localhost' ? '127.0.0.1' : host);
  });
}

function findPgCtl() {
  if (process.env.PG_BIN) {
    const candidate = path.join(process.env.PG_BIN, process.platform === 'win32' ? 'pg_ctl.exe' : 'pg_ctl');
    if (existsSync(candidate)) return candidate;
  }
  const onPath = spawnSync(process.platform === 'win32' ? 'where.exe' : 'which', ['pg_ctl'], { encoding: 'utf8' });
  if (onPath.status === 0 && onPath.stdout) {
    const first = onPath.stdout.split(/\r?\n/).find(Boolean);
    if (first && existsSync(first.trim())) return first.trim();
  }
  if (process.platform === 'win32') {
    const pgRoot = 'C:\\Program Files\\PostgreSQL';
    if (existsSync(pgRoot)) {
      const versions = readdirSync(pgRoot).sort((a, b) => Number(b) - Number(a));
      for (const ver of versions) {
        const candidate = path.join(pgRoot, ver, 'bin', 'pg_ctl.exe');
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

async function ensureLocalPostgres() {
  const { host, port } = resolveDbTarget();
  const alreadyOpen = await isPortOpen(host, port);
  if (alreadyOpen) {
    return { startedHere: false, pgCtl: null };
  }

  const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (!isLocalHost || !existsSync(pgDataDir)) {
    return { startedHere: false, pgCtl: null };
  }

  const pgCtl = findPgCtl();
  if (!pgCtl) {
    console.warn('[DB] PostgreSQL is not running and pg_ctl was not found.');
    return { startedHere: false, pgCtl: null };
  }

  console.log(`[DB] Starting local PostgreSQL cluster in ${pgDataDir} on port ${port}...`);
  const logPath = path.join(pgDataDir, 'postgres.log');
  const res = spawnSync(pgCtl, ['-D', pgDataDir, '-l', logPath, 'start'], {
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    console.error('[DB] Failed to start local PostgreSQL cluster.');
    process.exit(res.status ?? 1);
  }
  return { startedHere: true, pgCtl };
}

async function main() {
  const { startedHere, pgCtl } = await ensureLocalPostgres();

  const concurrentlyBin = path.join(rootDir, 'node_modules', 'concurrently', 'dist', 'bin', 'concurrently.js');

  const child = spawn(
    process.execPath,
    [concurrentlyBin, '-n', 'SERVER,CLIENT', '-c', 'cyan,magenta', 'npm run dev:server', 'node scripts/start-client.mjs'],
    {
      cwd: rootDir,
      stdio: 'inherit',
    }
  );

  let cleanedUp = false;
  const cleanup = (signal) => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (child && !child.killed) {
      child.kill(signal || 'SIGINT');
    }
    if (startedHere && pgCtl) {
      console.log('\n[DB] Stopping local PostgreSQL cluster...');
      spawnSync(pgCtl, ['-D', pgDataDir, 'stop', '-m', 'fast'], { stdio: 'inherit' });
    }
  };

  process.on('SIGINT', () => cleanup('SIGINT'));
  process.on('SIGTERM', () => cleanup('SIGTERM'));

  child.on('exit', (code) => {
    if (!cleanedUp && startedHere && pgCtl) {
      cleanedUp = true;
      console.log('\n[DB] Stopping local PostgreSQL cluster...');
      spawnSync(pgCtl, ['-D', pgDataDir, 'stop', '-m', 'fast'], { stdio: 'inherit' });
    }
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
