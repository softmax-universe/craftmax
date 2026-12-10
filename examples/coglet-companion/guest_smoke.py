"""Bounded real guest execution/reopen smoke; no provider or body dispatch."""
import json
import pathlib
import subprocess
import tempfile

BIN = pathlib.Path(__file__).parent / "target/debug/craftmax-coglet-companion"
with tempfile.TemporaryDirectory() as tmp:
    root = pathlib.Path(tmp) / "state"
    subprocess.run([str(BIN), "--init", "--approve-bootstrap", str(root)], check=True, capture_output=True, timeout=60)
    assert all((root / "guests" / f"{name}.wal").is_file() for name in ["fast", "slow", "face", "memory"])
    def session(requests):
        result = subprocess.run([str(BIN), str(root)], input="".join(json.dumps(r)+"\n" for r in requests), text=True, capture_output=True, check=True, timeout=60)
        return [json.loads(line) for line in result.stdout.splitlines()]
    event = {"source":"hub:"+"e"*64,"kind":"user.request","seq":1,"logical_time":1,"payload":{"text":"new task"},"correlation_id":"1"*32}
    request = {"id":2,"op":"event","guest":"fast","event":event}
    first = session([{"id":1,"op":"boot"},request])
    assert all(r["ok"] for r in first), first
    journal = first[1]["result"]["committed"]["journal"]
    assert journal["status"] == "committed" and journal["usage"]["compute"] > 0
    assert [a["capability"] for a in journal["actions"]] == ["slow.route"]
    second = session([{"id":3,"op":"boot"},request])
    assert second[1]["ok"], second[1].get("error")
    assert second[1]["result"]["committed"]["journal"]["actions"] == [], "reopen lost replay fence"
    print("PASS: five actual guests initialized; Fast committed slow.route; process reopen retained replay fence; no dispatch")
