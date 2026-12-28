import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Never use application credentials, an existing data directory or DATABASE_URL.
export async function temporaryPostgres() {
  const listener = createServer();
  await new Promise<void>((resolve, reject) => {
    listener.once('error', reject).listen(0, '127.0.0.1', resolve);
  });
  const address = listener.address();
  await new Promise<void>((resolve) => listener.close(() => resolve()));
  if (!address || typeof address === 'string')
    throw new Error('No local port available');

  const config = {
    host: '127.0.0.1',
    port: address.port,
    user: 'postgres',
    database: 'postgres',
    password: randomBytes(32).toString('hex'),
  };
  const dir = mkdtempSync(join(tmpdir(), 'law-auth02-'));
  const data = join(dir, 'data');
  const log = join(dir, 'server.log');
  const pw = join(dir, 'password');
  const run = (bin: string, args: string[]) => {
    const command = process.platform === 'win32' ? bin + '.exe' : bin;
    execFileSync(
      process.env.PG_BIN ? join(process.env.PG_BIN, command) : command,
      args,
      {
        stdio: ['ignore', 'ignore', 'inherit'],
        windowsHide: true,
        timeout: 45000,
      },
    );
  };
  function close() {
    if (existsSync(join(data, 'postmaster.pid')))
      run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  }
  try {
    writeFileSync(pw, config.password, { mode: 0o600 });
    run('initdb', [
      '-D',
      data,
      '-U',
      config.user,
      '--locale=C',
      '-E',
      'UTF8',
      '-A',
      'scram-sha-256',
      '--pwfile=' + pw,
      '--no-sync',
    ]);
    run('pg_ctl', [
      '-D',
      data,
      '-l',
      log,
      '-o',
      // On Linux, keep the socket inside this cluster's own data directory.
      '-h 127.0.0.1 -p ' +
        config.port +
        (process.platform === 'win32' ? '' : ' -k .'),
      '-w',
      'start',
    ]);
    return { config, close };
  } catch (error) {
    if (existsSync(log)) console.error(readFileSync(log, 'utf8'));
    close();
    throw error;
  }
}
