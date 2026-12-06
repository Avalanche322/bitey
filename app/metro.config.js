// Web only: expo-sqlite runs on WebAssembly and needs cross-origin isolation (SharedArrayBuffer).
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// Open Food Facts rules shared with the server (docs/adr/0012-off-on-the-phone.md).
config.watchFolders = [...(config.watchFolders ?? []), path.resolve(__dirname, '../contracts')];
config.resolver.assetExts.push('wasm');
config.server.enhanceMiddleware = (middleware) => (req, res, next) => {
  res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  return middleware(req, res, next);
};

module.exports = config;
