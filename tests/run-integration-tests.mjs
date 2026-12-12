import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

const project =
  `wallet-tests-${Date.now()}-${randomUUID().slice(0, 8)}`;

const prefix = [
  'compose',
  '-p',
  project,
  '-f',
  'docker-compose.yml',
  '-f',
  'docker-compose.test.yml',
  '--profile',
  'testing',
];

function compose(...args) {
  const result = spawnSync(
    'docker',
    [...prefix, ...args],
    {
      cwd: root,
      stdio: 'inherit',
      shell: false,
    },
  );

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    throw new Error(
      `Docker Compose failed: ${args.join(' ')}`,
    );
  }
}

try {
  compose('config', '--quiet');

  compose(
    'up',
    '--build',
    '-d',
    'app1',
    'app2',
  );

  compose('run', '--rm', 'tests');
} catch (error) {
  console.error(error);
  process.exitCode = 1;

  try {
    compose(
      'logs',
      '--tail',
      '100',
      'migrate',
      'app1',
      'app2',
    );
  } catch {
    // Cleanup must still run if collecting logs fails.
  }
} finally {
  try {
    compose('down', '--volumes', '--remove-orphans');
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}