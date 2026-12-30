import driver from './redis-driver.cjs';

const codeAttempts = 5;
// Anyone can ask for a sign-up or reset code, but a sign-in code needs the password first.
// Separate limits, so nobody can block another person's sign-in by asking for reset codes.
const codeLane = ({ email, purpose }) =>
  purpose === 'signin' ? { slot: 'signin ' + email, most: 20 } : { slot: email, most: 5 };
const hour = 3600000;

// Sessions, emailed codes and wrong-password counts expire on their own. They live in MongoDB,
// or in Redis when REDIS_URL is set. Accounts always stay in MongoDB.
export async function mongoLogins(db) {
  const codes = db.collection('loginCodes');
  const failures = db.collection('loginFailures');
  const sessions = db.collection('sessions');
  await codes.createIndex({ challenge: 1 }, { unique: true });
  await codes.createIndex({ createdAt: 1 }, { expireAfterSeconds: 3600 });
  await codes.createIndex({ email: 1 });
  await failures.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await sessions.createIndex({ email: 1 });
  return {
    // A session ends after `seconds` without a request, and after `most` seconds in any case.
    async openSession(id, email, seconds, most) {
      const now = Date.now();
      await sessions.insertOne({
        _id: id,
        email,
        createdAt: new Date(now),
        expiresAt: new Date(now + seconds * 1000),
        endsAt: new Date(now + most * 1000),
      });
    },
    async sessionEmail(id, seconds) {
      const now = new Date();
      const found = await sessions.findOneAndUpdate(
        { _id: id, expiresAt: { $gt: now }, endsAt: { $gt: now } },
        [{ $set: { expiresAt: { $min: [new Date(now.getTime() + seconds * 1000), '$endsAt'] } } }],
      );
      return found?.email ?? null;
    },
    closeSession: (id) => sessions.deleteOne({ _id: id }),
    closeSessions: (email) => sessions.deleteMany({ email }),
    async countFailure(slot, seconds) {
      const { count } = await failures.findOneAndUpdate(
        { _id: slot },
        { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(Date.now() + seconds * 1000) } },
        { upsert: true, returnDocument: 'after' },
      );
      return count;
    },
    clearFailures: (slot) => failures.deleteOne({ _id: slot }),
    // Returns null, or the reason why no code can be sent now.
    async addCode(entry, seconds) {
      const now = Date.now();
      const { slot, most } = codeLane(entry);
      const recent = await codes.countDocuments({
        email: entry.email,
        purpose: entry.purpose === 'signin' ? 'signin' : { $ne: 'signin' },
        createdAt: { $gt: new Date(now - hour) },
      });
      if (recent >= most) return 'limit';
      try {
        await codes.insertOne({
          // One code per email per clock minute. The unique key also stops parallel requests.
          _id: slot + ' ' + Math.floor(now / 60000),
          ...entry,
          attempts: 0,
          createdAt: new Date(now),
          expiresAt: new Date(now + seconds * 1000),
        });
      } catch (error) {
        if (error.code === 11000) return 'wait';
        throw error;
      }
      return null;
    },
    // Counts the attempt before anything is compared, so parallel guesses cannot exceed the limit.
    tryCode: (challenge) =>
      codes.findOneAndUpdate(
        { challenge, expiresAt: { $gt: new Date() }, attempts: { $lt: codeAttempts } },
        { $inc: { attempts: 1 } },
      ),
    // Only one caller can use a code.
    async useCode(challenge) {
      const used = await codes.updateOne(
        { challenge, attempts: { $lte: codeAttempts } },
        { $set: { attempts: codeAttempts + 1 }, $unset: { password: '' } },
      );
      return used.modifiedCount === 1;
    },
    dropCodes: (email) => codes.updateMany({ email }, { $set: { expiresAt: new Date(0) } }),
  };
}

const prefix = 'leapqa:';
// Each script runs as one step in Redis, so parallel requests cannot slip between its commands.
const scripts = {
  openSession: `
    redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
    redis.call('SADD', KEYS[2], KEYS[1])
    redis.call('EXPIRE', KEYS[2], ARGV[3])`,
  // The value is the latest end time in milliseconds, a space and the email.
  sessionEmail: `
    local ends, email = string.match(redis.call('GET', KEYS[1]) or '', '^(%d+) (.+)$')
    if not ends then return nil end
    local left = tonumber(ends) - tonumber(ARGV[1])
    if left <= 0 then return nil end
    redis.call('PEXPIRE', KEYS[1], math.min(left, ARGV[2] * 1000))
    return email`,
  closeSessions: `
    for _, key in ipairs(redis.call('SMEMBERS', KEYS[1])) do redis.call('DEL', key) end
    redis.call('DEL', KEYS[1])`,
  countFailure: `
    local count = redis.call('INCR', KEYS[1])
    if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
    return count`,
  addCode: `
    redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[1] - ${hour})
    if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[4]) then return 'limit' end
    if not redis.call('SET', KEYS[2], 1, 'NX', 'EX', 60) then return 'wait' end
    redis.call('ZADD', KEYS[1], ARGV[1], KEYS[3])
    redis.call('EXPIRE', KEYS[1], 3600)
    redis.call('HSET', KEYS[3], 'entry', ARGV[2], 'attempts', 0)
    redis.call('EXPIRE', KEYS[3], ARGV[3])`,
  tryCode: `
    if redis.call('EXISTS', KEYS[1]) == 0 then return nil end
    if redis.call('HINCRBY', KEYS[1], 'attempts', 1) > ${codeAttempts} then return nil end
    return redis.call('HGET', KEYS[1], 'entry')`,
  dropCodes: `
    for _, list in ipairs(KEYS) do
      for _, key in ipairs(redis.call('ZRANGE', list, 0, -1)) do redis.call('DEL', key) end
    end`,
};

export async function redisLogins(url) {
  let started = false;
  let client;
  try {
    if (!['redis:', 'rediss:'].includes(new URL(url).protocol)) throw Error();
    client = driver.createClient({
      url,
      // Fail requests at once while Redis is away instead of holding them.
      disableOfflineQueue: true,
      commandOptions: { timeout: 5000 },
      pingInterval: 30000,
      socket: {
        connectTimeout: 5000,
        // Stop when Redis is missing at startup. Later, keep trying to reconnect.
        reconnectStrategy: (tries) => (started ? Math.min(200 * (tries + 1), 3000) : false),
      },
    });
  } catch {
    // The URL can contain a password, so do not repeat it.
    throw Error('REDIS_URL must be a redis:// or rediss:// address.');
  }
  client.on('error', (error) => started && console.error('Redis connection failed:', error.code || error.name));
  try {
    await client.connect();
    await client.ping();
  } catch (error) {
    if (client.isOpen) client.destroy();
    throw Error('Could not connect to Redis (' + (error.code || error.name) + '). Check REDIS_URL.');
  }
  started = true;
  const run = (name, keys, values = []) =>
    client.eval(scripts[name], { keys: keys.map((key) => prefix + key), arguments: values.map(String) });
  return {
    openSession: (id, email, seconds, most) =>
      run(
        'openSession',
        ['session:' + id, 'sessions:' + email],
        [Date.now() + most * 1000 + ' ' + email, seconds, most],
      ),
    sessionEmail: (id, seconds) => run('sessionEmail', ['session:' + id], [Date.now(), seconds]),
    closeSession: (id) => client.del(prefix + 'session:' + id),
    closeSessions: (email) => run('closeSessions', ['sessions:' + email]),
    countFailure: (slot, seconds) => run('countFailure', ['failures:' + slot], [seconds]),
    clearFailures: (slot) => client.del(prefix + 'failures:' + slot),
    addCode(entry, seconds) {
      const { slot, most } = codeLane(entry);
      return run(
        'addCode',
        ['codes:' + slot, 'wait:' + slot, 'code:' + entry.challenge],
        [Date.now(), JSON.stringify(entry), seconds, most],
      );
    },
    async tryCode(challenge) {
      const entry = await run('tryCode', ['code:' + challenge]);
      return entry && JSON.parse(entry);
    },
    useCode: async (challenge) => (await client.del(prefix + 'code:' + challenge)) === 1,
    dropCodes: (email) => run('dropCodes', ['codes:' + email, 'codes:signin ' + email]),
    health: () => client.ping(),
    close: () => client.close(),
  };
}
