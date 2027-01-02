#!/usr/bin/env python3
"""Exercise quickstart's allowlisted adapter layout, not a Docker/Paper claim.

Requires the Node, Java 25 and Gradle build dependencies (and a warm Gradle cache).
Builds a real shaded jar and initializes its palette class. No live inference.
"""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
PALETTE = 'minds/core/build-palette.json'


def run(*args, cwd, **kwargs):
    subprocess.run(args, cwd=cwd, check=True, **kwargs)


def main():
    # The same context model the offline driver tests use, over tracked files.
    files = json.loads(subprocess.check_output([
        'node', '--input-type=module', '-e',
        "import {admitter, tracked} from './driver/test-support/quickstart-context.mjs';"
        'console.log(JSON.stringify(tracked().filter(admitter())));'], cwd=ROOT))
    dockerfile = (ROOT / 'demo/quickstart.Dockerfile').read_text().split('FROM node:')[0]
    assert f'COPY {PALETTE} {PALETTE}' in dockerfile
    with tempfile.TemporaryDirectory(prefix='palette-packaging-', dir=os.environ.get('TMPDIR')) as tmp:
        stage = Path(tmp)
        for name in files:
            if not (name.startswith(('adapter/', 'spec/v0.1/')) or name == PALETTE):
                continue
            source = ROOT / name
            if source.is_file():
                target = stage / name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source, target)
        run('bash', 'gradlew', '--offline', '--no-daemon', '--max-workers=2',
            'clean', 'jar', '-x', 'test', cwd=stage / 'adapter')
        jar = stage / 'adapter/build/libs/craftmax-adapter.jar'
        with zipfile.ZipFile(jar) as archive:
            assert archive.read('build-palette.json') == (ROOT / PALETTE).read_bytes()
            assert 'com/softmax/craftmax/adapter/paper/BuildPalette.class' in archive.namelist()
        # Paper's API and its dependencies are provided by the server, not shaded.
        cache = Path(os.environ.get('GRADLE_USER_HOME', str(Path.home() / '.gradle')))
        deps = sorted((cache / 'caches/modules-2/files-2.1').rglob('*.jar'))
        cp = os.pathsep.join(map(str, [jar, *deps]))
        (stage / 'Probe.java').write_text('''public class Probe {
  public static void main(String[] args) throws Exception {
    Class<?> c = Class.forName("com.softmax.craftmax.adapter.paper.BuildPalette");
    var f = c.getDeclaredField("BLOCKS"); f.setAccessible(true);
    int actual = ((java.util.Set<?>) f.get(null)).size();
    if (actual != Integer.parseInt(args[0])) throw new AssertionError(actual);
    System.out.println("Packaged palette initialized: " + actual + " blocks");
  }
}
''')
        java = str(Path(os.environ['JAVA_HOME']) / 'bin/java')
        count = len(json.loads((ROOT / PALETTE).read_text())['blocks'])
        run(java, '--class-path', cp, str(stage / 'Probe.java'), str(count), cwd=stage)


if __name__ == '__main__':
    main()
