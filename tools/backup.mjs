// Offline migration for one LeapAI QA server. Only restore trusted backups.
import { storagePath } from '../storage-path.mjs';
import { createHash } from 'node:crypto';
import {
  closeSync,
  fsyncSync,
  openSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmdirSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const groups = ['projects', 'evidence'];
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const stat = (path) => lstatSync(path, { throwIfNoEntry: false });
function check(ok, message) {
  if (!ok) throw Object.assign(new Error(message), { safe: true });
}
function directory(path) {
  const info = stat(path);
  check(
    info?.isDirectory() && !info.isSymbolicLink(),
    'Expected a real directory. Check the path and stop the server.',
  );
}
function safePath(path) {
  for (let p = path; ; p = dirname(p)) {
    check(!stat(p)?.isSymbolicLink(), 'Use real paths without symbolic links or junctions.');
    if (dirname(p) === p) break;
  }
}
function file(path, limit) {
  const info = stat(path);
  check(
    info?.isFile() && info.nlink === 1 && info.size > 0 && info.size <= limit,
    'Invalid size, missing file or linked file. Check the source.',
  );
  return readFileSync(path);
}
function parse(bytes) {
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    check(false, 'Invalid JSON in a project or manifest.');
  }
}
function nested(parent, child) {
  const rel = relative(parent, child);
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep);
}
function inspect(folder) {
  directory(folder);
  check(
    readdirSync(folder).every((g) => groups.includes(g)),
    'Unexpected data found. Stop the server and inspect the data directory.',
  );
  const files = [],
    refs = [],
    blobs = new Map();
  let projects = 0,
    evidence = 0;
  for (const group of groups) {
    const dir = join(folder, group);
    directory(dir);
    const project = group === 'projects';
    for (const name of readdirSync(dir).sort()) {
      const pattern = project ? /^[a-f0-9]{64}\.json$/ : /^[a-f0-9]{64}\.bin$/;
      check(
        pattern.test(name),
        'Unexpected file. Stop the server and check for temporary or unrelated files.',
      );
      const bytes = file(join(dir, name), project ? 1700000 : 10 * 1024 * 1024 + 100);
      if (project) {
        const p = parse(bytes);
        check(
          typeof p?.id === 'string' &&
            digest(p.id) + '.json' === name &&
            Number.isSafeInteger(p.revision) &&
            p.revision > 0 &&
            p.cases?.length &&
            Array.isArray(p.cases) &&
            p.cases.every((c) => Array.isArray(c?.scenarios) && c.scenarios.length) &&
            p.results &&
            typeof p.results === 'object' &&
            !Array.isArray(p.results),
          'Invalid project record.',
        );
        for (const r of Object.values(p.results)) {
          check(Array.isArray(r?.files) && r.files.length <= 6, 'Invalid attachment list.');
          refs.push(...r.files);
        }
        projects++;
      } else {
        const i = bytes.indexOf(10);
        check(i > 0 && i < 100 && bytes.length > i + 1, 'Invalid evidence record.');
        blobs.set(name, { type: bytes.toString('ascii', 0, i), size: bytes.length - i - 1 });
        evidence++;
      }
      files.push({ path: group + '/' + name, size: bytes.length, sha256: digest(bytes) });
    }
  }
  for (const f of refs) {
    const b = typeof f?.id === 'string' && blobs.get(digest(f.id) + '.bin');
    check(
      b && b.type === f.type && b.size === f.size && f.url === '/api/files?id=' + f.id,
      'A project refers to missing or inconsistent evidence.',
    );
  }
  return { format: 'LeapAI-QA/1', projects, evidence, files };
}
function verify(folder) {
  directory(folder);
  check(
    readdirSync(folder).every((x) => ['manifest.json', 'data'].includes(x)),
    'Unexpected files in the backup.',
  );
  const manifest = parse(file(join(folder, 'manifest.json'), 128 * 1024 * 1024));
  const actual = inspect(join(folder, 'data'));
  // Compare the entire inventory. Never open any paths supplied by a manifest.
  check(isDeepStrictEqual(actual, manifest), 'Backup does not match its inventory. Do not restore it.');
  return actual;
}
function privateFiles() {
  const dirs = [],
    created = [];
  const make = (path) => {
    mkdirSync(path, { mode: 0o700 });
    dirs.push(path);
  };
  const write = (path, buf) => {
    const fd = openSync(path, 'wx', 0o600);
    created.push(path);
    try {
      writeFileSync(fd, buf);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  };
  const rollback = () => {
    // Never recursively delete a target that may have been in use.
    for (const path of created.reverse()) {
      try {
        unlinkSync(path);
      } catch {}
    }
    for (const dir of dirs.reverse()) {
      try {
        rmdirSync(dir);
      } catch {}
    }
  };
  return { make, write, rollback };
}
function transfer(folder, creating) {
  const data = resolve(storagePath());
  safePath(data);
  check(!nested(data, folder) && !nested(folder, data), 'Use a backup path outside the live data directory.');
  check(!nested(join(root, 'public'), data), 'Keep private data outside the public folder.');
  const source = creating ? data : join(folder, 'data');
  const dest = creating ? join(folder, 'data') : data;
  const manifest = creating ? inspect(data) : verify(folder);
  const { make, write, rollback } = privateFiles();
  try {
    if (creating) {
      check(!stat(folder), 'Backup destination already exists. Select a new folder.');
      make(folder);
    }
    if (!creating && !stat(dirname(dest))) mkdirSync(dirname(dest), { recursive: true, mode: 0o700 });
    if (!stat(dest)) make(dest);
    directory(dest);
    check(
      readdirSync(dest).every((k) => groups.includes(k)),
      'Restore requires an empty data directory.',
    );
    for (const group of groups) {
      const path = join(dest, group);
      if (!stat(path)) make(path);
      directory(path);
      check(readdirSync(path).length === 0, 'Restore requires an empty data directory.');
    }
    for (const entry of manifest.files) {
      const src = join(source, entry.path),
        target = join(dest, entry.path);
      const bytes = file(src, entry.size);
      check(digest(bytes) === entry.sha256, 'Source changed. Stop the service and try again.');
      write(target, bytes);
      const time = stat(src).mtime;
      utimesSync(target, time, time);
    }
    check(
      isDeepStrictEqual(inspect(dest), manifest) && isDeepStrictEqual(inspect(source), manifest),
      'Data changed during copying. Stop the service and try again.',
    );
    if (creating) write(join(folder, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    return verify(folder);
  } catch (error) {
    rollback();
    throw error;
  }
}

try {
  const [command, argument, ...extra] = process.argv.slice(2);
  check(
    ['create', 'verify', 'restore'].includes(command) && argument && !extra.length,
    'Usage: node tools/backup.mjs create|verify|restore <backup-folder>\nStop the server before creating or restoring a backup.',
  );
  const folder = resolve(argument);
  safePath(folder);
  check(!nested(join(root, 'public'), folder), 'Keep private data outside the public folder.');
  if (command !== 'verify')
    console.log('Offline operation. Keep the server stopped. Protect all backups as confidential data.');
  let info;
  if (command === 'verify') info = verify(folder);
  else if (process.env.LEAP_QA_STORAGE === 'files' && process.env.MONGODB_URI === undefined) {
    info = transfer(folder, command === 'create');
  } else {
    check([undefined, 'mongodb'].includes(process.env.LEAP_QA_STORAGE), 'Invalid storage configuration.');
    const { mongoTarget } = await import('../mongo-target.mjs');
    const { mongoTransfer } = await import('./mongo-backup.mjs');
    const target = await mongoTarget();
    try {
      info = await mongoTransfer(target.uri, folder, command === 'create', {
        check, digest, file, inspect, privateFiles, stat, verify,
      });
    } finally {
      await target.close();
    }
  }
  console.log('OK (' + command + ') | Projects: ' + info.projects + ' | Evidence files: ' + info.evidence);
} catch (e) {
  console.error(
    e.safe === true
      ? e.message
      : process.env.LEAP_QA_STORAGE !== 'files' && process.argv[2] !== 'verify'
        ? 'Operation failed. Check MongoDB access and backup paths. Inspect the target before retrying.'
        : 'Operation failed. Check directory permissions, available disk space and paths. Use a new destination.',
  );
  process.exitCode = 1;
}
