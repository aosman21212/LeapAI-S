import { isAbsolute, join } from 'node:path';
import { homedir } from 'node:os';

export function storagePath(env = process.env) {
  if (env.LEAP_QA_DATA_DIR) {
    if (!isAbsolute(env.LEAP_QA_DATA_DIR)) throw Error('LEAP_QA_DATA_DIR must be an absolute path.');
    return env.LEAP_QA_DATA_DIR;
  }
  if (env.LEAP_QA_MODE === 'company') throw Error('Specify an absolute LEAP_QA_DATA_DIR in company mode.');
  if (process.platform === 'win32')
    return join(env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'LeapAI-QA', 'data');
  return join(homedir(), '.leapai-qa', 'data');
}
