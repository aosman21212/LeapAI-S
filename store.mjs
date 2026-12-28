import { createHash, randomUUID } from 'node:crypto';
import {
  openSync,
  closeSync,
  fstatSync,
  readSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

// Never interpolate identifiers or uploaded filenames into filesystem paths.
function key(id) {
  if (typeof id !== 'string' || !id) throw Error('Missing id');
  return createHash('sha256').update(id).digest('hex');
}

function read(path) {
  try {
    return readFileSync(path);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function write(path, bytes) {
  // Keep the last complete copy if a write is interrupted or the disk fills up.
  const tmp = path + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(tmp, bytes, { mode: 0o600, flag: 'wx', flush: true });
    renameSync(tmp, path);
  } finally {
    rmSync(tmp, { force: true });
  }
}

export function createStore(directory) {
  const projects = join(directory, 'projects');
  const files = join(directory, 'evidence');
  for (const dir of [directory, projects, files]) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const projectPath = (id) => join(projects, key(id) + '.json');
  const filePath = (id) => join(files, key(id) + '.bin');
  return {
    async list() {
      return readdirSync(projects)
        .filter((name) => /^[a-f0-9]{64}\.json$/.test(name))
        .map((name) => join(projects, name))
        .map((path) => ({ path, time: statSync(path, { bigint: true }).mtimeNs }))
        .sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0))
        .map(({ path }) => readFileSync(path, 'utf8'));
    },
    async get(id) {
      return read(projectPath(id))?.toString('utf8') ?? null;
    },
    async save(id, previousRevision, json) {
      // No awaits between reading and replacing. One process serves the entire team.
      const path = projectPath(id);
      const current = read(path);
      if (
        previousRevision === 0
          ? current !== null
          : current === null ||
            JSON.parse(current.toString('utf8')).revision !== previousRevision ||
            JSON.parse(current.toString('utf8')).archivedAt
      )
        return false;
      const next = JSON.parse(json);
      if (next.id !== id || next.revision !== previousRevision + 1) throw Error('Invalid revision');
      write(path, json);
      return true;
    },
    async archive(id, at) {
      const current = read(projectPath(id));
      if (!current) return false;
      const { archivedAt, ...project } = JSON.parse(current.toString('utf8'));
      write(projectPath(id), JSON.stringify(at ? { ...project, archivedAt: at } : project));
      return true;
    },
    async remove(id, revision) {
      const current = read(projectPath(id));
      if (!current || JSON.parse(current.toString('utf8')).revision !== revision) return false;
      rmSync(projectPath(id));
      return true;
    },
    async removeFile(id) {
      rmSync(filePath(id), { force: true });
    },
    async putFile(id, bytes, mime) {
      const type = /^[a-z\d.+_-]+\/[a-z\d.+_-]+$/i.test(mime) ? mime : 'application/octet-stream';
      write(filePath(id), Buffer.concat([Buffer.from(type + '\n'), Buffer.from(bytes)]));
    },
    async checkFile(id, size, mime) {
      let fd;
      try {
        fd = openSync(filePath(id), 'r');
        const header = Buffer.from(mime + '\n');
        if (fstatSync(fd).size !== size + header.length) return false;
        const stored = Buffer.alloc(header.length);
        return readSync(fd, stored, 0, stored.length, 0) === stored.length && stored.equals(header);
      } catch (error) {
        if (error.code === 'ENOENT') return false;
        throw error;
      } finally {
        if (fd !== undefined) closeSync(fd);
      }
    },
    async getFile(id) {
      const stored = read(filePath(id));
      if (!stored) return null;
      const divider = stored.indexOf(10);
      if (divider < 0) throw Error('Invalid evidence record');
      const body = stored.subarray(divider + 1);
      return new Response(body, {
        headers: {
          'content-type': stored.toString('ascii', 0, divider),
          'content-length': String(body.length),
          'content-security-policy': "default-src 'none'; sandbox",
          'x-content-type-options': 'nosniff',
        },
      });
    },
  };
}
