import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdtempSync, mkdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import test from 'node:test';
import { assertContainedTree, normalizeTreeModes, normalizeTreeTimes, payloadMode, pins, run, verify } from '../scripts/build-toolcache.mjs';
import { archivePayload, comparePayload, readPayload, sha256 } from '../scripts/image-payload.mjs';
import { previousDigest } from '../scripts/registry-manifest.mjs';

test('checksum accepts the exact archive and rejects corruption or invalid hashes', () => {
  const archive = Buffer.from('synthetic archive fixture');
  const pin = { sha256: createHash('sha256').update(archive).digest('hex') };
  assert.equal(verify(archive, pin), archive);
  assert.throws(() => verify(Buffer.concat([archive, Buffer.from('x')]), pin), /SHA-256/);
  assert.throws(() => verify(archive, { sha256: '' }), /SHA-256/);
});

test('payload containment accepts internal aliases and rejects escaping and dangling links', () => {
  const root = mkdtempSync(join(tmpdir(), 'toolchain-links-'));
  try {
    const cache = join(root, 'cache');
    mkdirSync(cache);
    mkdirSync(join(cache, 'bin'));
    writeFileSync(join(cache, 'bin/python3.13'), 'synthetic executable');
    // Directory junctions work without Windows symlink privileges and exercise the same containment check.
    symlinkSync(join(cache, 'bin'), join(cache, 'alias'), process.platform === 'win32' ? 'junction' : 'dir');
    assert.doesNotThrow(() => assertContainedTree(cache));
    const outside = join(root, 'outside');
    mkdirSync(outside);
    symlinkSync(outside, join(cache, 'escape'), process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => assertContainedTree(cache), /escapes toolcache/);
    rmSync(join(cache, 'escape'));
    symlinkSync(join(root, 'absent'), join(cache, 'dangling'), process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => assertContainedTree(cache), /ENOENT/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('retention accepts only an immutable linux amd64 single manifest', () => {
  const digest = `sha256:${'a'.repeat(64)}`;
  const manifest = { Descriptor: { digest, platform: { os: 'linux', architecture: 'amd64' } } };
  assert.equal(previousDigest(manifest), digest);
  assert.throws(() => previousDigest([manifest]), /single-platform/);
  assert.throws(() => previousDigest({ Descriptor: { ...manifest.Descriptor, digest: 'current' } }));
  assert.throws(() => previousDigest({ Descriptor: { ...manifest.Descriptor, platform: { os: 'linux', architecture: 'arm64' } } }));
  assert.throws(() => previousDigest({}));
});

test('payload modes remove group/world writes and special bits while retaining all executable bits', () => {
  assert.equal(payloadMode(0o777), 0o755);
  assert.equal(payloadMode(0o666), 0o644);
  for (let mode = 0; mode <= 0o7777; mode++) {
    const normalized = payloadMode(mode);
    assert.equal(normalized & 0o7022, 0);
    assert.equal(normalized & 0o111, mode & 0o111);
    assert.equal(normalized & 0o644, mode & 0o644);
    assert.equal(payloadMode(normalized), normalized);
  }
});

test('tree normalization keeps symlinks, executable files and read-only files intact', { skip: process.platform === 'win32' && 'POSIX modes require Linux CI' }, () => {
  const root = mkdtempSync(join(tmpdir(), 'toolchain-modes-'));
  try {
    const bin = join(root, 'bin');
    mkdirSync(bin);
    const executable = join(bin, 'python');
    const data = join(root, 'data');
    const readonly = join(root, 'readonly');
    for (const path of [executable, data, readonly]) writeFileSync(path, 'fixture');
    for (const [path, mode] of [[root, 0o777], [bin, 0o777], [executable, 0o777], [data, 0o666], [readonly, 0o444]]) chmodSync(path, mode);
    symlinkSync('bin/python', join(root, 'python'));
    symlinkSync('bin', join(root, 'alias'));
    normalizeTreeModes(root);
    for (const [path, mode] of [[root, 0o755], [bin, 0o755], [executable, 0o755], [data, 0o644], [readonly, 0o444]]) assert.equal(statSync(path).mode & 0o7777, mode);
    for (const name of ['python', 'alias']) assert.ok(lstatSync(join(root, name)).isSymbolicLink());
    assert.equal(readlinkSync(join(root, 'python')), 'bin/python');
    assert.equal(readlinkSync(join(root, 'alias')), 'bin');
    normalizeTreeModes(root); // Idempotent on a second pass.
    assert.equal(statSync(executable).mode & 0o7777, 0o755);
    symlinkSync(tmpdir(), join(root, 'escape'));
    assert.throws(() => normalizeTreeModes(root), /escapes toolcache/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('payload times normalize directories, symlinks and complete markers without following links', {
  skip: process.platform === 'win32' && 'Symlink timestamps require Linux CI',
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'toolchain-times-'));
  try {
    const cache = join(root, 'cache');
    const bin = join(cache, 'bin');
    const marker = join(cache, 'bin.complete');
    const symlink = join(bin, 'alias');
    const outside = join(root, 'outside');
    mkdirSync(bin, { recursive: true });
    writeFileSync(marker, '');
    writeFileSync(outside, 'unchanged');
    symlinkSync('../../outside', symlink);
    const before = statSync(outside).mtimeMs;
    assert.throws(() => normalizeTreeTimes(cache, NaN), /fixed positive/);
    normalizeTreeTimes(cache, pins.sourceDateEpoch);
    for (const path of [cache, bin, marker, symlink]) assert.equal(lstatSync(path).mtimeMs, pins.sourceDateEpoch * 1000);
    assert.equal(statSync(outside).mtimeMs, before);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

function makeLayout(root, name, content) {
  const layout = join(root, name);
  const blobs = join(layout, 'blobs', 'sha256');
  mkdirSync(blobs, { recursive: true });
  function blob(bytes, mediaType) {
    const digest = sha256(bytes);
    const path = join(blobs, digest.slice(7));
    writeFileSync(path, bytes);
    return { path, descriptor: { digest, mediaType, size: bytes.length } };
  }

  const layerType = 'application/vnd.oci.image.layer.v1.tar+gzip';
  const base = Buffer.from('base');
  const payload = Buffer.from(content);
  const layers = [blob(gzipSync(base), layerType), blob(gzipSync(payload), layerType)];
  const config = blob(Buffer.from(JSON.stringify({
    os: 'linux', architecture: 'amd64', rootfs: { type: 'layers', diff_ids: [sha256(base), sha256(payload)] },
  })), 'application/vnd.oci.image.config.v1+json');
  const manifestType = 'application/vnd.oci.image.manifest.v1+json';
  const manifest = blob(Buffer.from(JSON.stringify({
    schemaVersion: 2, mediaType: manifestType, config: config.descriptor, layers: layers.map(layer => layer.descriptor),
  }, null, 2)), manifestType);
  writeFileSync(join(layout, 'index.json'), JSON.stringify({ schemaVersion: 2, manifests: [manifest.descriptor] }));
  return { layout, layers, manifest };
}

test('platform payload comparison detects changes in config, manifest and ordered layer bytes', async () => {
  const root = mkdtempSync(join(tmpdir(), 'toolchain-payload-'));
  try {
    const first = makeLayout(root, 'first', 'Python A');
    const firstPayload = await readPayload(first.layout);
    const same = await readPayload(makeLayout(root, 'same', 'Python A').layout);
    const changed = await readPayload(makeLayout(root, 'changed', 'Python B').layout);
    assert.equal(firstPayload.manifest, first.manifest.descriptor.digest);
    comparePayload(firstPayload, same, 'same-head');
    comparePayload(firstPayload, same, 'readme-only');
    comparePayload(firstPayload, changed, 'python-pin-change');
    assert.throws(() => comparePayload(firstPayload, same, 'python-pin-change'), /must change the toolcache layer/);
    assert.throws(() => comparePayload(firstPayload, changed, 'same-head'), /Payload digest mismatch/);
    assert.throws(() => comparePayload(firstPayload, changed, 'readme-only'), /Payload digest mismatch/);
    const [, layer] = first.layers;
    const corrupt = readFileSync(layer.path);
    corrupt[0] ^= 1; // Keep the descriptor's size valid.
    writeFileSync(layer.path, corrupt);
    await assert.rejects(readPayload(first.layout), /layer digest mismatch/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('publish binds its attestation output to the verified archive and exact registry manifest bytes', {
  skip: process.platform !== 'linux' && 'Requires GNU tar and an executable fixture',
}, async () => {
  const root = mkdtempSync(join(tmpdir(), 'toolchain-publish-'));
  try {
    const { layout, manifest } = makeLayout(root, 'layout', 'tested image');
    const archive = join(root, 'payload.tar');
    const output = join(root, 'output');
    const copied = join(root, 'copied');
    const response = join(root, 'remote-manifest');
    run('tar', ['-cf', archive, '-C', layout, 'index.json', 'blobs']);
    const payload = await archivePayload(archive);
    const repo = 'Constellation-Prime-LLC/vortex-ci-toolchain';
    const commit = 'a'.repeat(40);
    const tag = `docker://ghcr.io/${repo.toLowerCase()}:sha-${commit}`;
    writeFileSync(join(root, 'skopeo'), `#!${process.execPath}
      const assert = require('node:assert/strict');
      const { appendFileSync, readFileSync } = require('node:fs');
      const args = process.argv.slice(2);
      if (args[0] === 'copy') {
        assert.deepEqual(args, ${JSON.stringify(['copy', '--preserve-digests', `oci-archive:${archive}`, tag])});
        appendFileSync(${JSON.stringify(copied)}, 'copy\\n');
      } else {
        assert.deepEqual(args, ${JSON.stringify(['inspect', '--raw', tag])});
        process.stdout.write(readFileSync(${JSON.stringify(response)}));
      }
    `, { mode: 0o755 });
    const script = fileURLToPath(new URL('../scripts/publish.mjs', import.meta.url));
    function publish(overrides) {
      return spawnSync(process.execPath, [script, 'push', archive], {
        encoding: 'utf8',
        env: {
          PATH: `${root}${delimiter}${process.env.PATH}`, GITHUB_REPOSITORY: repo, GITHUB_SHA: commit,
          GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main', GITHUB_REF_PROTECTED: 'true',
          GITHUB_OUTPUT: output, PAYLOAD: JSON.stringify(payload), ...overrides,
        },
      });
    }
    for (const denied of [
      { GITHUB_EVENT_NAME: 'pull_request' },
      { GITHUB_REPOSITORY: 'example/vortex-ci-toolchain' },
      { GITHUB_REF: 'refs/heads/feature' },
      { GITHUB_REF_PROTECTED: 'false' },
    ]) {
      assert.notEqual(publish(denied).status, 0);
    }
    const wrongPayload = publish({ PAYLOAD: JSON.stringify({ ...payload, manifest: sha256('wrong') }) });
    assert.notEqual(wrongPayload.status, 0);
    assert.match(wrongPayload.stderr, /exact qualified payload/);
    assert.equal(existsSync(copied), false);

    const bytes = readFileSync(manifest.path);
    writeFileSync(response, Buffer.concat([bytes, Buffer.from('\n')]));
    const wrongRemote = publish();
    assert.notEqual(wrongRemote.status, 0);
    assert.match(wrongRemote.stderr, /Registry digest differs/);
    assert.equal(existsSync(output), false);

    writeFileSync(response, bytes);
    const matched = publish();
    assert.equal(matched.status, 0, matched.stderr);
    assert.equal(readFileSync(output, 'utf8'), `digest=${payload.manifest}\n`);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
