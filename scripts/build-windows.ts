#!/usr/bin/env bun
// Builds the Windows desktop binary. Requires LLVM for llvm-ar. On Linux and macOS, cargo-xwin
// also uses clang-cl and lld-link with the MSVC CRT and Windows SDK it fetches.
// Extra arguments pass through to Cargo, e.g. `bun run build:windows --release`.
import { $ } from 'bun';
import { join, resolve } from 'node:path';

import { prepareMapLibre } from './prepare-maplibre';

const target = 'x86_64-pc-windows-msvc';

const targetDir = resolve(process.env.CARGO_TARGET_DIR ?? 'target');

const args = process.argv.slice(2);

await $`rustup target add ${target}`.quiet();

const crossCompile = process.platform !== 'win32';

if (crossCompile) {
  const xwin = await $`cargo xwin --version`.nothrow().quiet();

  if (xwin.exitCode !== 0) {
    console.error(
      'cargo-xwin is missing: run `cargo install --locked cargo-xwin` (needs clang and lld).',
    );
    process.exit(1);
  }
}

const env = {
  ...process.env,
  MAPLIBRE_NATIVE_FFI_LOCAL_BUILD:
    process.env.MAPLIBRE_NATIVE_FFI_LOCAL_BUILD ?? (await prepareMapLibre(targetDir)),
};

const build = crossCompile ? ['xwin', 'build'] : ['build'];

await $`cargo ${build} -p better-matrix-desktop --locked --target ${target} ${args}`.env(env);

const profile = args.includes('--release') ? 'release' : 'debug';

console.log(`\nWindows binary: ${join(targetDir, target, profile, 'better-matrix.exe')}`);
