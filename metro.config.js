const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

const existingBlockList = config.resolver.blockList || [];
const additionalBlockList = [
  /\.local\/.*/,
  // yarn/npm cache dirs don't need to be watched — excluding them prevents
  // ENOSPC (inotify file-watcher limit) from crashing Metro on this host.
  /\.cache\/.*/,
  // Browser/device tool state is transient and is not application source.
  // Chromium deletes blob_storage directories while Metro is walking them.
  /\.config\/.*/,
  /node_modules\/.cache\/.*/,
];

config.resolver.blockList = Array.isArray(existingBlockList)
  ? [...existingBlockList, ...additionalBlockList]
  : additionalBlockList;

// Browser tests: playwright.config.ts sets PULFORS_E2E for its own server.
// Developer web: scripts/build-dev-web.mjs sets PULFORS_DEV_WEB for its own build.
// The swap happens here so that the app itself contains no way around Premium.
const overrides =
  process.env.PULFORS_E2E === "1" ? path.join(__dirname, "e2e", "app-overrides")
  : process.env.PULFORS_DEV_WEB === "1" ? path.join(__dirname, "dev-web")
  : null;
if (overrides) {
  const real = path.join(__dirname, "lib", "premium-entitlement.ts");
  config.resolver.resolveRequest = (context, moduleName, platform) => {
    const resolved = context.resolveRequest(context, moduleName, platform);
    return resolved.filePath === real && !context.originModulePath.startsWith(overrides + path.sep)
      ? { ...resolved, filePath: path.join(overrides, "premium-entitlement.ts") }
      : resolved;
  };
}

module.exports = config;
