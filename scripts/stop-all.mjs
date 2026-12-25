#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(here, '..');
const pidsDir = join(backendRoot, 'pids');

const serviceFilter = process.argv
  .slice(2)
  .flatMap((arg) => arg.split(','))
  .map((s) => s.trim())
  .filter(Boolean);

if (!existsSync(pidsDir)) {
  console.log('No tracked backend microservice processes found.');
  process.exit(0);
}

let files = readdirSync(pidsDir).filter((f) => f.endsWith('.pid'));
if (serviceFilter.length > 0) {
  files = files.filter((f) => serviceFilter.includes(f.replace(/\.pid$/, '')));
}

if (files.length === 0) {
  console.log('No tracked backend microservice processes found.');
  process.exit(0);
}

function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

console.log(`Stopping ${files.length} tracked backend microservice(s)...`);

const active = [];

for (const file of files) {
  const name = file.replace(/\.pid$/, '');
  const fullPath = join(pidsDir, file);
  const raw = readFileSync(fullPath, 'utf8').trim();
  const pid = Number(raw);

  if (!Number.isInteger(pid) || pid <= 0) {
    unlinkSync(fullPath);
    console.log(`  [${name}] removed invalid PID file.`);
    continue;
  }

  if (!isPidAlive(pid)) {
    unlinkSync(fullPath);
    console.log(`  [${name}] already stopped (PID ${pid}).`);
    continue;
  }

  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill.exe', ['/PID', String(pid), '/T'], {
        stdio: 'ignore',
      });
    } else {
      process.kill(pid, 'SIGTERM');
    }
  } catch {
    // Wait loop below handles fallback if still alive.
  }

  active.push({ name, pid, fullPath, stopped: false });
}

if (active.length > 0) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    let pending = false;
    for (const item of active) {
      if (item.stopped) continue;
      if (!isPidAlive(item.pid)) {
        item.stopped = true;
        try {
          unlinkSync(item.fullPath);
        } catch {
          // ignore
        }
        console.log(`  [${item.name}] stopped gracefully (PID ${item.pid}).`);
      } else {
        pending = true;
      }
    }
    if (!pending) break;
    await new Promise((r) => setTimeout(r, 200));
  }

  for (const item of active) {
    if (item.stopped) continue;
    if (!isPidAlive(item.pid)) {
      try {
        unlinkSync(item.fullPath);
      } catch {
        // ignore
      }
      console.log(`  [${item.name}] stopped gracefully (PID ${item.pid}).`);
      continue;
    }

    try {
      if (process.platform === 'win32') {
        execFileSync('taskkill.exe', ['/PID', String(item.pid), '/T', '/F'], {
          stdio: 'ignore',
        });
      } else {
        process.kill(item.pid, 'SIGKILL');
      }
    } catch {
      // ignore
    }

    if (!isPidAlive(item.pid)) {
      try {
        unlinkSync(item.fullPath);
      } catch {
        // ignore
      }
      console.log(`  [${item.name}] stopped (forced after timeout, PID ${item.pid}).`);
    } else {
      console.warn(`  [${item.name}] failed to stop PID ${item.pid}.`);
    }
  }
}
