'use strict';

// Keep CRA's startup/build behavior, with compatibility fixes for its pinned
// toolchain. Nothing in node_modules is modified, so npm ci keeps these fixes.
const command = process.argv[2];
if (!['start', 'build'].includes(command)) {
  console.error('Usage: node scripts/react-scripts.cjs <start|build>');
  process.exit(1);
}

process.env.NODE_ENV = command === 'start' ? 'development' : 'production';
process.env.BABEL_ENV = process.env.NODE_ENV;
require('react-scripts/config/env');
require('./cra-compat.cjs').install(command);

// CRA expects its arguments after the script name.
process.argv.splice(2, 1);
require(`react-scripts/scripts/${command}`);
