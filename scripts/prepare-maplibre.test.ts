import { expect, test } from 'bun:test';
import { dirname, join, resolve } from 'node:path';

import { prepareMapLibre } from './prepare-maplibre';

// Exercise the real pinned download, checksum and SQLite removal on the release runner image.
test.skipIf(!process.env.GITHUB_ACTIONS)(
  'the Windows build should use the verified MapLibre files in the job temporary directory',
  async () => {
    const prefix = await prepareMapLibre(resolve('target'));

    expect(dirname(dirname(prefix))).toBe(process.env.RUNNER_TEMP);
    expect(await Bun.file(join(prefix, 'lib', 'maplibre-native-c-static.lib')).exists()).toBe(true);
    expect(
      await Bun.file(join(prefix, 'share', 'maplibre-native-c', 'artifact.json')).exists(),
    ).toBe(true);
  },
  360_000,
);
