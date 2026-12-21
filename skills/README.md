# Starter skill packs

The 21 bundled starter scripts use path IDs (`category/name`) under
`skills/<category>/<name>.js`. Sorted `skills/packs/*.json` manifests are the
read-only seed; runtime/user libraries remain separate persistent storage.

Validate all packs, digests, declared operations and bounded trials with:

    COGLET_FACTORY_RUNTIME=/path/to/coglet/sdk/factory-runtime/index.mjs node --test skills/tests/validate-and-trial.test.mjs

The runtime must be present for trial coverage; skipped trials are not acceptance evidence.
