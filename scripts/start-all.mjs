#!/usr/bin/env node
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(here, '..');
const nestCliPath = join(backendRoot, 'nest-cli.json');
const envPath = join(backendRoot, '.env');
const tsNodeBin = join(backendRoot, 'node_modules', 'ts-node', 'dist', 'bin.js');
const pidsDir = join(backendRoot, 'pids');
const logsDir = join(backendRoot, 'logs');

const serviceFilter = process.argv
  .slice(2)
  .flatMap((arg) => arg.split(','))
  .map((s) => s.trim())
  .filter(Boolean);

if (!existsSync(nestCliPath)) {
  console.error(`nest-cli.json not found at ${nestCliPath}`);
  process.exit(1);
}
if (!existsSync(envPath)) {
  console.error(
    `.env not found at ${envPath}. Create it first (copy .env.example or run "npm run setup:env").`,
  );
  process.exit(1);
}
if (!existsSync(tsNodeBin)) {
  console.error(`ts-node not found at ${tsNodeBin}. Run "npm install" first.`);
  process.exit(1);
}

mkdirSync(pidsDir, { recursive: true });
mkdirSync(logsDir, { recursive: true });

const nestCli = JSON.parse(readFileSync(nestCliPath, 'utf8'));
const discovered = [];

for (const [name, proj] of Object.entries(nestCli.projects ?? {})) {
  if (proj?.type !== 'application') continue;
  if (serviceFilter.length > 0 && !serviceFilter.includes(name)) continue;

  const sourceRoot = String(proj.sourceRoot ?? `apps/${name}/src`);
  const entryName = String(proj.entryFile ?? 'main');
  const entryRel = join(sourceRoot, `${entryName}.ts`);
  const entryAbs = join(backendRoot, entryRel);

  if (!existsSync(entryAbs)) {
    console.warn(`Skipping "${name}": entry file not found at ${entryAbs}`);
    continue;
  }

  let port = null;
  const content = readFileSync(entryAbs, 'utf8');
  const match = content.match(/defaultPort\s*:\s*(\d+)/);
  if (match) port = Number(match[1]);

  discovered.push({ name, entryRel, port });
}

if (serviceFilter.length > 0) {
  const known = new Set(discovered.map((s) => s.name));
  for (const requested of serviceFilter) {
    if (!known.has(requested)) {
      console.error(`Unknown application service "${requested}" in nest-cli.json.`);
      process.exit(1);
    }
  }
}

if (discovered.length === 0) {
  console.error('No application microservices found to start.');
  process.exit(1);
}

function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function checkHealth(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/health`, {
      signal: AbortSignal.timeout(1500),
    });
    return res.status === 200;
  } catch {
    return false;
  }
}

const childEnv = { ...process.env };
delete childEnv.PORT;

console.log(`Starting ${discovered.length} backend microservices from ${backendRoot}...`);

const launched = [];

for (const svc of discovered) {
  const pidFile = join(pidsDir, `${svc.name}.pid`);
  const outLog = join(logsDir, `${svc.name}.out.log`);
  const errLog = join(logsDir, `${svc.name}.err.log`);

  if (existsSync(pidFile)) {
    const existingPid = Number(readFileSync(pidFile, 'utf8').trim());
    if (Number.isInteger(existingPid) && existingPid > 0 && isPidAlive(existingPid)) {
      console.log(`  [${svc.name}] already running (PID ${existingPid}, port ${svc.port ?? 'n/a'}).`);
      launched.push({ ...svc, pid: existingPid, pidFile, outLog, errLog, reused: true });
      continue;
    }
    try {
      unlinkSync(pidFile);
    } catch {
      // ignore
    }
  }

  if (svc.port && (await checkHealth(svc.port))) {
    console.warn(`  [${svc.name}] port ${svc.port} is already responding on /health; skipping launch.`);
    continue;
  }

  const outFd = openSync(outLog, 'w');
  const errFd = openSync(errLog, 'w');

  const child = spawn(
    process.execPath,
    [tsNodeBin, '-T', '-r', 'tsconfig-paths/register', svc.entryRel],
    {
      cwd: backendRoot,
      env: childEnv,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', outFd, errFd],
    },
  );
  child.unref();

  writeFileSync(pidFile, String(child.pid), 'ascii');
  launched.push({ ...svc, pid: child.pid, pidFile, outLog, errLog, reused: false });
}

if (launched.length === 0) {
  console.log('No microservices were started.');
  process.exit(0);
}

const deadline = Date.now() + 15000;
const statusMap = new Map();

while (Date.now() < deadline) {
  let allSettled = true;
  for (const item of launched) {
    if (statusMap.has(item.name)) continue;
    if (!isPidAlive(item.pid)) {
      statusMap.set(item.name, 'FAILED');
      continue;
    }
    if (item.port) {
      if (await checkHealth(item.port)) {
        statusMap.set(item.name, 'RUNNING');
      } else {
        allSettled = false;
      }
    } else {
      statusMap.set(item.name, 'RUNNING');
    }
  }
  if (allSettled) break;
  await new Promise((r) => setTimeout(r, 400));
}

console.log('\nService Status Summary:');
let hasFailure = false;

for (const item of launched) {
  const status =
    statusMap.get(item.name) ?? (isPidAlive(item.pid) ? 'STARTING' : 'FAILED');
  const portLabel = item.port ? `:${item.port}` : 'n/a';

  if (status === 'RUNNING' || status === 'STARTING') {
    console.log(
      `  [${status.padEnd(8)}] ${item.name.padEnd(18)} PID=${String(item.pid).padEnd(7)} Port=${portLabel.padEnd(6)} Log=logs/${item.name}.out.log`,
    );
  } else {
    hasFailure = true;
    if (!item.reused) {
      try {
        unlinkSync(item.pidFile);
      } catch {
        // ignore
      }
    }
    console.log(
      `  [FAILED  ] ${item.name.padEnd(18)} PID=${String(item.pid).padEnd(7)} Port=${portLabel.padEnd(6)} ErrLog=logs/${item.name}.err.log`,
    );
    const errText = existsSync(item.errLog)
      ? readFileSync(item.errLog, 'utf8')
      : '';
    const lines = errText
      .replace(/\x1b\[[0-9;]*m/g, '')
      .split(/\r?\n/)
      .map((l) => l.trimEnd())
      .filter((l) => l.trim() !== '')
      .slice(0, 3);
    for (const line of lines) {
      console.log(`             ${line}`);
    }
  }
}

console.log('\nTo stop all running services: .\\scripts\\stop-all.cmd');
if (hasFailure) process.exit(1);
