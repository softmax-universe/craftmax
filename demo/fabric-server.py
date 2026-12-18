#!/usr/bin/env python3
"""Owned disposable fixture; no production settings, credentials or world reuse."""
import hashlib
import fcntl
import json
import os
from pathlib import Path
import re
import secrets
import shlex
import shutil
import signal
import select
import socket
import subprocess
import sys
import tempfile
import tarfile
import stat
import time
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parent.parent
CACHE = Path(os.environ.get('XDG_CACHE_HOME', str(Path.home() / '.cache'))) / 'craftmax'
STATE = Path(os.environ.get('CRAFTMAX_STATE', str(CACHE / 'fabric-server'))).resolve()
SERVER = STATE / 'fabric'
PROXY = STATE / 'proxy'
PINS = {
    'installer': ('https://maven.fabricmc.net/net/fabricmc/fabric-installer/1.1.2/fabric-installer-1.1.2.jar',
                  '61e035bf7bf70153e127440ce34de47c9036f0a2d0c65d1529454bd35ceefe4f'),
    'loader': ('https://maven.fabricmc.net/net/fabricmc/fabric-loader/0.20.1/fabric-loader-0.20.1.jar',
               'd0c5a082e07410aaff9de7ab196aa6b4236002870f9ba3ad5c1260fcce5110ad'),
    'api': ('https://maven.fabricmc.net/net/fabricmc/fabric-api/fabric-api/0.169.3+26.4/fabric-api-0.169.3+26.4.jar',
            '53b9c4db99453483854381d6147f1ae4865aed50c348a38c3108765e04cdf926'),
    'proxy': ('https://github.com/ViaVersion/ViaProxy/releases/download/v3.5.0/ViaProxy-3.5.0.jar',
              '41ca52f09358684ba4d32d91cf8e18ff336e0888085f3aac22f453eb17c27ce3'),
}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def download(name):
    url, expected = PINS[name]
    target = CACHE / 'fabric-downloads' / (expected + '.jar')
    target.parent.mkdir(parents=True, exist_ok=True)
    if not target.exists():
        # State locks do not cover downloads shared by other isolated fixtures.
        # Each writer owns its temporary inode; only verified content is published.
        fd, name = tempfile.mkstemp(dir=target.parent, prefix=expected + '.', suffix='.part')
        os.close(fd)
        part = Path(name)
        try:
            with urllib.request.urlopen(url, timeout=60) as response, part.open('wb') as out:
                shutil.copyfileobj(response, out)
            if digest(part) != expected:
                raise RuntimeError(f'checksum mismatch: {name}')
            part.replace(target)
        finally:
            part.unlink(missing_ok=True)
    if digest(target) != expected:
        raise RuntimeError(f'checksum mismatch in cache: {name}; remove {target}')
    return target


# Fabric installer 1.1.2 / Minecraft 26.4 / loader 0.20.1 output.
# Launcher ZIP timestamps are normalized before checking its reproducible pin.
FABRIC_FILES = {
    'server.jar': '1b7108022d738aa558ae4834cc361f9fc0082f63b9d4962f21b191866e62465d',
    'fabric-server-launch.jar': '66dfdc8ad130bf1314d9c033f2cf89ca3db2af95531fd1063749f0cf14f327e2',
    'libraries/net/fabricmc/fabric-loader/0.20.1/fabric-loader-0.20.1.jar': PINS['loader'][1],
    'libraries/net/fabricmc/sponge-mixin/0.17.5+mixin.0.8.7/sponge-mixin-0.17.5+mixin.0.8.7.jar':
        '03f0065023bfc3045d71bfb99872451d9ad5a0800a5a0dac34ab8c7d5c134f5d',
    'libraries/org/ow2/asm/asm/9.10.1/asm-9.10.1.jar':
        'ed825d10ab1399c8c0cb669e688cf0c8c82629b4c8399b58352b68e92ca10fcb',
    'libraries/org/ow2/asm/asm-analysis/9.10.1/asm-analysis-9.10.1.jar':
        'dede75a21306b65974ecd8f87114ff6970f09fb794157a4ca09ab25c888c2bfc',
    'libraries/org/ow2/asm/asm-commons/9.10.1/asm-commons-9.10.1.jar':
        '6d0abefb7cbf972ea16edb37ec14835372505063a45f976ab7ea889ed9497895',
    'libraries/org/ow2/asm/asm-tree/9.10.1/asm-tree-9.10.1.jar':
        '3dfb0d5b6a106cd40b5b250e39935fbf2f927f4477546a5369a3ac609cf0506b',
    'libraries/org/ow2/asm/asm-util/9.10.1/asm-util-9.10.1.jar':
        '1bb99d091fba2597dc6d51193e9bbcf0d8447e7ed96bd8f0198b18152f09655c',
}


def normalize_launcher(path):
    # The installer embeds wall-clock ZIP timestamps. Preserve every entry's
    # bytes, but use fixed metadata/order so the full JAR has a SHA256 pin.
    with zipfile.ZipFile(path) as source:
        entries = {name: source.read(name) for name in source.namelist()}
    with zipfile.ZipFile(path, 'w') as target:
        for name in sorted(entries):
            target.writestr(zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0)), entries[name])


def install_fabric(java):
    """Seed only verified immutable binaries; never cache worlds or config."""
    cache = CACHE / 'fabric-downloads'
    cache.mkdir(parents=True, exist_ok=True)
    # Shared by isolated RUNs; the state lock only protects one fixture.
    with (cache / '.install.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        cached = {rel: cache / (sha + '.jar') for rel, sha in FABRIC_FILES.items()}
        # Corruption is an error, not permission to silently repair/download.
        for rel, path in cached.items():
            if path.exists() and digest(path) != FABRIC_FILES[rel]:
                raise RuntimeError(f'checksum mismatch in cache: {rel}; remove {path}')
        if not all(path.is_file() for path in cached.values()):
            installer = download('installer')
            with tempfile.TemporaryDirectory(dir=cache, prefix='.fabric-install-') as tmp:
                stage = Path(tmp)
                # Reuse verified members of a partial cache as well; in
                # particular, a missing library must not re-fetch server.jar.
                for rel, path in cached.items():
                    if path.is_file():
                        target = stage / rel
                        target.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copyfile(path, target)
                with (STATE / 'install.log').open('wb') as log:
                    subprocess.run([java, '-jar', str(installer), 'server', '-mcversion', '26.4',
                                    '-loader', '0.20.1', '-downloadMinecraft'], cwd=stage,
                                   stdout=log, stderr=subprocess.STDOUT, check=True, timeout=180)
                normalize_launcher(stage / 'fabric-server-launch.jar')
                # Validate the entire graph before publishing any cache entries.
                for rel, sha in FABRIC_FILES.items():
                    if digest(stage / rel) != sha:
                        raise RuntimeError(f'installed Fabric checksum mismatch: {rel}')
                for rel, path in cached.items():
                    (stage / rel).replace(path)
        # Copy, do not hardlink: a fixture must not mutate the shared cache.
        for rel, path in cached.items():
            target = SERVER / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, target)


def listening(port):
    try:
        with socket.create_connection(('127.0.0.1', int(port)), timeout=.3):
            return True
    except OSError:
        return False


def alive(pid):
    try:
        os.kill(pid, 0)
        # A zombie cannot own ports and must not consume the shutdown budget.
        if sys.platform == 'darwin':
            status = subprocess.run(['ps', '-p', str(pid), '-o', 'stat='],
                                    capture_output=True, text=True, check=False)
            return status.returncode == 0 and bool(status.stdout.strip()) and not status.stdout.strip().startswith('Z')
        proc = Path(f'/proc/{pid}/stat')
        return not (proc.exists() and proc.read_text().split(')')[-1].split()[0] == 'Z')
    except ProcessLookupError:
        return False


def process(name):
    file = STATE / (name + '.pid')
    if not file.exists():
        return None
    record = json.loads(file.read_text())
    pid = record['pid']
    if not alive(pid):
        return None
    # A recycled PID must never authorize signalling someone else's process.
    if identity(pid) != record['identity']:
        raise RuntimeError(f'{name} PID custody lost; refusing to signal PID {pid}')
    return pid


def identity(pid):
    return subprocess.check_output(['ps', '-p', str(pid), '-o', 'lstart=', '-o', 'command='], text=True).strip()


def require_pidfds():
    # Darwin has no pidfds. This is a trusted-local fixture protected by the
    # state flock; use the existing process birth/command identity there.
    if sys.platform == 'darwin':
        return
    if not hasattr(os, 'pidfd_open') or not hasattr(signal, 'pidfd_send_signal'):
        raise RuntimeError('Linux pidfds or macOS required for local process custody')


def stop_darwin(name, pid):
    record = json.loads((STATE / (name + '.pid')).read_text())
    def owned():
        if not alive(pid):
            return False
        try:
            same = identity(pid) == record['identity']
        except subprocess.CalledProcessError:
            return False
        if not same:
            if not alive(pid):
                return False
            raise RuntimeError(f'{name} PID custody lost; retaining record')
        return True
    for sig, budget in [(signal.SIGTERM, 45), (signal.SIGKILL, 10)]:
        if not owned():
            return
        try:
            os.kill(pid, sig)
        except ProcessLookupError:
            return
        deadline = time.monotonic() + budget
        while time.monotonic() < deadline:
            if not owned():
                return
            time.sleep(.1)
    raise RuntimeError(f'{name} did not exit; retaining custody record and refusing wipe')


def stop():
    for name in ['proxy', 'fabric']:
        pid = process(name)
        if pid and sys.platform == 'darwin':
            stop_darwin(name, pid)
            (STATE / (name + '.pid')).unlink(missing_ok=True)
            continue
        if pid:
            require_pidfds()
            try:
                fd = os.pidfd_open(pid)
            except ProcessLookupError:
                fd = None
            if fd is not None:
                try:
                    # Acquire the stable handle BEFORE validating identity again:
                    # exit/PID reuse during this interval cannot authorize a signal.
                    exited = lambda timeout, handle=fd: bool(select.select([handle], [], [], timeout)[0])
                    if not exited(0):
                        record = json.loads((STATE / (name + '.pid')).read_text())
                        if identity(pid) != record['identity']:
                            raise RuntimeError(f'{name} PID custody lost; retaining record')
                        try:
                            signal.pidfd_send_signal(fd, signal.SIGTERM)
                        except ProcessLookupError:
                            pass
                        if not exited(45):
                            try:
                                signal.pidfd_send_signal(fd, signal.SIGKILL)
                            except ProcessLookupError:
                                pass
                            if not exited(10):
                                raise RuntimeError(f'{name} did not exit; retaining custody record and refusing wipe')
                finally:
                    os.close(fd)
        (STATE / (name + '.pid')).unlink(missing_ok=True)


def launch(name, command, cwd):
    with (STATE / (name + '.log')).open('wb') as log:
        child = subprocess.Popen(command, cwd=cwd, stdin=subprocess.DEVNULL,
                                 stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
    try:
        (STATE / (name + '.pid')).write_text(json.dumps({'pid': child.pid, 'identity': identity(child.pid)}))
    except BaseException:
        child.kill()
        child.wait(timeout=10)
        raise
    return child


def ports():
    values = {key: int(os.environ.get(key, default)) for key, default in
              [('MC_PORT', '25865'), ('FABRIC_MC_PORT', '25866'), ('RCON_PORT', '25875'), ('ADAPTER_PORT', '25880')]}
    if len(set(values.values())) != len(values) or any(not 1024 <= p <= 65535 for p in values.values()):
        raise RuntimeError('fixture ports must be distinct integers between 1024 and 65535')
    return values


# Java terrain seed selected for a plains/village exploration demo. Worldgen
# changes between Minecraft releases; snapshots are the reproducible scene option.
POPULATED_SEED = '8624896'


CREATIVE_AREA_MAX_CELLS = '625'


def area_max_cells_setting(creative):
    """Per-call clear/fill cap. Creative runs default to 625 cells so a 50x50 L7 clear
    needs ~4x fewer receipts than at 96 (it otherwise outlives the curriculum's observation
    timeout, #821); an explicit CRAFTMAX_AREA_MAX_CELLS always wins."""
    value = os.environ.get('CRAFTMAX_AREA_MAX_CELLS') or (CREATIVE_AREA_MAX_CELLS if creative else '96')
    if not re.fullmatch(r'[1-9][0-9]*', value) or not 1 <= int(value) <= 2000:
        raise RuntimeError('CRAFTMAX_AREA_MAX_CELLS must be an integer from 1 to 2000')
    return value


def world_properties():
    preset = os.environ.get('CRAFTMAX_WORLD_PRESET', 'flat')
    if preset not in ('flat', 'populated'):
        raise RuntimeError('CRAFTMAX_WORLD_PRESET must be flat or populated')
    snapshot = os.environ.get('CRAFTMAX_WORLD_SNAPSHOT')
    if snapshot or preset == 'populated':
        props = {'level-type': 'minecraft\\:normal', 'generate-structures': 'true'}
        # Existing level.dat owns the seed and spawn; do not supply a replacement.
        if not snapshot:
            seed = os.environ.get('CRAFTMAX_WORLD_SEED', POPULATED_SEED)
            if not re.fullmatch(r'-?[0-9]{1,19}', seed) or not -(2**63) <= int(seed) < 2**63:
                raise RuntimeError('CRAFTMAX_WORLD_SEED must be a signed 64-bit integer')
            props['level-seed'] = seed
        return props
    generator = json.dumps({'layers': [{'block': 'minecraft:bedrock', 'height': 1},
                                      {'block': 'minecraft:stone', 'height': 140}], 'biome': 'minecraft:plains'})
    return {'level-type': 'minecraft\\:flat', 'level-seed': 1,
            'generator-settings': generator, 'generate-structures': 'false'}


def import_world(source, destination):
    """Copy a stopped backup into a fresh world; never extract over live state."""
    source, destination = Path(source).expanduser().resolve(), Path(destination)
    if destination.exists() or destination.is_symlink():
        raise RuntimeError('snapshot requires a fresh world destination; use a new CRAFTMAX_STATE or wipe first')
    if source == destination.resolve() or source in destination.resolve().parents:
        raise RuntimeError('snapshot source must be outside the destination')
    destination.parent.mkdir(parents=True, exist_ok=True)
    # Validate/extract in private staging, then publish only a complete world.
    with tempfile.TemporaryDirectory(dir=destination.parent, prefix='.world-import-') as tmp:
        stage = Path(tmp)
        if source.is_dir():
            root = source
        elif source.is_file() and (source.name.endswith('.tar.gz') or source.name.endswith('.tar')):
            root = stage / 'archive'
            root.mkdir()
            with tarfile.open(source, 'r:*') as archive:
                members = archive.getmembers()
                for member in members:
                    path = Path(member.name)
                    if path.is_absolute() or '..' in path.parts or not (member.isfile() or member.isdir()):
                        raise RuntimeError('unsafe snapshot archive member: ' + member.name)
                # No links/devices and no traversal; do not restore backup ownership/modes.
                for member in members:
                    target = root / member.name
                    if member.isdir():
                        target.mkdir(parents=True, exist_ok=True)
                    else:
                        target.parent.mkdir(parents=True, exist_ok=True)
                        src = archive.extractfile(member)
                        assert src is not None  # validated regular file
                        with src, target.open('wb') as dst:
                            shutil.copyfileobj(src, dst)
            worlds = [p.parent for p in root.rglob('level.dat') if p.is_file()]
            if len(worlds) != 1:
                raise RuntimeError('snapshot archive must contain exactly one world level.dat')
            root = worlds[0]
        else:
            raise RuntimeError('snapshot must be a world directory or .tar/.tar.gz archive')
        if not (root / 'level.dat').is_file():
            raise RuntimeError('snapshot world must contain level.dat')
        # Reject symlinks and special files in directory snapshots too, rather than
        # following a link into unrelated source data or blocking on a FIFO.
        for path in (p for group in ([root], root.rglob('*')) for p in group):
            mode = path.lstat().st_mode
            if not (stat.S_ISREG(mode) or stat.S_ISDIR(mode)):
                raise RuntimeError('unsafe snapshot file: ' + str(path))
        copied = stage / 'world'
        shutil.copytree(root, copied, ignore=shutil.ignore_patterns('session.lock'))
        copied.rename(destination)


def up():
    def terminated(signum, frame):
        raise InterruptedError('fixture launch terminated')

    signal.signal(signal.SIGTERM, terminated)
    require_pidfds()
    if os.environ.get('BIND', '127.0.0.1') != '127.0.0.1':
        raise RuntimeError('Fabric fixture is offline-mode and loopback-only; BIND must be 127.0.0.1')
    profile = os.environ.get('CRAFTMAX_FABRIC_PROFILE', 'conformance')
    if profile not in ('conformance', 'creative-sandbox'):
        raise RuntimeError('invalid CRAFTMAX_FABRIC_PROFILE')
    creative = profile == 'creative-sandbox'
    terrain = world_properties()
    p = ports()
    if any(process(n) and alive(process(n)) for n in ['fabric', 'proxy']):
        raise RuntimeError('fixture already running (or partially running); use down before up')
    if any(listening(port) for port in p.values()):
        raise RuntimeError('fixture port already in use; choose isolated ports')
    jar = Path(os.environ.get('ADAPTER_JAR', str(ROOT / 'adapter/fabric/build/libs/craftmax-fabric-adapter.jar'))).resolve()
    if not jar.is_file() or not jar.with_name('craftmax-fabric-protection-fixture.jar').is_file():
        raise RuntimeError('build both adapter/fabric jars first: ./gradlew --no-daemon check test jar')
    java = os.environ.get('JAVA') or subprocess.check_output([str(ROOT / 'demo/jdk.sh'), '--major', '25'], text=True).strip()
    install_fabric(java)
    artifacts = {name: download(name) for name in ('api', 'proxy')}
    SERVER.mkdir(parents=True, exist_ok=True)
    PROXY.mkdir(parents=True, exist_ok=True)
    (SERVER / 'mods').mkdir(exist_ok=True)
    shutil.copyfile(artifacts['api'], SERVER / 'mods/fabric-api.jar')
    shutil.copyfile(jar, SERVER / 'mods/craftmax-fabric-adapter.jar')
    shutil.copyfile(jar.with_name('craftmax-fabric-protection-fixture.jar'),
                    SERVER / 'mods/craftmax-fabric-protection-fixture.jar')
    config = SERVER / 'config/craftmax'
    config.mkdir(parents=True, exist_ok=True)
    for name in ['rcon.secret', 'adapter.token']:
        path = STATE / name
        if not path.exists():
            path.write_text(secrets.token_hex(24))
        path.chmod(0o600)
    (SERVER / 'eula.txt').write_text('eula=true\n')
    if os.environ.get('CRAFTMAX_WORLD_SNAPSHOT'):
        import_world(os.environ['CRAFTMAX_WORLD_SNAPSHOT'], SERVER / 'world')
    props = {'server-ip': '127.0.0.1', 'server-port': p['FABRIC_MC_PORT'], 'online-mode': 'false',
             'white-list': 'false', 'enforce-whitelist': 'false', 'pause-when-empty-seconds': 0,
             'enable-rcon': 'true', 'rcon.port': p['RCON_PORT'], 'rcon.password': (STATE / 'rcon.secret').read_text(),
             'broadcast-rcon-to-ops': 'false', 'enforce-secure-profile': 'false', 'spawn-protection': 0,
             'view-distance': 8, 'simulation-distance': 6, 'difficulty': 'peaceful', 'gamemode': 'creative' if creative else 'survival',
             'pvp': 'false', 'max-players': 20, 'max-tick-time': -1, **terrain}
    properties = SERVER / 'server.properties'
    properties.write_text(''.join(f'{key}={value}\n' for key, value in props.items()))
    properties.chmod(0o600)
    # Use a relative token path: Java .properties escaping must not reinterpret
    # operator directory names containing backslashes or spaces.
    shutil.copyfile(STATE / 'adapter.token', config / 'token')
    (config / 'token').chmod(0o600)
    claims = 'false' if creative else 'true'
    helper = 'true' if creative else 'false'
    claim_radius = os.environ.get('CRAFTMAX_CLAIM_RADIUS', '64') if creative else '8'
    if not re.fullmatch(r'[0-9]+', claim_radius) or not 8 <= int(claim_radius) <= 4096:
        raise RuntimeError('CRAFTMAX_CLAIM_RADIUS must be an integer from 8 to 4096')
    away = os.environ.get('CRAFTMAX_AWAY_WORK', 'on' if creative else 'off')
    if away not in ('on', 'off'):
        raise ValueError('CRAFTMAX_AWAY_WORK must be on or off')
    away_default = str(away == 'on').lower()
    # Conformance keeps the single-helper default; the creative demo allows a small team. An explicit env value wins.
    max_helpers = os.environ.get('CRAFTMAX_MAX_HELPERS_PER_OWNER') or ('8' if creative else '1')
    if not re.fullmatch(r'[1-9][0-9]*', max_helpers):
        raise RuntimeError('CRAFTMAX_MAX_HELPERS_PER_OWNER must be a positive integer')
    flightdeck_spawn = str(os.environ.get('CRAFTMAX_DECK_SPAWN') == '1').lower()
    area_max_cells = area_max_cells_setting(creative)
    (config / 'adapter.properties').write_text(f'bind=127.0.0.1\nport={p["ADAPTER_PORT"]}\nserver-name=fabric-a\nauth=token\ntransport=ws\ntoken-file=token\nprofile={profile}\nclaim-radius={claim_radius}\nenforce-claims={claims}\ndemo-overlapping-claims={claims}\ncreative-helper={helper}\naway-work-default={away_default}\noptional-area-acts={helper}\nmax-helpers-per-owner={max_helpers}\nflightdeck-spawn={flightdeck_spawn}\narea-max-cells={area_max_cells}\n')
    (STATE / 'ports.json').write_text(json.dumps(p))
    try:
        server = launch('fabric', [java, '-Xms512M', '-Xmx' + os.environ.get('FABRIC_XMX', '2G'),
                                  '-jar', 'fabric-server-launch.jar', '--nogui'], SERVER)
        deadline = time.monotonic() + 180
        while time.monotonic() < deadline:
            if server.poll() is not None:
                raise RuntimeError('Fabric exited; see ' + str(STATE / 'fabric.log'))
            if all(listening(p[key]) for key in ['FABRIC_MC_PORT', 'RCON_PORT', 'ADAPTER_PORT']):
                break
            time.sleep(.5)
        else:
            raise RuntimeError('Fabric readiness timed out')
        # ViaProxy 3.4.14 compression and login callbacks raced while restoring
        # backend auto-read, occasionally stranding owners in CONFIGURATION.
        # This bridge is loopback-only: omit frontend compression, not checks/retries.
        proxy = launch('proxy', [java, '-Xms128M', '-Xmx512M', '-jar', str(artifacts['proxy']), 'cli',
                                '--bind-address', f'127.0.0.1:{p["MC_PORT"]}', '--backend-address', f'127.0.0.1:{p["FABRIC_MC_PORT"]}',
                                '--backend-version', '"26.4"', '--auth-method', 'NONE', '--frontend-online-mode', 'false',
                                '--chat-signing', 'false', '--compression-threshold=-1'], PROXY)
        deadline = time.monotonic() + 45
        while time.monotonic() < deadline:
            if proxy.poll() is not None:
                raise RuntimeError('ViaProxy exited; see ' + str(STATE / 'proxy.log'))
            if listening(p['MC_PORT']):
                print(f'up: Fabric 26.4 on 127.0.0.1:{p["FABRIC_MC_PORT"]}; test-owner proxy {p["MC_PORT"]}; state {STATE}')
                return
            time.sleep(.5)
        raise RuntimeError('ViaProxy readiness timed out')
    except BaseException:
        stop()
        raise


def main():
    os.umask(0o077)
    STATE.mkdir(parents=True, exist_ok=True)
    # One writer for installation, configuration, process records and world wipe.
    # Keep this fd alive until the command exits; children do not inherit it.
    with (STATE / '.fixture.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        run_command()


def run_command():
    marker = STATE / '.fabric-fixture'
    if not marker.exists():
        if SERVER.exists() or PROXY.exists():
            raise RuntimeError('unmarked fixture state; refusing to adopt or wipe existing directories')
        marker.write_text('craftmax disposable Fabric fixture v1\n')
    command = sys.argv[1] if len(sys.argv) == 2 else 'status' if len(sys.argv) == 1 else ''
    if command == 'up':
        up()
    elif command in ['down', 'wipe']:
        stop()
        if command == 'wipe':
            shutil.rmtree(SERVER, ignore_errors=True)
            shutil.rmtree(PROXY, ignore_errors=True)
        print('Fabric fixture stopped' + (' and wiped' if command == 'wipe' else ''))
    elif command in ['env', 'status']:
        p = json.loads((STATE / 'ports.json').read_text()) if (STATE / 'ports.json').exists() else ports()
        if command == 'status':
            for name in ['fabric', 'proxy']:
                pid = process(name)
                print(f'{name}: ' + ('running' if pid and alive(pid) else 'stopped'))
            for key, port in p.items():
                print(f'{key} {port}: ' + ('open' if listening(port) else 'closed'))
        else:
            if not (STATE / 'rcon.secret').exists():
                raise RuntimeError('run up first')
            # The companion slices clear parcels from this env var; keep it equal to the adapter's cap.
            props = SERVER / 'config/craftmax/adapter.properties'
            cap = next((l.split('=', 1)[1] for l in props.read_text().splitlines() if l.startswith('area-max-cells=')), None) if props.exists() else None
            exports = dict(p, **({'CRAFTMAX_AREA_MAX_CELLS': cap} if cap else {}), MC_HOST='127.0.0.1', RCON_PASSWORD=(STATE / 'rcon.secret').read_text(),
                           ADAPTER_TOKEN_FILE=str(STATE / 'adapter.token'), CRAFTMAX_STATE=str(STATE),
                           CRAFTMAX_SERVER_ADAPTER='fabric',
                           CRAFTMAX_ACTION_LOG=str(SERVER / 'config/craftmax/actions.jsonl'), CRAFTMAX_TRANSPORT='ws', ADAPTER_AUTH='token')
            print('export ' + ' '.join(f'{key}={shlex.quote(str(value))}' for key, value in exports.items()))
    else:
        raise RuntimeError('usage: fabric-server.sh up|down|wipe|env|status')


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(f'fabric-server.sh: {error}', file=sys.stderr)
        sys.exit(1)
