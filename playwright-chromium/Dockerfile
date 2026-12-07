# syntax=docker/dockerfile:1.24.0@sha256:87999aa3d42bdc6bea60565083ee17e86d1f3339802f543c0d03998580f9cb89
# Adapted from Microsoft's Playwright v1.63.0 Noble recipe (Apache-2.0).
# https://github.com/microsoft/playwright/blob/v1.63.0/utils/docker/Dockerfile.noble
FROM scratch AS build-inputs
ADD --checksum=sha256:6bac2a01979e210d9eac1d4d56747ec709ea60654744d66705dc3c36e7629e50 https://snapshot.ubuntu.com/ubuntu/20260904T233900Z/pool/main/c/ca-certificates/ca-certificates_20260601%7E24.04.1_all.deb /ca-certificates.deb
ADD --chmod=0644 --checksum=sha256:970154533ea9ad4c1a1e8bdcb6d10865c7b9f5cdc4f63ea41860090851ea0f40 https://deb.nodesource.com/node_24.x/pool/main/n/nodejs/nodejs_24.20.0-1nodesource1_amd64.deb /nodejs.deb
ADD --checksum=sha256:c17d3797fb9a9115bf375e31bfd30058cac6bc9c3b8807a3d8cb2094794b51ca https://registry.npmjs.org/yarn/-/yarn-1.22.22.tgz /yarn.tgz
ADD --checksum=sha256:208593d4e1bcd8f8fe5f869cad1cc332dc7f1d70dc1d58c102dc3ac36e30f26c https://registry.npmjs.org/playwright-core/-/playwright-core-1.63.0.tgz /playwright-core.tgz
# Playwright v1.63.0 Noble amd64 downloads, checked before entering the build mount.
ADD --checksum=sha256:8aac35011c18f6e2d10696154af89a5728ac2ddd6dc6fad24ffdf243c3fcfd5a https://cdn.playwright.dev/builds/cft/153.0.8010.12/linux64/chrome-linux64.zip /chromium.zip
ADD --checksum=sha256:a9da028861a0cf789ff25c2fed45f5f1aaf969ed9247835b6a7821a4f7af9d1d https://cdn.playwright.dev/builds/cft/153.0.8010.12/linux64/chrome-headless-shell-linux64.zip /headless-shell.zip
ADD --checksum=sha256:ebc74fc5b94830176a3c2914ae96bd8bc7f6a91f4f33890230f84a172ee61ccc https://cdn.playwright.dev/dbazure/download/playwright/builds/ffmpeg/1011/ffmpeg-linux.zip /ffmpeg.zip

# This Linux amd64 manifest contains the exact first layer of the reference image.
FROM ubuntu:noble-20260810@sha256:1e0a86e57d247923571b75e0aaf48a1449cf8c543d51fb3e07a4a7d7bfa79316
ARG DEBIAN_FRONTEND=noninteractive
ARG TZ=America/Los_Angeles
ARG SOURCE_DATE_EPOCH
ENV LANG=C.UTF-8 LC_ALL=C.UTF-8 PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
LABEL org.opencontainers.image.source="https://github.com/Constellation-Prime-LLC/vortex-ci-toolchain" \
      org.opencontainers.image.title="Vortex Playwright Chromium" \
      org.opencontainers.image.version="1.63.0-noble"

# Install the full upstream OS dependency set, including fonts, from the signed
# Noble archive snapshot taken during the upstream image build.
RUN --mount=type=bind,from=build-inputs,target=/mnt/build-inputs \
    set -eu; \
    dpkg-deb -x /mnt/build-inputs/ca-certificates.deb /tmp/ubuntu-ca; \
    cat /tmp/ubuntu-ca/usr/share/ca-certificates/mozilla/*.crt > /tmp/ubuntu-ca.pem; \
    cp /etc/apt/sources.list.d/ubuntu.sources /tmp/ubuntu.sources; \
    sed -i -E 's@^URIs: .*@URIs: https://snapshot.ubuntu.com/ubuntu/20260904T233900Z/@' /etc/apt/sources.list.d/ubuntu.sources; \
    printf '%s\n' 'APT::Update::Error-Mode "any";' > /etc/apt/apt.conf.d/50-playwright-build; \
    apt-get -o Acquire::https::CAInfo=/tmp/ubuntu-ca.pem update; \
    apt-get -o Acquire::https::CAInfo=/tmp/ubuntu-ca.pem install -y curl wget gpg ca-certificates; \
    apt-get install -y /mnt/build-inputs/nodejs.deb; \
    apt-get install -y --no-install-recommends git openssh-client libcap2-bin; \
    npm install --global --offline --no-audit --no-fund /mnt/build-inputs/yarn.tgz; \
    adduser --disabled-password --gecos '' pwuser; \
    build_day="$(date -u --date="@${SOURCE_DATE_EPOCH:?}" +%F)"; \
    chage -d "$build_day" pwuser; \
    install -d /tmp/playwright-core /ms-playwright; \
    tar -xzf /mnt/build-inputs/playwright-core.tgz -C /tmp/playwright-core --strip-components=1; \
    node /tmp/playwright-core/cli.js mark-docker-image 'ghcr.io/constellation-prime-llc/vortex-ci-playwright-chromium:v%version%-noble'; \
    node /tmp/playwright-core/cli.js install-deps; \
    ptp_helper=/usr/lib/x86_64-linux-gnu/gstreamer1.0/gstreamer-1.0/gst-ptp-helper; \
    test -f "$ptp_helper"; \
    chmod 0755 "$ptp_helper"; \
    ptp_capabilities=$(getcap "$ptp_helper"); \
    if [ -n "$ptp_capabilities" ]; then setcap -r "$ptp_helper"; fi; \
    ptp_capabilities=$(getcap "$ptp_helper"); \
    test -z "$ptp_capabilities"; \
    apt-get install -y --no-install-recommends unzip; \
    unzip -q /mnt/build-inputs/chromium.zip -d /ms-playwright/chromium-1243; \
    unzip -q /mnt/build-inputs/headless-shell.zip -d /ms-playwright/chromium_headless_shell-1243; \
    unzip -q /mnt/build-inputs/ffmpeg.zip -d /ms-playwright/ffmpeg-1011; \
    chmod 0755 /ms-playwright/chromium-1243/chrome-linux64/chrome \
        /ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell \
        /ms-playwright/ffmpeg-1011/ffmpeg-linux; \
    touch /ms-playwright/chromium-1243/INSTALLATION_COMPLETE \
        /ms-playwright/chromium_headless_shell-1243/INSTALLATION_COMPLETE \
        /ms-playwright/ffmpeg-1011/INSTALLATION_COMPLETE; \
    apt-get purge -y unzip; \
    rm -rf /var/lib/apt/lists/* /root/.npm /tmp/ubuntu-ca /tmp/ubuntu-ca.pem /tmp/playwright-core /ms-playwright/.links; \
    rm -f /var/log/apt/history.log /var/log/apt/term.log /var/log/dpkg.log /var/log/alternatives.log; \
    mv /tmp/ubuntu.sources /etc/apt/sources.list.d/ubuntu.sources; \
    rm /etc/apt/apt.conf.d/50-playwright-build; \
    chmod -R a+rX,go-w /ms-playwright
