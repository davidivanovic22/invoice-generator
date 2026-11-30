'use strict';

const fs = require('node:fs');
const path = require('node:path');

function checkRequiredFiles(files) {
  for (const file of files) {
    try {
      // fs.F_OK is deprecated on Node 24; the constants API works on Node 22+.
      fs.accessSync(file, fs.constants.F_OK);
    } catch {
      console.error('Could not find a required file.');
      console.error(`  Name: ${path.basename(file)}`);
      console.error(`  Searched in: ${path.dirname(file)}`);
      return false;
    }
  }
  return true;
}

function configureWebpack(config) {
  for (const rule of config.module.rules) {
    if (rule.loader && /[\\/]source-map-loader[\\/]/.test(rule.loader)) {
      const originalFilter = rule.options?.filterSourceMappingUrl;
      rule.options = {
        ...rule.options,
        filterSourceMappingUrl(url, resourcePath) {
          // docx-preview 0.4.1 ships maps pointing at absent src/*.ts files.
          // Remove only those broken map references; retain app/other maps.
          if (/[\\/]node_modules[\\/]docx-preview[\\/]dist[\\/]/.test(resourcePath)) {
            return false;
          }
          return originalFilter ? originalFilter(url, resourcePath) : true;
        },
      };
    }
  }
  return config;
}

function configureDevServer(config) {
  const before = config.onBeforeSetupMiddleware;
  delete config.onBeforeSetupMiddleware;
  delete config.onAfterSetupMiddleware;
  config.setupMiddlewares = (middlewares, devServer) => {
    // Preserve CRA's error overlay and optional src/setupProxy.js before the
    // default middleware. Redirects and the no-op SW still run after defaults.
    if (before) before(devServer);
    const paths = require('react-scripts/config/paths');
    middlewares.push(
      {
        name: 'cra-public-url-redirect',
        middleware: require('react-dev-utils/redirectServedPathMiddleware')(paths.publicUrlOrPath),
      },
      {
        name: 'cra-noop-service-worker',
        middleware: require('react-dev-utils/noopServiceWorkerMiddleware')(paths.publicUrlOrPath),
      },
    );
    return middlewares;
  };
  return config;
}

function replaceExport(moduleName, transform) {
  const resolved = require.resolve(moduleName);
  const original = require(resolved);
  require.cache[resolved].exports = transform(original);
}

function install(command) {
  replaceExport('react-dev-utils/checkRequiredFiles', () => checkRequiredFiles);
  replaceExport('react-scripts/config/webpack.config', original =>
    (...args) => configureWebpack(original(...args)));
  if (command === 'start') {
    replaceExport('react-scripts/config/webpackDevServer.config', original =>
      (...args) => configureDevServer(original(...args)));
  }
}

module.exports = { checkRequiredFiles, configureWebpack, configureDevServer, install };
