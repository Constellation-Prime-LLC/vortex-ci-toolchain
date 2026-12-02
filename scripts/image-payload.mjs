import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { run } from './build-toolcache.mjs';

const digestPattern = /^sha256:[a-f0-9]{64}$/;
const manifestType = 'application/vnd.oci.image.manifest.v1+json';
const configType = 'application/vnd.oci.image.config.v1+json';
export const sha256 = bytes => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

export async function readPayload(layout) {
  function blobPath(descriptor) {
    assert.match(descriptor.digest ?? '', digestPattern);
    const path = join(layout, 'blobs', 'sha256', descriptor.digest.slice('sha256:'.length));
    assert.equal(statSync(path).size, descriptor.size, 'OCI blob size mismatch');
    return path;
  }

  function jsonBlob(descriptor, mediaType) {
    assert.equal(descriptor.mediaType, mediaType);
    const bytes = readFileSync(blobPath(descriptor));
    assert.equal(sha256(bytes), descriptor.digest, 'OCI JSON blob digest mismatch');
    return JSON.parse(bytes);
  }

  const index = JSON.parse(readFileSync(join(layout, 'index.json'), 'utf8'));
  assert.equal(index.schemaVersion, 2);
  assert.equal(index.manifests.length, 1, 'Expected one platform manifest');
  const [descriptor] = index.manifests;
  const manifest = jsonBlob(descriptor, manifestType);
  assert.equal(manifest.schemaVersion, 2);
  assert.equal(manifest.mediaType, manifestType);
  const config = jsonBlob(manifest.config, configType);
  assert.equal(config.os, 'linux');
  assert.equal(config.architecture, 'amd64');
  assert.equal(config.rootfs.type, 'layers');
  assert.ok(manifest.layers.length > 0, 'Expected filesystem layers');
  assert.equal(config.rootfs.diff_ids.length, manifest.layers.length);
  for (const digest of config.rootfs.diff_ids) assert.match(digest, digestPattern);

  for (const layer of manifest.layers) {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(blobPath(layer))) hash.update(chunk);
    assert.equal(`sha256:${hash.digest('hex')}`, layer.digest, 'OCI layer digest mismatch');
  }

  return {
    manifest: descriptor.digest,
    config: manifest.config.digest,
    layers: manifest.layers.map(layer => layer.digest),
    diffIds: config.rootfs.diff_ids,
  };
}

export async function archivePayload(archive) {
  const layout = mkdtempSync(join(tmpdir(), 'toolchain-layout-'));
  try {
    run('tar', ['--no-same-owner', '--no-same-permissions', '-xf', resolve(archive), '-C', layout]);
    return await readPayload(layout);
  } finally {
    rmSync(layout, { recursive: true, force: true });
  }
}

export function comparePayload(expected, actual, variant) {
  if (variant === 'python-pin-change') {
    assert.deepEqual(actual.layers.slice(0, -1), expected.layers.slice(0, -1), 'Base layers must stay pinned');
    assert.notEqual(actual.layers.at(-1), expected.layers.at(-1), 'Python pin must change the toolcache layer');
    assert.notEqual(actual.config, expected.config, 'Python pin must change the config');
    assert.notEqual(actual.manifest, expected.manifest, 'Python pin must change the image manifest');
  } else {
    assert.ok(variant === 'same-head' || variant === 'readme-only', 'Unknown reproducibility variant');
    assert.deepEqual(actual, expected, `Payload digest mismatch for ${variant}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [mode, first, second, variant] = process.argv.slice(2);
  if (mode === 'inspect') console.log(JSON.stringify(await archivePayload(first)));
  else if (mode === 'compare') comparePayload(JSON.parse(first), JSON.parse(second), variant);
  else throw new Error('Expected inspect or compare');
}
