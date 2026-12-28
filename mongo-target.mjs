import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import driver from './mongo-driver.cjs';

const address = '127.0.0.1:27018';
const database = 'leapai_qa';
const local = 'mongodb://' + address + '/?directConnection=true';
const clientOptions = { serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000 };

// The Windows launcher manages its own authenticated instance. Never provision
// users, start a daemon or send shutdown commands for a supplied connection URI.
export async function mongoTarget() {
  const env = process.env;
  if (env.MONGODB_URI !== undefined) {
    if (!env.MONGODB_URI.trim()) throw Error('MONGODB_URI is empty.');
    return { uri: env.MONGODB_URI, close: async () => {} };
  }
  if (env.LEAP_QA_MODE === 'company' || process.platform !== 'win32')
    throw Error('Set MONGODB_URI to the MongoDB connection string for this workspace.');
  const base = join(env.LOCALAPPDATA, 'LeapAI-QA');
  const binary = env.MONGOD_BIN || join(base, 'MongoDB-8.0.40', 'mongod.exe');
  if (!existsSync(binary))
    throw Error('Set MONGODB_URI or point MONGOD_BIN to mongod.exe. See README.txt.');
  const home = join(base, 'mongo');
  const data = join(home, 'db');
  const credentials = join(home, 'credentials.json');
  await mkdir(data, { recursive: true, mode: 0o700 });
  if (!existsSync(credentials)) {
    if (existsSync(join(data, 'WiredTiger'))) throw Error('Missing local MongoDB credentials.');
    const secret = () => randomBytes(32).toString('hex');
    await writeFile(credentials, JSON.stringify({ owner: secret(), app: secret() }), {
      flag: 'wx', mode: 0o600,
    });
  }
  const keys = JSON.parse(await readFile(credentials, 'utf8'));
  if (![keys.owner, keys.app].every((key) => typeof key === 'string' && /^[a-f0-9]{64}$/.test(key)))
    throw Error('Invalid local MongoDB credentials.');

  const child = spawn(binary, [
    '--auth', '--bind_ip', '127.0.0.1', '--port', '27018', '--dbpath', data,
    '--wiredTigerCacheSizeGB', '0.25',
  ], { cwd: home, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const stopped = new Promise((resolve) => child.once('close', resolve));
  const owner = new driver.MongoClient(local, {
    ...clientOptions, authSource: 'admin', auth: { username: 'leapOwner', password: keys.owner },
  });
  async function close() {
    if (child.exitCode === null && child.pid) {
      try {
        await owner.db('admin').command({ shutdown: 1, force: true, timeoutSecs: 2 }, { timeoutMS: 5000 });
      } catch {
        // A normal shutdown closes the connection without sending a reply.
      }
      await Promise.race([stopped, sleep(8000, undefined, { ref: false })]);
      if (child.exitCode === null) child.kill();
    }
    await owner.close();
    await stopped;
  }
  try {
    // Do not connect to another process if the port or data directory is busy.
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('MongoDB startup timeout')), 45000);
      let tail = '';
      function ready(chunk) {
        tail = (tail + chunk.toString()).slice(-32768);
        if (tail.includes('Waiting for connections')) {
          clearTimeout(timeout);
          child.stdout.off('data', ready);
          child.stdout.resume();
          resolve();
        }
      }
      child.stdout.on('data', ready);
      child.once('error', reject);
      child.once('close', () => {
        clearTimeout(timeout);
        reject(Error('MongoDB stopped'));
      });
    });
    if (!existsSync(join(home, 'initialized'))) {
      const setup = new driver.MongoClient(local, clientOptions);
      try {
        await setup.db('admin').command({
          createUser: 'leapOwner', pwd: keys.owner,
          roles: ['userAdminAnyDatabase', 'hostManager'],
        });
      } catch (e) {
        if (e.code !== 13) throw e; // An interrupted bootstrap may already have an owner.
      } finally {
        await setup.close();
      }
      const db = owner.db(database);
      const { users } = await db.command({ usersInfo: 'leapQA' });
      if (!users.length)
        await db.command({ createUser: 'leapQA', pwd: keys.app, roles: ['readWrite'] });
      await writeFile(join(home, 'initialized'), '1');
    }
    await owner.connect();
    const uri = 'mongodb://leapQA:' + keys.app + '@' + address + '/' + database + '?directConnection=true';
    return { uri, close };
  } catch {
    await close();
    throw Error('Local MongoDB startup failed. Check mongod.exe, credentials, disk space and port 27018.');
  }
}
