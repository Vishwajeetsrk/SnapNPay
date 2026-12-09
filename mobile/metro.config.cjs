const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

/**
 * Bare React Native Metro configuration (build-time bundler only; release builds embed bundle directly).
 * @type {import('metro-config').MetroConfig}
 */
const config = {
  transformer: {
    getTransformOptions: async () => ({
      transform: {
        experimentalImportSupport: false,
        inlineRequires: true,
      },
    }),
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
