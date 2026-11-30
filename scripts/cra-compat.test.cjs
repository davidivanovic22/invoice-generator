'use strict';

process.env.NODE_ENV = 'development';
const assert = require('node:assert/strict');
const test = require('node:test');
const { checkRequiredFiles, configureWebpack, configureDevServer } = require('./cra-compat.cjs');

test('skips the absent DOCX sources on Windows and POSIX, keeping other source maps', () => {
  const rule = { loader: require.resolve('source-map-loader') };
  configureWebpack({ module: { rules: [false, rule] } });
  const filter = rule.options.filterSourceMappingUrl;
  assert.equal(filter('docx-preview.mjs.map', 'C:\\app\\node_modules\\docx-preview\\dist\\docx-preview.mjs'), false);
  assert.equal(filter('docx-preview.mjs.map', '/app/node_modules/docx-preview/dist/docx-preview.mjs'), false);
  assert.equal(filter('main.js.map', '/app/src/main.js'), true);
  assert.equal(filter('other.js.map', '/app/node_modules/other/dist/other.js'), true);
});

test('preserves an existing source map filter and supports disabled source maps', () => {
  const rule = {
    loader: require.resolve('source-map-loader'),
    options: { filterSourceMappingUrl: () => 'skip' },
  };
  configureWebpack({ module: { rules: [rule] } });
  assert.equal(rule.options.filterSourceMappingUrl('other.map', '/app/src/main.js'), 'skip');
  assert.doesNotThrow(() => configureWebpack({ module: { rules: [false, {}] } }));
});

test('modern middleware preserves proxy/overlay ordering and serves the no-op service worker', () => {
  const appMiddleware = [];
  const server = { app: { use: middleware => appMiddleware.push(middleware) } };
  const original = require('react-scripts/config/webpackDevServer.config')(undefined, 'localhost');
  const config = configureDevServer(original);
  assert.equal('onBeforeSetupMiddleware' in config, false);
  assert.equal('onAfterSetupMiddleware' in config, false);
  const defaults = { name: 'defaults', middleware: () => {} };
  const middleware = config.setupMiddlewares([defaults], server);
  assert.equal(appMiddleware.length, 1); // CRA's error overlay source handler
  assert.equal(middleware[0], defaults);
  assert.equal(middleware[1].name, 'cra-public-url-redirect');
  const res = { setHeader() {}, send(body) { this.body = body; } };
  middleware[2].middleware({ url: '/service-worker.js' }, res, () => assert.fail('SW fell through'));
  assert.match(res.body, /self\.skipWaiting/);
});

test('required file validation reports missing files and accepts existing files', () => {
  assert.equal(checkRequiredFiles([__filename]), true);
  const originalError = console.error;
  const messages = [];
  console.error = message => messages.push(message);
  try {
    assert.equal(checkRequiredFiles([__filename, `${__filename}.missing`]), false);
    assert.match(messages.join('\n'), /Could not find a required file/);
    assert.match(messages.join('\n'), /cra-compat\.test\.cjs\.missing/);
  } finally {
    console.error = originalError;
  }
});
