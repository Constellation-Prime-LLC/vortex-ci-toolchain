import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pins } from './build-toolcache.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const dockerfile = read('Dockerfile');
const workflow = read('.github/workflows/build.yml');
const chromiumWorkflow = read('.github/workflows/playwright-chromium.yml');
const chromiumRecipe = read('playwright-chromium/Dockerfile');
const chromiumBuild = read('playwright-chromium/build.sh');
for (const image of [pins.runnerImage, pins.payloadBase]) {
  assert.match(image, /@sha256:[a-f0-9]{64}$/);
  assert.ok(dockerfile.includes(`FROM ${image}`));
}
for (const tool of ['node', 'python']) {
  assert.match(pins[tool].version, /^\d+\.\d+\.\d+$/);
  assert.match(pins[tool].sha256, /^[a-f0-9]{64}$/);
  assert.ok(pins[tool].url.includes(pins[tool].version));
  assert.equal(new URL(pins[tool].url).protocol, 'https:');
}
assert.equal(pins.node.url, `https://nodejs.org/dist/v${pins.node.version}/node-v${pins.node.version}-linux-x64.tar.gz`);
assert.match(pins.python.url, /^https:\/\/github.com\/actions\/python-versions\/releases\/download\/\d+\.\d+\.\d+-\d+\/python-\d+\.\d+\.\d+-linux-24\.04-x64\.tar\.gz$/);
assert.ok(dockerfile.includes(`ADD --checksum=sha256:${pins.node.sha256} ${pins.node.url} /tmp/node.tar.gz`));
assert.ok(workflow.includes(`node-version: ${pins.node.version}`));
assert.ok(workflow.includes(`actions/setup-node@${pins.setupNode}`));
assert.ok(workflow.includes(`ref: ${pins.setupNode}`));
assert.ok(workflow.includes(`ref: ${pins.setupPython}`));
for (const document of [workflow, chromiumWorkflow]) {
  for (const line of document.split('\n').filter(line => /\buses:/.test(line))) {
    assert.match(line, /^\s*- uses: [\w-]+\/[\w-]+(?:\/[\w-]+)?@[a-f0-9]{40} # v\d+\.\d+\.\d+\s*$/, 'Actions require a full release SHA and version comment');
  }
}
for (const source of dockerfile.matchAll(/^FROM\s+(\S+)/gm)) assert.match(source[1], /@sha256:[a-f0-9]{64}$/);
assert.ok(!/^#\s*syntax=/m.test(dockerfile), 'No unpinned Dockerfile frontend');
assert.ok(workflow.includes('github.ref_protected'));
assert.ok(workflow.includes('needs: [build, smoke]'));
for (const permission of ['contents: read', 'packages: write', 'id-token: write', 'attestations: write']) assert.ok(workflow.includes(permission));
assert.match(chromiumRecipe, /^# syntax=docker\/dockerfile:[\d.]+@sha256:[a-f0-9]{64}$/m);
assert.match(chromiumBuild, /moby\/buildkit:v[\d.]+@sha256:[a-f0-9]{64}/);
assert.ok(chromiumWorkflow.includes(`node-version: ${pins.node.version}`));
assert.ok(chromiumWorkflow.includes(`actions/setup-node@${pins.setupNode}`));
const [chromiumChecks, chromiumPublish] = chromiumWorkflow.split('\n  publish:\n');
assert.ok(chromiumPublish, 'Chromium publication requires a separate job');
assert.doesNotMatch(chromiumChecks, /write|github\.token/);
assert.ok(chromiumPublish.includes('needs: [build, smoke]'));
assert.ok(chromiumPublish.includes("github.event_name == 'push' && github.ref == 'refs/heads/main' && github.ref_protected"));
assert.match(chromiumPublish, /\n    permissions:\n      packages: write #[^\n]+\n      id-token: write #[^\n]+\n      attestations: write #[^\n]+\n    env:/);
assert.ok(chromiumPublish.includes('subject-name: ghcr.io/constellation-prime-llc/vortex-ci-playwright-chromium'));
assert.ok(chromiumPublish.includes('gh attestation verify'));
const renovate = JSON.parse(read('renovate.json'));
for (const manager of renovate.customManagers) {
  assert.ok(manager.matchStrings.some(pattern => new RegExp(pattern).test(read('pins.json'))));
}
console.log('Docker inputs, bootstrap checksum, setup revisions, publishing gate and update matchers agree');
