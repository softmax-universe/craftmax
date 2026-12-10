#!/usr/bin/env python3
"""Exercise real pinned Factory Wasm and DB/WAL; no fixture/fake engines."""
import argparse
import json
import os
from pathlib import Path
import selectors
import subprocess
import tempfile


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--binary", default="target/debug/craftmax-coglet-companion")
    args = parser.parse_args()
    binary = str(Path(args.binary).resolve())
    with tempfile.TemporaryDirectory(prefix="factory-companion-", dir=os.environ.get("TMPDIR")) as tmp:
        root = Path(tmp) / "state"
        init = subprocess.run([binary, "--init", "--approve-bootstrap", str(root)], capture_output=True, text=True, timeout=120)
        assert init.returncode == 0, init.stderr
        initialized = json.loads(init.stdout)
        assert initialized["initial_step"] == "committed", initialized
        # Reinitializing is never a reset/adoption path.
        again = subprocess.run([binary, "--init", "--approve-bootstrap", str(root)], capture_output=True, text=True, timeout=30)
        assert again.returncode != 0 and not again.stdout
        initial_wal = (root / "runtime.wal").read_bytes()
        ticket = "f1" * 16
        submit = {"op": "submit", "request": {"target": initialized["owner"], "base": "a" * 64,
                  "goal": "real native Factory persistence smoke", "expires_at": 1000}}
        processes = []
        counter = 0

        def start():
            proc = subprocess.Popen([binary, str(root)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, bufsize=1)
            processes.append(proc)
            return proc

        def request(proc, op, **fields):
            nonlocal counter
            counter += 1
            proc.stdin.write(json.dumps({"id": counter, "op": op, **fields}) + "\n")
            proc.stdin.flush()
            with selectors.DefaultSelector() as selector:
                selector.register(proc.stdout, selectors.EVENT_READ)
                assert selector.select(90), "native companion response timeout"
            line = proc.stdout.readline()
            assert line, f"native companion exited: {proc.poll()}"
            result = json.loads(line)
            assert result["id"] == counter, result
            return result

        def command(proc, value, expected):
            response = request(proc, "command", ticket=ticket, command=value)
            assert response["ok"], response
            assert response["result"]["state"] == expected, response
            return response["result"]

        try:
            proc = start()
            assert not request(proc, "command", ticket=ticket, command={"op": "result"})["ok"]
            assert request(proc, "boot")["ok"]
            first = command(proc, submit, "queued")
            assert command(proc, submit, "queued") == first  # original receipt, not a renewed request
            assert not request(proc, "boot")["ok"]
            command(proc, {"op": "building"}, "building")
            assert request(proc, "reopen")["ok"]
            current = command(proc, {"op": "result"}, "building")
            assert current["completion"] is None  # admission is not fabricated completion
            assert not request(proc, "command", ticket="malformed", command={"op": "result"})["ok"]
            assert not request(proc, "command", ticket=ticket, command={"op": "result"})["ok"]  # latched closed
            assert request(proc, "reopen")["ok"]
            assert command(proc, {"op": "result"}, "building") == current
            assert not request(proc, "boot", untrusted_authority=True)["ok"]
            # Commit reply observed; physical process death must retain that exact state.
            proc.kill()
            proc.wait(timeout=10)
            proc = start()
            assert request(proc, "boot")["ok"]
            assert command(proc, {"op": "result"}, "building") == current
            command(proc, {"op": "trial"}, "gate_running")
            assert request(proc, "reopen")["ok"]
            command(proc, {"op": "result"}, "gate_running")
            assert proc.stdin is not None and proc.stderr is not None
            proc.stdin.close()
            assert proc.wait(timeout=10) == 0
            assert not proc.stderr.read()
            # A missing WAL and a valid older prefix must not recreate/reset history.
            wal_path = root / "runtime.wal"
            current_wal = wal_path.read_bytes()
            for damaged_wal in (None, initial_wal):
                if damaged_wal is None:
                    wal_path.unlink()
                else:
                    wal_path.write_bytes(damaged_wal)
                proc = start()
                denied = request(proc, "boot")
                assert not denied["ok"], denied
                assert not request(proc, "command", ticket=ticket, command=submit)["ok"]
                proc.stdin.close()
                assert proc.wait(timeout=10) == 0
                if damaged_wal is None:
                    assert not wal_path.exists(), "restart recreated a missing WAL"
                wal_path.write_bytes(current_wal)
            proc = start()
            assert request(proc, "boot")["ok"]
            command(proc, {"op": "result"}, "gate_running")
            proc.stdin.close()
            assert proc.wait(timeout=10) == 0
            # Corrupted source/code configuration cannot be adopted on restart.
            config_path = root / "deployment.json"
            config = json.loads(config_path.read_text())
            config["grants"].append("factory.work")
            config_path.write_text(json.dumps(config))
            proc = start()
            assert not request(proc, "boot")["ok"]
            proc.stdin.close()
            assert proc.wait(timeout=10) == 0
            # Framing is bounded before unbounded line allocation/JSON parsing.
            oversized = subprocess.run([binary, str(root)], input="x" * 32769 + "\n", text=True, capture_output=True, timeout=30)
            assert oversized.returncode != 0 and not oversized.stdout
            assert "32768" in oversized.stderr
            print(json.dumps({"ok": True, "revision": initialized["revision"], "initial_step": "committed",
                              "states": ["queued", "building", "gate_running"], "reopen": True,
                              "process_kill_recovery": True, "fail_closed": True, "requests": counter}))
        finally:
            for proc in processes:
                if proc.poll() is None:
                    proc.kill()
                    proc.wait(timeout=10)
                for pipe in (proc.stdin, proc.stdout, proc.stderr):
                    if pipe and not pipe.closed:
                        pipe.close()


if __name__ == "__main__":
    main()
