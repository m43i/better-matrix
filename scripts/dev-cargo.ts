#!/usr/bin/env bun
// Share library compiles across local worktrees. Cargo still owns each worktree's target/.
import { homedir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);

const env = process.env;

const cacheDir =
  env.CARGO_REAPI_CACHE_DIR ||
  join(env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'better-matrix', 'cargo-reapi');

const cache =
  !env.CI &&
  !env.GITHUB_ACTIONS &&
  (process.platform === 'linux' || process.platform === 'darwin') &&
  (!env.CARGO_REAPI_BACKEND || env.CARGO_REAPI_BACKEND === 'cache') &&
  !args.some((arg) => arg === '--release' || arg === '-r' || arg.startsWith('--profile')) &&
  Bun.which('cargo-reapi');

const command = cache
  ? ['cargo', 'reapi', '--backend', 'cache', '--cache-dir', cacheDir, '--']
  : ['cargo'];

const child = Bun.spawn([...command, ...args], {
  stdin: 'inherit',
  stdout: 'inherit',
  stderr: 'inherit',
});

process.exit(await child.exited);
