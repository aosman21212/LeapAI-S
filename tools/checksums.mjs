// Refreshes SHA256SUMS.txt. Run it last, after editing or building.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const list = 'SHA256SUMS.txt';
// The list itself decides which files belong to the package. Add a new file as "0  path".
const paths = readFileSync(list, 'utf8')
  .split(/\r?\n/)
  .filter(Boolean)
  .map((line) => line.replace(/^\S+\s+\*?/, ''));
const lines = paths.map((path) => createHash('sha256').update(readFileSync(path)).digest('hex') + '  ' + path);
writeFileSync(list, lines.join('\n') + '\n');
console.log('Updated ' + lines.length + ' checksums.');
