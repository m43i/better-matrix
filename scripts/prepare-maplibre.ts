// Prepare the Windows MapLibre library for the desktop build.
import { $ } from 'bun';
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';

const maplibre = {
  tag: 'v0.202610.3',
  archive: 'maplibre-native-c-windows-x64-vulkan',
  sha256: 'e54bf82ea7be381ba08abd3e0e21a5c9d8949d398603941a37b67e33cc9fd459',
};

const archivePath = join('lib', 'maplibre-native-c-static.lib');

async function unpackMapLibre(staging: string) {
  const fileName = `${maplibre.archive}.tar.gz`;
  const url = `https://github.com/maplibre/maplibre-native-ffi/releases/download/${maplibre.tag}/${fileName}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(300_000) });

  if (!response.ok)
    throw new Error(`MapLibre archive download failed with HTTP ${response.status}`);

  const bytes = await response.arrayBuffer();
  const sha256 = new Bun.CryptoHasher('sha256').update(bytes).digest('hex');

  if (sha256 !== maplibre.sha256) throw new Error(`Checksum mismatch for ${fileName}`);

  const tarball = join(staging, fileName);
  await Bun.write(tarball, bytes);
  await $`tar -xzf ${tarball} -C ${staging}`;

  // Link MapLibre against the same bundled SQLite that matrix-rust-sdk uses.
  const unpacked = join(staging, maplibre.archive);
  const archive = join(unpacked, archivePath);
  const isSqlite = (member: string) => /[/\\]sqlite3\.c\.obj$/.test(member);
  const members = (await $`llvm-ar t ${archive}`.text()).split(/\r?\n/);
  const sqlite = members.find(isSqlite);

  if (!sqlite) throw new Error('MapLibre archive lacks its SQLite object');
  await $`llvm-ar d ${archive} ${sqlite}`;

  if ((await $`llvm-ar t ${archive}`.text()).split(/\r?\n/).some(isSqlite)) {
    throw new Error('MapLibre archive still contains a SQLite object');
  }

  return unpacked;
}

export async function prepareMapLibre(targetDir: string) {
  // Windows can deny renaming the whole directory while a tool still holds a file.
  // Actions owns this job's temporary directory and cleans it up after Cargo finishes.
  if (process.env.GITHUB_ACTIONS && process.env.RUNNER_TEMP) {
    return unpackMapLibre(await mkdtemp(join(process.env.RUNNER_TEMP, 'maplibre-')));
  }

  // Local builds share a cache. Publish only a fully prepared library.
  const prefix = join(targetDir, `maplibre-${maplibre.sha256}`);

  if (await Bun.file(join(prefix, archivePath)).exists()) return prefix;

  await mkdir(targetDir, { recursive: true });
  const staging = await mkdtemp(join(targetDir, 'maplibre-'));

  try {
    const unpacked = await unpackMapLibre(staging);

    try {
      await rename(unpacked, prefix);
    } catch (error) {
      if (!(await Bun.file(join(prefix, archivePath)).exists())) throw error;
    }

    return prefix;
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
