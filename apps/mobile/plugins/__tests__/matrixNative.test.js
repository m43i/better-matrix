const { execFileSync } = require('node:child_process');

const { resolve } = require('node:path');

it('should autolink the Matrix bridge on iOS before the Rust build', () => {
  const config = execFileSync(
    process.execPath,
    [require.resolve('expo/bin/autolinking'), 'react-native-config', '--platform', 'ios', '--json'],
    { cwd: resolve(__dirname, '../..'), encoding: 'utf8' },
  );

  const bridge = JSON.parse(config).dependencies['@better-matrix/matrix-native'];
  expect(bridge?.platforms.ios.podspecPath).toMatch(/MatrixNative\.podspec$/);
});
