import { createHash } from 'node:crypto';
import driver from './mongo-driver.cjs';

const { MongoClient, Binary } = driver;
const recentFirst = { updatedAt: -1, _id: 1 };
const projectOnly = { projection: { _id: 0, project: 1 } };
// Lists need names, statuses and evidence, not the long texts.
const listOnly = {
  projection: { _id: 0, 'project.access': 0, 'project.cases.scenarios.steps': 0, 'project.cases.scenarios.expected': 0 },
};

function fileKey(id) {
  // Keep the same identifiers as the original evidence files and portable backups.
  return createHash('sha256').update(id).digest('hex');
}

const day = 86400000;

export async function createMongoStore(uri) {
  let client, db;
  try {
    client = new MongoClient(uri, {
      appName: 'LeapAI QA',
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
      writeConcern: { w: 'majority' },
    });
    // Let the driver parse explicit database names, including multi-host URIs.
    const hasDatabase = /^mongodb(?:\+srv)?:\/\/[^/?#]+\/[^/?#]/i.test(uri);
    db = hasDatabase ? client.db() : client.db('leapai_qa');
    if (['admin', 'config', 'local'].includes(db.databaseName.toLowerCase()))
      throw Error('Reserved database name');
    await client.connect();
    await db.collection('projects').createIndex(recentFirst);
  } catch {
    await client?.close().catch(() => {});
    // Driver errors may contain the URI or authentication details.
    throw Error('MongoDB startup failed. Check the connection, database name and permissions.');
  }

  const projects = db.collection('projects');
  const evidence = db.collection('evidence');
  return {
    db,
    async health() {
      await db.command({ ping: 1 }, { timeoutMS: 3000 });
    },
    close: () => client.close(),
    async list() {
      return projects
        .find({}, listOnly)
        .sort(recentFirst)
        .map((doc) => JSON.stringify(doc.project))
        .toArray();
    },
    async get(id) {
      const doc = await projects.findOne({ _id: id }, projectOnly);
      return doc ? JSON.stringify(doc.project) : null;
    },
    async save(id, previousRevision, json) {
      const project = JSON.parse(json);
      if (project.id !== id || project.revision !== previousRevision + 1)
        throw Error('Invalid revision');
      const doc = { _id: id, project, updatedAt: new Date() };
      if (previousRevision === 0) {
        try {
          await projects.insertOne(doc);
          return true;
        } catch (error) {
          if (error.code === 11000) return false;
          throw error;
        }
      }
      // Check the revision and submission lock in the write itself, across API instances.
      const result = await projects.replaceOne(
        { _id: id, 'project.revision': previousRevision, 'project.submittedAt': '', 'project.archivedAt': { $exists: false } },
        doc,
      );
      return result.matchedCount === 1;
    },
    async archive(id, at) {
      const change = at ? { $set: { 'project.archivedAt': at } } : { $unset: { 'project.archivedAt': '' } };
      return (await projects.updateOne({ _id: id }, change)).matchedCount === 1;
    },
    async remove(id, revision) {
      return (await projects.deleteOne({ _id: id, 'project.revision': revision })).deletedCount === 1;
    },
    async removeFile(id) {
      await evidence.deleteOne({ _id: fileKey(id) });
    },
    async putFile(id, bytes, mime) {
      const type = /^[a-z\d.+_-]+\/[a-z\d.+_-]+$/i.test(mime) ? mime : 'application/octet-stream';
      await evidence.insertOne({
        _id: fileKey(id),
        type,
        size: bytes.byteLength,
        createdAt: new Date(),
        bytes: new Binary(Buffer.from(bytes)),
      });
    },
    // Deletes evidence that no project has used for a week, and returns how many files it removed.
    async cleanEvidence(now = Date.now()) {
      // Older and restored files have no date. Their week starts now.
      await evidence.updateMany({ createdAt: { $exists: false } }, { $set: { createdAt: new Date(now) } });
      const old = await evidence
        .find({ createdAt: { $lt: new Date(now - 7 * day) } }, { projection: { _id: 1 } })
        .map((doc) => doc._id)
        .toArray();
      if (!old.length) return 0;
      // Read the projects after the files, so a file attached in the meantime is kept.
      const used = new Set();
      for await (const { project } of projects.find({}, { projection: { _id: 0, 'project.results': 1 } }))
        for (const result of Object.values(project.results))
          for (const file of result.files) used.add(fileKey(file.id));
      const unused = old.filter((key) => !used.has(key));
      let removed = 0;
      for (let i = 0; i < unused.length; i += 1000)
        removed += (await evidence.deleteMany({ _id: { $in: unused.slice(i, i + 1000) } })).deletedCount;
      return removed;
    },
    async checkFile(id, size, mime) {
      // Check the actual byte length on the server without transferring the blob on each autosave.
      const found = await evidence.findOne(
        { _id: fileKey(id), type: mime, size, $expr: { $eq: [{ $binarySize: '$bytes' }, size] } },
        { projection: { _id: 1 } },
      );
      return !!found;
    },
    async getFile(id) {
      const doc = await evidence.findOne({ _id: fileKey(id) });
      if (!doc) return null;
      const body = doc.bytes.value();
      if (body.byteLength !== doc.size) throw Error('Invalid evidence record');
      return new Response(body, {
        headers: {
          'content-type': doc.type,
          'content-length': String(doc.size),
          'content-security-policy': "default-src 'none'; sandbox",
          'x-content-type-options': 'nosniff',
        },
      });
    },
  };
}
