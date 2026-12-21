// Jest has no native half for Worklets, nor for what Reanimated sets up in its own when it loads:
// there they take the files they ship for where there is none, as Worklets' own resolver does.

const worklets = require('react-native-worklets/jest/resolver');

/** @type {import('jest-resolve').SyncResolver} */
module.exports = (request, options) => {
  const setup = request === './initializers' && options.basedir.includes('react-native-reanimated');

  return worklets(request, {
    ...options,
    extensions: setup
      ? options.extensions?.filter((extension) => !extension.includes('native'))
      : options.extensions,
  });
};
