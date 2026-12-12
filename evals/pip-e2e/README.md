# Pip end-to-end benchmark

Required invariant: natural-language requests enter the real AIDE 2 app bridge;
only actual Paper observations and adapter receipts are world evidence. A fixture
run is explicitly synthetic and can never pass live acceptance or file tickets.
The benchmark diagnoses failures; it does not autonomously edit or deploy Pip.

## Run

Node 22+, Git, npm, Java 21 and the repository's Paper build prerequisites are
required. From the CraftMax root:

    npm --prefix driver ci
    npm --prefix connector ci
    node --test evals/test/pip-e2e*.test.mjs
    node evals/pip-e2e/run.mjs --fixture --output /absolute/private/fixture.json

The six IDs in scenarios.json are the fixed suite. Fixture mode executes the
same sequencing/diff capture logic, including a deliberate ground-damage
negative control; its preselected effects are NOT model or Minecraft results.

Live execution (`--fixture` omitted) is currently unavailable: it drove the removed
AIDE Harness V4 bridge and has not yet been ported to the native Coglet host
(`examples/aide-command-deck/`). Use `--fixture` until that follow-up lands.
