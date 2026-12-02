// Outputs only the public immutable image name and digest, never credentials.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { run } from './build-toolcache.mjs';
import { archivePayload, sha256 } from './image-payload.mjs';
import { previousDigest } from './registry-manifest.mjs';

const image = 'ghcr.io/constellation-prime-llc/vortex-ci-toolchain';
const sha = process.env.GITHUB_SHA;
assert.match(sha ?? '', /^[a-f0-9]{40}$/);
assert.equal(process.env.GITHUB_REPOSITORY, 'Constellation-Prime-LLC/vortex-ci-toolchain');
assert.equal(process.env.GITHUB_EVENT_NAME, 'push');
assert.equal(process.env.GITHUB_REF, 'refs/heads/main');
assert.equal(process.env.GITHUB_REF_PROTECTED, 'true');
const mode = process.argv[2];

function copyToTag(source, tag, expectedDigest) {
  const destination = `docker://${image}:${tag}`;
  run('skopeo', ['copy', '--preserve-digests', source, destination]);
  const remoteManifest = run('skopeo', ['inspect', '--raw', destination], { stdio: ['ignore', 'pipe', 'inherit'] }).stdout;
  assert.equal(sha256(remoteManifest), expectedDigest, 'Registry digest differs from the qualified manifest');
}

if (mode === 'push') {
  const archive = process.argv[3];
  const payload = await archivePayload(archive);
  assert.deepEqual(payload, JSON.parse(process.env.PAYLOAD), 'Publishing requires the exact qualified payload');
  const digest = payload.manifest;
  copyToTag(`oci-archive:${archive}`, `sha-${sha}`, digest);
  appendFileSync(process.env.GITHUB_OUTPUT, `digest=${digest}\n`);
  console.log(`${image}@${digest}`);
} else if (mode === 'retain') {
  const digest = process.env.IMAGE_DIGEST;
  assert.match(digest ?? '', /^sha256:[a-f0-9]{64}$/);
  // Resolve current by digest; never pull a mutable tag. A missing tag is expected only on first publication.
  const current = spawnSync('docker', ['manifest', 'inspect', '--verbose', `${image}:current`], { encoding: 'utf8' });
  if (current.error) throw current.error;
  if (current.status === 0) {
    const priorDigest = previousDigest(JSON.parse(current.stdout));
    if (priorDigest !== digest) {
      copyToTag(`docker://${image}@${priorDigest}`, 'previous', priorDigest);
    }
  } else {
    assert.match(current.stderr, /manifest unknown|no such manifest|not found/i, 'Registry errors must fail closed');
  }
  copyToTag(`docker://${image}@${digest}`, 'current', digest);
} else throw new Error('Expected push or retain');
