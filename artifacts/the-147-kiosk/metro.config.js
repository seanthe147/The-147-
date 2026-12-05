const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");

const config = getDefaultConfig(projectRoot);

// On EAS cloud builds Metro needs to watch the workspace root so it can
// traverse pnpm virtual-store symlinks (node_modules/.pnpm/...).
// Locally, watching the workspace root triggers ENOSPC (inotify limit)
// when the main Expo app is also running, so we restrict to the kiosk dir.
config.watchFolders = process.env.EAS_BUILD
  ? [workspaceRoot]
  : [projectRoot];

config.resolver = {
  ...config.resolver,
  nodeModulesPaths: [
    path.resolve(projectRoot, "node_modules"),
    path.resolve(workspaceRoot, "node_modules"),
  ],
  // The customer app uses a different Expo/React version. Peer dependencies in
  // pnpm can otherwise resolve a second React or React Query instance, breaking
  // hooks or separating generated-query hooks from the kiosk's provider.
  resolveRequest(context, moduleName, platform) {
    const singleton = ["react", "react-dom", "react-native", "react-native-web", "@tanstack/react-query"]
      .find(name => moduleName === name || moduleName.startsWith(`${name}/`));
    if (singleton) {
      const root = path.dirname(require.resolve(`${singleton}/package.json`, { paths: [projectRoot] }));
      // Let Metro choose .android/.ios/.web files for native deep imports.
      return context.resolveRequest(context, path.join(root, moduleName.slice(singleton.length)), platform);
    }
    return context.resolveRequest(context, moduleName, platform);
  },
};

module.exports = config;
