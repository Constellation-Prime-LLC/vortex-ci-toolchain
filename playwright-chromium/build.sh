#!/usr/bin/env bash
set -euo pipefail

repository=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
image=vortex-playwright:candidate
mode=${1:-}
archive=${2:-}
if [[ $# != 2 || -z "$archive" ]]; then
    printf 'Usage: %s build|smoke ARCHIVE\n' "$0" >&2
    exit 2
fi

case "$mode" in
    build)
        builder="vortex-playwright-$$"
        source=$(git -C "$repository" rev-parse HEAD)
        epoch=$(git -C "$repository" show -s --format=%ct "$source")
        test -z "$(git -C "$repository" status --porcelain -- Dockerfile .dockerignore)"
        mkdir -p "$(dirname -- "$archive")"
        docker buildx create --name "$builder" --driver docker-container \
            --driver-opt image=moby/buildkit:v0.29.0@sha256:0039c1d47e8748b5afea56f4e85f14febaf34452bd99d9552d2daa82262b5cc5 >/dev/null
        trap 'docker buildx rm "$builder" >/dev/null' EXIT
        docker buildx build --builder "$builder" --platform linux/amd64 --provenance=false --sbom=false \
            --build-arg "SOURCE_DATE_EPOCH=$epoch" \
            --label "org.opencontainers.image.revision=$source" \
            --tag "$image" --output "type=docker,dest=$archive,rewrite-timestamp=true" "$repository"
        ;;
    smoke)
        docker load --input "$archive"
        docker run --rm --platform linux/amd64 --init --network none --ipc=host --user pwuser \
            --mount "type=bind,src=$repository/tests,dst=/checks,readonly" \
            --mount "type=bind,src=$repository/pins-fonts.json,dst=/pins-fonts.json,readonly" \
            --entrypoint /bin/bash "$image" -euo pipefail -c '
                test "$(node --version)" = v24.20.0
                test "$(yarn --version)" = 1.22.22
                ptp_helper=/usr/lib/x86_64-linux-gnu/gstreamer1.0/gstreamer-1.0/gst-ptp-helper
                test "$(stat -c %a "$ptp_helper")" = 755
                ptp_capabilities=$(getcap "$ptp_helper")
                test -z "$ptp_capabilities"
                cd /ms-playwright
                test -x ffmpeg-1011/ffmpeg-linux
                other_browsers=$(find . -mindepth 1 -maxdepth 1 \( -name "firefox*" -o -name "webkit*" \) -print)
                test -z "$other_browsers"
                chromium-1243/chrome-linux64/chrome --version | grep -E "153\.0\.8010\.12[[:space:]]*$"
                shell=chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell
                "$shell" --version | grep -E "153\.0\.8010\.12[[:space:]]*$"
                page=$(timeout 60s "$shell" --no-sandbox --disable-gpu --dump-dom "data:text/html,<title>Chromium image smoke</title>")
                grep -Fq "<title>Chromium image smoke</title>" <<< "$page"
                node /checks/fonts.mjs /pins-fonts.json
                sha256sum chromium-1243/chrome-linux64/chrome "$shell" ffmpeg-1011/ffmpeg-linux
            '
        docker image inspect "$image" --format '{{.Id}} {{.Os}}/{{.Architecture}} (Docker size {{.Size}} bytes)'
        ;;
    *)
        printf 'Unknown operation: %s\n' "$mode" >&2
        exit 2
        ;;
esac
