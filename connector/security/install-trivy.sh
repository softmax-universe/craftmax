#!/usr/bin/env bash
set -euo pipefail
# Pin executable bytes, not a mutable install script or container tag.
DEST="$(mktemp -d "${TMPDIR:-/tmp}/craftmax-trivy.XXXXXX")"
curl -fLsS https://github.com/aquasecurity/trivy/releases/download/v0.77.0/trivy_0.77.0_Linux-64bit.tar.gz -o "$DEST/trivy.tar.gz"
printf '%s  %s\n' c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6 "$DEST/trivy.tar.gz" | sha256sum -c - >&2
tar -xzf "$DEST/trivy.tar.gz" -C "$DEST" trivy
rm "$DEST/trivy.tar.gz"
printf '%s\n' "$DEST/trivy"
