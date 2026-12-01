#!/usr/bin/env bash
set -euo pipefail

archive=${1:?Usage: bash scripts/build-payload.sh ARCHIVE}
builder="toolchain-payload-$$"
builder_image=$(node -p 'require("./pins.json").buildkitImage')
epoch=$(node -p 'require("./pins.json").sourceDateEpoch')
mkdir -p "$(dirname -- "$archive")"

# The fresh daemon also supplies the pinned built-in Dockerfile frontend.
docker buildx create --name "$builder" --driver docker-container --driver-opt "image=$builder_image" >/dev/null
trap 'docker buildx rm "$builder" >/dev/null' EXIT

# Keep the Docker load manifest and the OCI manifest in one archive.
BUILDX_GIT_LABELS=false BUILDX_GIT_INFO=false docker buildx build --builder "$builder" \
    --platform linux/amd64 --no-cache --provenance=false --sbom=false \
    --build-arg "SOURCE_DATE_EPOCH=$epoch" --tag toolchain:candidate \
    --output "type=docker,dest=$archive,oci-mediatypes=true,compression=gzip,compression-level=6,rewrite-timestamp=true" .
