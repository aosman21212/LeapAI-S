// Offline, portable backups. The API must be stopped during create and restore.
import { randomUUID } from 'node:crypto';
import { utimesSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import driver from '../mongo-driver.cjs';
import { createMongoStore } from '../mongo-store.mjs';

const groups = ['evidence', 'projects'];
const mime = /^[a-z\d.+_-]+\/[a-z\d.+_-]+$/i;

// Keep the original file format, including orphaned evidence whose original ID is unknown.
async function* records(db, { check, digest }) {
  for await (const { _id, project, updatedAt } of db.collection('projects').find()) {
    check(
      typeof _id === 'string' && _id === project?.id && updatedAt instanceof Date,
      'Invalid MongoDB project.',
    );
    yield {
      path: 'projects/' + digest(_id) + '.json',
      bytes: Buffer.from(JSON.stringify(project)),
      time: updatedAt,
    };
  }
  for await (const { _id, type, size, bytes } of db.collection('evidence').find()) {
    check(
      typeof _id === 'string' && /^[a-f0-9]{64}$/.test(_id) && mime.test(type) &&
        bytes instanceof driver.Binary && bytes.value().byteLength === size,
      'Invalid MongoDB evidence.',
    );
    yield {
      path: 'evidence/' + _id + '.bin',
      bytes: Buffer.concat([Buffer.from(type + '\n'), bytes.value()]),
    };
  }
}

// Only use paths from a freshly inspected inventory, never from unverified input.
function readEntry(data, entry, { check, file, digest, stat }) {
  const path = join(data, entry.path);
  const bytes = file(path, entry.size);
  check(digest(bytes) === entry.sha256, 'Backup changed while restoring.');
  if (entry.path.startsWith('projects/')) {
    const project = JSON.parse(bytes.toString('utf8'));
    check(
      /^[a-z0-9][a-z0-9-]{0,63}$/.test(project.id) && typeof project.submittedAt === 'string',
      'Invalid project in backup.',
    );
    return { _id: project.id, project, updatedAt: stat(path).mtime };
  }
  const split = bytes.indexOf(10);
  const type = bytes.toString('utf8', 0, split);
  const body = bytes.subarray(split + 1);
  check(mime.test(type) && body.length <= 10 * 1024 * 1024, 'Invalid evidence in backup.');
  return {
    _id: entry.path.slice('evidence/'.length, -4),
    type,
    size: body.length,
    bytes: new driver.Binary(body),
  };
}

async function compare(db, data, manifest, io) {
  const files = new Map(manifest.files.map((entry) => [entry.path, entry]));
  const message = 'MongoDB contents differ from backup. Stop all API instances and check the data.';
  for await (const { path, bytes } of records(db, io)) {
    const entry = files.get(path);
    io.check(entry, message);
    // Previous file backups can contain insignificant JSON whitespace.
    if (io.digest(bytes) !== entry.sha256) {
      io.check(
        path.startsWith('projects/') &&
          isDeepStrictEqual(JSON.parse(bytes.toString('utf8')), readEntry(data, entry, io).project),
        message,
      );
    }
    files.delete(path);
  }
  io.check(files.size === 0, message);
}

async function create(db, folder, data, io) {
  const { make, write, rollback } = io.privateFiles();
  try {
    make(folder);
    make(data);
    for (const group of groups) make(join(data, group));
    for await (const { path, bytes, time } of records(db, io)) {
      const target = join(data, path);
      write(target, bytes);
      if (time) utimesSync(target, time, time);
    }
    const manifest = io.inspect(data);
    await compare(db, data, manifest, io);
    write(join(folder, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    return io.verify(folder);
  } catch (error) {
    rollback();
    throw error;
  }
}

async function restore(db, data, manifest, io) {
  const empty = 'Restore requires an empty MongoDB database. Choose a fresh database.';
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  io.check(collections.every(({ name }) => groups.includes(name)), empty);
  for (const group of groups) {
    io.check(!(await db.collection(group).findOne({}, { projection: { _id: 1 } })), empty);
  }
  // Standalone MongoDB has no multi-document transactions. Mark our own inserts so
  // an interrupted write can never cause rollback to delete a concurrent writer's data.
  const restoreId = randomUUID();
  try {
    for (const group of groups) {
      for (const entry of manifest.files) {
        if (entry.path.startsWith(group + '/')) {
          await db.collection(group).insertOne({ ...readEntry(data, entry, io), restoreId });
        }
      }
    }
    await compare(db, data, manifest, io);
  } catch (error) {
    for (const group of groups) await db.collection(group).deleteMany({ restoreId });
    throw error;
  }
  for (const group of groups) await db.collection(group).updateMany({ restoreId }, { $unset: { restoreId: '' } });
  return manifest;
}

export async function mongoTransfer(uri, folder, creating, io) {
  const data = join(folder, 'data');
  let manifest;
  if (creating) {
    io.check(!io.stat(folder), 'Backup destination already exists. Select a new folder.');
  } else {
    manifest = io.verify(folder);
    // Preflight every record before opening the target. Recheck hashes at insert time.
    for (const entry of manifest.files) readEntry(data, entry, io);
  }
  const store = await createMongoStore(uri);
  try {
    if (creating) return await create(store.db, folder, data, io);
    return await restore(store.db, data, manifest, io);
  } finally {
    await store.close();
  }
}
