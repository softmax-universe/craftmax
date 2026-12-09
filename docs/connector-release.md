# Connector releases

## Required invariant

A consumer pins a versioned GitHub Release URL and the SHA-256 of its bytes, not
`main`, a source archive, or a mutable `latest` URL. A release is usable only when
`craftmax-connector-<version>.tgz`, its `.sha256` sidecar, and the matching entry in
`SHA256SUMS.txt` are published. The package imports without a sibling checkout;
publication is not Paper, production-host, or launch certification.

## Suggested mechanism

1. Land the release changes through a squash-merged PR with exact-head CI and
   cold review. Run `repopt doctor . --run-probes --quiz` before landing.
2. Optionally dispatch `.github/workflows/release.yml` on the reviewed branch
   with `tag: v0.2.0` and `dry_run: true`. This validates that branch and retains
   assets without creating a tag or publishing a release.
3. Tag the merged commit, then push that tag (replace the version for later releases):

   ```sh
   git tag v0.2.0 <merge-sha>
   git push origin refs/tags/v0.2.0
   ```

   The tag workflow builds the adapter, conformance kit and connector. The
   connector package version strips the leading `v`: `v0.2.0` yields
   `craftmax-connector-0.2.0.tgz`. It installs/imports the package with lifecycle
   scripts disabled, publishes the assets, downloads them again and verifies
   the aggregate checksums, connector sidecar, and pre-publication manifest.
   A dispatch with `dry_run: false` instead builds an existing tag.
4. Read back the exact release and verify the downloaded bytes independently:

   ```sh
   gh api repos/softmax-universe/craftmax/releases/tags/v0.2.0 \
     --jq '{tag_name,html_url,assets:[.assets[]|{name,browser_download_url}]}'
   mkdir connector-release && cd connector-release
   gh release download v0.2.0 -R softmax-universe/craftmax
   sha256sum --check SHA256SUMS.txt
   sha256sum --check craftmax-connector-0.2.0.tgz.sha256
   ```

The stable consumer URL for this version is
`https://github.com/softmax-universe/craftmax/releases/download/v0.2.0/craftmax-connector-0.2.0.tgz`.
Use the verified connector digest in the consuming repository's version pin.
This repository does not update downstream configuration automatically.
