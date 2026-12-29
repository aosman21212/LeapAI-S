// Runs the developer and QA tester browser test with a temporary MongoDB container.
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import driver from '../mongo-driver.cjs';

const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
let id;
let status = 1;
try {
  console.log('Starting a temporary database…');
  id = docker('run', '--detach', '--rm', '--publish', '127.0.0.1::27017', 'mongo:8');
  const uri = 'mongodb://' + docker('port', id, '27017').split('\n')[0].trim();
  const client = new driver.MongoClient(uri, { serverSelectionTimeoutMS: 60000 });
  await client.db('admin').command({ ping: 1 });
  await client.close();
  ({ status } = spawnSync(process.execPath, ['--test', '--test-reporter=spec', 'test/journey.test.mjs'], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    env: { ...process.env, TEST_MONGODB_URI: uri },
    stdio: 'inherit',
  }));
} catch (error) {
  console.error('Could not run the test. Check that Docker is running.\n' + error.message);
} finally {
  if (id) docker('rm', '--force', id);
}
process.exitCode = status ?? 1;
