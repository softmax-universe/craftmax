# CraftMax.app: Flightdeck beside Minecraft

The local demo app. Opening it starts `scripts/demo-coglet.sh` and Minecraft, puts
Flightdeck in a window next to the game, and runs push-to-talk from
`examples/macos-ptt`. For an app that reconnects to an existing persistent world
instead, see `examples/macos-app`.

- **Startup errors show in the window**, with Try again and Open log. The same page
  appears about 15 seconds after a running companion disappears.
- `ensure_stack.py` waits for the companion and Deck to be ready, or for the launcher
  to exit, and answers with one JSON line. Minecraft opens only after a good start.
- Logs: `~/Library/Logs/CraftMax`, one file per start, newest ten kept.
- Quitting the app stops only push-to-talk. The game and its servers keep running, and
  opening the app again reuses them. If the running companion reports that it has lost
  Fabric, the window says to stop that stack instead. `demo/demo_runs.py` handles
  servers left by a launcher that was killed.

## Set up

Create `~/Library/Application Support/CraftMax/flightdeck-app.json`. Keep keys and
device IDs here, never in this repository:

```json
{
  "repository": "~/code/craftmax",
  "player": "YourMinecraftName",
  "commandPrefix": [],
  "demoArguments": [],
  "env": {"CRAFTMAX_WORLD_PRESET": "populated"}
}
```

`repository` and `player` are required. `commandPrefix` runs the launcher through
another command, such as a tool that supplies `OPENAI_API_KEY`. `env` values may start
with `~`. Minecraft 26.4 must already be installed.

## Build and test

```sh
bash examples/macos-flightdeck/build.sh              # macOS; builds and self-checks, installs nothing
python3 examples/macos-flightdeck/test_ensure_stack.py
```

The build is signed ad hoc unless `CRAFTMAX_CODESIGN_IDENTITY` is set. macOS ties the
Accessibility, Input Monitoring and Microphone permissions to the signature, so a new
signature asks for them again.
