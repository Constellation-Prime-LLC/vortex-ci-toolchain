# Vortex CI toolchain

Public builder contract for `ghcr.io/constellation-prime-llc/vortex-ci-toolchain`, owned by Constellation Prime LLC. The image is Linux amd64 and contains only the minimal BusyBox base (including `cp -a`) and this payload:

```text
/toolcache/node/24.21.0/x64/          # bin/node and the complete upstream distribution
/toolcache/node/24.21.0/x64.complete
/toolcache/Python/3.13.15/x64/        # bin/python -> python3.13, libraries and upstream contents
/toolcache/Python/3.13.15/x64.complete
```

`pins.json` records the fixed source date, BuildKit daemon and built-in frontend, archive URLs and SHA-256 hashes, base and runner digests, and setup action revisions. Docker verifies the Node bootstrap before execution. The builder verifies both archives before payload extraction. The layout follows Vortex's reviewed `seed-tools.mjs`. Node strips one directory level, Python extracts directly, the builder removes `setup.sh`, and Python aliases are linked. No installer, pip upgrade or package installation runs. After containment validation, the builder masks every directory and regular file mode with `0755` to preserve executable bits and remove group/world writes and special bits. After validation it writes the complete markers and fixes file, directory and symlink times to the source date. The pinned exporter orders file paths, copies the tree as root, and applies the same source date to new layer and image metadata. Execute the payload inside the matching Ubuntu runner ABI.

Mount **only `/toolcache`** at `/opt/hostedtoolcache`, read-only in runner and dind. Set `RUNNER_TOOL_CACHE=/opt/hostedtoolcache` and leave `AGENT_TOOLSDIRECTORY` unset. HOME, workspace and temporary directories stay writable. Kubernetes image volumes use `subPath: toolcache`; the approved fallback copies with `cp -a /toolcache/. /destination/` in an init container, then mounts the destination read-only for consumers. A read-only mount does not protect against a compromised node or privileged dind. Nodes pre-pull and pin the digest separately; this repository performs no node operations.

The workflow builds and smokes pull requests targeting `main` in `Constellation-Prime-LLC/vortex-ci-toolchain` and pushes to its protected `main`. Separate hosted jobs start fresh pinned builders and compare the config, ordered layers and manifest for the same commit and for a README-only commit with a distinct timestamp. A separate trial changes the checksum-pinned Python archive and must change the toolcache layer, config and manifest. Build, rebuild and smoke have read-only permissions. Publishing requires all three and runs only on protected-main pushes, with `contents: read`, `packages: write`, `id-token: write` and `attestations: write`. The jobs select Node 24.21.0 through the same release-pinned setup action. GitHub supplies the host Docker engine and clients. The build's daemon, frontend and image inputs are digest-pinned. Every action SHA carries its release-tag comment.

Keep review required on `main`, disable force pushes and deletion, and restrict workflow changes to trusted reviewers. Keep Actions enabled and confirm that the GHCR package is public before consumers use it.

Build transfers the exact local image through a one-day workflow artifact. Smoke copies the produced toolcache into a named Docker volume and mounts it at the cache path read-only; a separate read-only repository bind supplies the harness and pinned setup actions. With networking disabled, it executes both actions' bundled entry points and checks cache-hit evidence, markers, exact versions/paths, normalized modes, Python ABI imports and deliberate missing-version failures. Root's write test must fail with a read-only filesystem error; the runner-user test accepts either that error or permission denial and is not itself mount-level proof. Both misses must report a cache miss before any download: Python logs that the version was not found in the local cache, and setup-node logs `Attempting to download` before its manifest lookup. These smoke limits are retained because Kubernetes image-volume execution and mount semantics belong to the P4 probe.

Publish copies the tested archive's manifest and blobs to `sha-<commit>` with digest preservation and checks the exact registry manifest bytes. GitHub signs the verified payload digest, with a separate attestation for the workflow run and source commit. After verifying the attestation, the workflow retains the prior `current` digest as `previous` and advances `current`. It does not delete commit tags, retention tags or attestations. Consumers pin the platform manifest by digest. Before updating Vortex's pin, verify the attestation with `gh attestation verify oci://ghcr.io/constellation-prime-llc/vortex-ci-toolchain@sha256:… --repo Constellation-Prime-LLC/vortex-ci-toolchain` and check the workflow identity and source commit.

Renovate's custom managers propose Node/Python version updates without automerge. Its standard managers inspect Dockerfile images and commented workflow action pins, but do not synchronize `pins.json` image digests or setup-action SHAs and checkout `ref` values. Those values require manual release monitoring and coordinated updates; a Dockerfile-only digest bump fails the contract check until `pins.json` agrees. This explicit manual coverage is retained instead of adding update managers that cannot independently verify archive checksums. Each Node/Python update requires a matching upstream archive URL and independently verified SHA-256, synchronized bootstrap/workflow pins, local checks and a successful pinned-runner smoke before review. Runner releases are monitored against their release date: update **inside 30 days**, immediately for critical updates (owner decision O16). Review the runner and Vortex `init-dind-externals` pins together; update dind separately. Each node change still requires the owner's explicit approval. Renovate notices are inputs to this deadline process, not a monthly substitute.

Publication requires a single linux/amd64 manifest, populated local `RepoDigests`, and Docker's verbose manifest response containing `Descriptor.platform`. Image-store or CLI changes that return an index or a different shape fail closed before retention advances; first and second publication must qualify these assumptions. Support for other manifest shapes is deferred until exercised evidence identifies one, so unrecognized responses cannot select an unintended digest.

The protected-main concurrency group serializes the complete build/smoke/publish chain to protect `current`/`previous`. GitHub keeps one running and one pending run; a newer push can replace a pending run, so intermediate commits are not guaranteed a build. This coalescing is retained to serialize publication without an external queue; require a successful run for the exact source commit before consuming its digest and rerun the latest commit if needed. Pull requests use separate per-PR groups and never occupy the publication group.

Local checks need Node 24 and no installed dependencies:

```sh
node scripts/check-contract.mjs
node --test
actionlint .github/workflows/build.yml
```

With Docker and Buildx available, run `bash scripts/build-payload.sh .local/toolchain.tar` from the repository root. Run `node scripts/image-payload.mjs inspect .local/toolchain.tar` to verify the manifest, config and compressed layers. CI checks the archive SHA-256 before loading it, then checks the loaded image ID and uncompressed layer digests before smoke. The workflow checks out the two setup action repositories at the revisions in `pins.json` under `.local/actions/setup-node` and `.local/actions/setup-python` before `node scripts/smoke.mjs toolchain:candidate`. Both actions use the runner's bundled Node 20, and the produced Node 24 runs its own version checks. The smoke harness removes its temporary containers and volume. CI records archive and layer digests, image and compressed layer sizes, and the published digest.

The initial Windows authoring session cannot run Docker. Until the first CI run, image build/extraction, Linux symlink/mode preservation, runner execution/ABI, action cache hits and misses, read-only mount behavior, image sizes, GHCR publication/retention and attestation remain unverified. Kubernetes image-volume and nested dind execution require the separately approved P4 node probe even after CI smoke passes.

## Visibility

The repository and its GHCR package are public (owner decision 2026-10-28): the image holds only public upstream archives and pins, nodes pull it without credentials, and every published digest carries a build provenance attestation (`gh attestation verify oci://ghcr.io/constellation-prime-llc/vortex-ci-toolchain@<digest> -R Constellation-Prime-LLC/vortex-ci-toolchain`).

## Chromium-only Playwright

The [Chromium image](playwright-chromium/) is a second Linux amd64 package for Vortex browser and visual CI. It uses the Playwright 1.63.0 Noble runtime and fonts with Chromium, headless shell and ffmpeg. The recipe pins the BuildKit frontend, daemon, Ubuntu base, signed Ubuntu snapshot and each downloaded archive. The build uses the source commit time for the image, layer timestamps and account date fields. The sample builds have yet to establish byte-for-byte reproducibility across independent runs.

Run the local checks with Node 24, Bash and Docker Buildx.

```sh
node scripts/check-contract.mjs
node --test
bash playwright-chromium/build.sh build .local/chromium.tar
bash playwright-chromium/build.sh smoke .local/chromium.tar
```

[Build Playwright Chromium](.github/workflows/playwright-chromium.yml) builds on GitHub-hosted Ubuntu for pull requests and protected `main` pushes. A one-day artifact carries the archive, and the smoke and publish jobs check its SHA-256 before loading it. Smoke runs as `pwuser` with networking disabled, compares browser versions and fontconfig matches, renders a page and reports browser binary hashes. The publish job pushes the same image on protected `main`, checks the registry config digest against the tested image ID and verifies GitHub provenance before reporting a manifest digest. The package keeps commit tags for retention. CI consumers use the recorded digest.

The first protected-main run creates `ghcr.io/constellation-prime-llc/vortex-ci-playwright-chromium`. A package administrator sets its visibility to public, then checks that the digest pulls without credentials. The Vortex owner uses the successful publish run and its exact source commit to verify provenance.

```sh
gh attestation verify "oci://ghcr.io/constellation-prime-llc/vortex-ci-playwright-chromium@${DIGEST:?}" \
  --repo Constellation-Prime-LLC/vortex-ci-toolchain \
  --signer-workflow Constellation-Prime-LLC/vortex-ci-toolchain/.github/workflows/playwright-chromium.yml \
  --source-ref refs/heads/main --source-digest "${SOURCE_SHA:?}" --deny-self-hosted-runners
```

Vortex qualifies the digest independently with its existing browser, visual and acceptance suites before switching the CI pin. The primary Dockerfile source is Microsoft's Playwright Noble recipe. [Upstream recipe](https://github.com/microsoft/playwright/blob/v1.63.0/utils/docker/Dockerfile.noble) · [Apache-2.0 license](playwright-chromium/LICENSE.playwright)
