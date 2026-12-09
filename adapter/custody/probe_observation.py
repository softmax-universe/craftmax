#!/usr/bin/env python3
"""Exercise the TEST-only native probe reporter, without running Paper."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
MODULE = ROOT / "adapter/custody"


def main():
    home = os.environ.get("JAVA_HOME")
    java = str(Path(home) / "bin/java") if home else shutil.which("java")
    javac = str(Path(home) / "bin/javac") if home else shutil.which("javac")
    if not java or not javac:
        raise RuntimeError('Java 21 required: export JAVA_HOME="$(demo/jdk.sh home)"')
    subprocess.run([str(ROOT / "adapter/gradlew"), "-p", str(MODULE),
                    "--no-daemon", "--max-workers=2", "nativeProbeJar"], cwd=ROOT, check=True)
    jars = [MODULE / "build/libs/craftmax-custody-monitor.jar",
            MODULE / "build/libs/craftmax-custody-native-probe.jar"]
    scratch = Path(os.environ.get("TMPDIR", str(MODULE / "build/tmp/probe-check")))
    scratch.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="custody-observation-", dir=scratch) as directory:
        classpath = os.pathsep.join(map(str, [*jars, directory]))
        checks = ("ProbeObservationCheck", "ProbeCommitCheck")
        sources = [MODULE / f"src/probeChecks/java/com/softmax/craftmax/custody/{check}.java" for check in checks]
        subprocess.run([javac, "--release", "21", "-cp", classpath, "-d", directory, *map(str, sources)],
                       cwd=ROOT, check=True, timeout=30)
        for check in checks:
            subprocess.run([java, "--add-opens=java.base/java.util=ALL-UNNAMED", "-cp", classpath,
                            f"com.softmax.craftmax.custody.{check}"],
                           cwd=ROOT, check=True, timeout=15)


if __name__ == "__main__":
    main()
