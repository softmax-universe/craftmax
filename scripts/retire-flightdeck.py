"""One-shot retirement helper; remove after use."""
from pathlib import Path
import re
ROOT = Path(__file__).resolve().parents[1]
fd = ROOT / 'examples/flightdeck'
# Keep the active HTTP/SSE UI, and Minecraft-specific utilities still exercised
# independently by connector/native capture/conformance tests. No legacy engine.
keep = {'run.mjs', 'coglet-host.mjs', 'coglet-router.mjs', 'duplex-ui.mjs',
        'native-approach.mjs', 'voice-pcm.mjs', 'native-chat-text.mjs', 'bounded-operation.mjs',
        'controls.mjs', 'watchdog-control.mjs'}
# Deletion of these last utility closures is handled by callers in this slice.
for p in fd.glob('*.mjs'):
    if p.name not in keep:
        p.unlink()
for directory in ['actor', 'test-support']:
    for p in (fd / directory).rglob('*'):
        if p.is_file(): p.unlink()
for p in (fd / 'test').glob('*'):
    if p.is_file() and p.name not in {'daemon-flightdeck.test.mjs', 'coglet-revision.test.mjs',
                                    'bench-approach.test.mjs', 'voice-pcm.test.mjs'}:
        p.unlink()
# Remove the legacy subprocess/model executor entirely, not just its imports.
p = fd / 'coglet-host.mjs'
s = p.read_text().split("import { fileURLToPath }")[0]
s = s.replace("import { spawn } from 'node:child_process';\n", '')
s += "export const COGLET_REVISION = '84c2d2ba505f7c8eca10aa333ea5fcf1a63ea28f';\n"
p.write_text(s)
p = fd / 'duplex-ui.mjs'
p.write_text(p.read_text().split('// Historical UI fixture below;')[0].rstrip() + '\n')
