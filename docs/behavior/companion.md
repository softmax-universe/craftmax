# Companion packaging

Kind: normative

- **companion.bundled-skills-portable** The companion loads every bundled skill pack and its digest-checked JavaScript without reading its build checkout at runtime. An explicit `CRAFTMAX_BUNDLED_SKILLS_DIR` replaces the bundled source and fails visibly if unavailable; `CRAFTMAX_SKILLS_DIR` remains the independent writable store. Witness: examples/coglet-companion/src/skills.rs
