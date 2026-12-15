#!/usr/bin/env node
/* global process, console, setTimeout, clearTimeout */
// Starts the app electron-builder just packaged and checks what no other test sees: the e2e and
// perf suites run the bundle with the development Electron, never the packaged binary.
//   1. the security fuses are the ones electron-builder.yml asks for;
//   2. the app opens its window (a wrong asar integrity hash kills it at startup);
//   3. it cannot be turned into a plain Node or given a debugger from the outside.
import { FuseV1Options, getCurrentFuseWire } from '@electron/fuses';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const release = join(dirname(fileURLToPath(import.meta.url)), '../apps/desktop/release');
const ON = 0x31;
const OFF = 0x30;
const EXPECTED = {
  RunAsNode: OFF,
  EnableNodeOptionsEnvironmentVariable: OFF,
  EnableNodeCliInspectArguments: OFF,
  EnableCookieEncryption: ON,
  EnableEmbeddedAsarIntegrityValidation: ON,
  OnlyLoadAppFromAsar: ON,
  GrantFileProtocolExtraPrivileges: OFF,
};

function packagedApp() {
  for (const dir of readdirSync(release)) {
    const mac = join(release, dir, 'Velair.app');
    if (existsSync(mac)) return { fuses: mac, exe: join(mac, 'Contents/MacOS/Velair') };
    const win = join(release, dir, 'Velair.exe');
    if (existsSync(win)) return { fuses: win, exe: win };
  }
  throw new Error(`no packaged app under ${release}`);
}

function fail(message, output) {
  console.error(`smoke: ${message}`);
  if (output) console.error(output);
  process.exitCode = 1;
}

const app = packagedApp();
const wire = await getCurrentFuseWire(app.fuses);
for (const [name, want] of Object.entries(EXPECTED)) {
  const got = wire[FuseV1Options[name]];
  if (got !== want) fail(`fuse ${name} is ${got === ON ? 'on' : got === OFF ? 'off' : got}`);
}
if (process.exitCode) process.exit();
console.info('smoke: fuses ok');

const profile = mkdtempSync(join(tmpdir(), 'velair-smoke-'));
// With the fuses off these two would win: the binary would run as Node, or open an inspector.
const child = spawn(app.exe, ['--inspect=0', '--use-mock-keychain'], {
  env: { ...process.env, VELAIR_USER_DATA: profile, ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '--inspect=0' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let output = '';
const shown = await new Promise((resolve) => {
  const timer = setTimeout(() => resolve(false), 90_000);
  const read = (chunk) => {
    output += chunk;
    if (/Debugger listening/.test(output) || /window shown/.test(output)) {
      clearTimeout(timer);
      // The inspector banner, if any, comes before the window: leave it a moment to show up.
      setTimeout(() => resolve(/window shown/.test(output)), 1500);
    }
  };
  child.stdout.on('data', read);
  child.stderr.on('data', read);
  child.on('exit', (code) => {
    clearTimeout(timer);
    output += `\n[exited with ${code}]`;
    resolve(false);
  });
});

if (process.platform === 'win32') {
  try {
    execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } catch {
    /* already gone */
  }
} else child.kill('SIGKILL');
await new Promise((r) => setTimeout(r, 1000));
rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });

if (/Debugger listening/.test(output)) fail('the packaged app accepted an inspector', output);
else if (!shown) fail('the packaged app did not open its window', output);
else console.info('smoke: window shown, no inspector, not running as Node');
