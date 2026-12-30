import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
await build({
  entryPoints: ['src/entry.tsx'],
  bundle: true,
  minify: true,
  jsx: 'automatic',
  target: 'es2020',
  outfile: 'public/app.js',
});
await build({
  entryPoints: ['src/api/core.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: 'api.mjs',
});
await build({
  stdin: {
    contents: "const { Anthropic } = require('@anthropic-ai/sdk'); module.exports = { Anthropic };",
    resolveDir: process.cwd(),
  },
  bundle: true,
  minify: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: 'claude-driver.cjs',
});
// Keep the database driver on the server. The distributed ZIP runs without npm.
await build({
  stdin: {
    contents: "const { MongoClient, Binary } = require('mongodb'); module.exports = { MongoClient, Binary };",
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: 'mongo-driver.cjs',
});
await build({
  stdin: {
    contents: "const { createClient } = require('@redis/client'); module.exports = { createClient };",
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  // Optional tracing that the app does not use.
  external: ['@opentelemetry/api'],
  outfile: 'redis-driver.cjs',
});
await build({
  stdin: { contents: "module.exports = require('nodemailer');", resolveDir: process.cwd() },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: 'mail-driver.cjs',
});
