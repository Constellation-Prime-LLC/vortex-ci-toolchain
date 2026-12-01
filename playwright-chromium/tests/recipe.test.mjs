import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const build = fileURLToPath(new URL('../build.sh', import.meta.url));

test('the Dockerfile pins the frontend, base and every remote build input', () => {
  const recipe = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
  assert.match(recipe, /^# syntax=docker\/dockerfile:\d+\.\d+\.\d+@sha256:[a-f0-9]{64}$/m);
  assert.match(recipe, /^FROM ubuntu:noble-\d+@sha256:[a-f0-9]{64}$/m);
  const remoteInputs = recipe.match(/^ADD .*https?:\/\/.*$/gm) ?? [];
  assert.equal(remoteInputs.length, 7);
  for (const input of remoteInputs) assert.match(input, /--checksum=sha256:[a-f0-9]{64}\b.* https:\/\//);
  assert.deepEqual(remoteInputs.filter(input => input.endsWith('.zip')).map(input => input.split(' ').at(-1)), [
    '/chromium.zip', '/headless-shell.zip', '/ffmpeg.zip',
  ]);
  assert.match(recipe, /playwright-core\/cli\.js install-deps;/);
  assert.doesNotMatch(recipe, /playwright-core\/cli\.js install[ ;]/);
});

test('the shell entry point parses and refuses an unknown operation', () => {
  execFileSync('bash', ['-n', build]);
  assert.throws(() => execFileSync('bash', [build, 'unknown', 'unused.tar'], { stdio: 'pipe' }),
    error => error.status === 2 && error.stderr.toString().includes('Unknown operation'));
});
