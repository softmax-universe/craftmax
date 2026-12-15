"""Bounded real guest execution/reopen smoke; no provider or body dispatch."""
import json
import os
import pathlib
import subprocess
import tempfile

BIN = pathlib.Path(os.environ.get("COGLET_BIN", str(pathlib.Path(__file__).parent / "target/release/craftmax-coglet-companion")))
with tempfile.TemporaryDirectory() as tmp:
    root = pathlib.Path(tmp) / "state"
    subprocess.run([str(BIN), "--init", "--approve-bootstrap", str(root)], check=True, capture_output=True, timeout=60)
    assert all((root / "guests" / f"{name}.wal").is_file() for name in ["fast", "slow"])
    assert all(list((root / "guests" / f"{name}-receiver" / "wal").glob("*/state.wal")) for name in ["face", "memory"])
    def session(requests):
        result = subprocess.run([str(BIN), str(root)], input="".join(json.dumps(r)+"\n" for r in requests), text=True, capture_output=True, check=True, timeout=60)
        return [json.loads(line) for line in result.stdout.splitlines()]
    # Unknown user requests now use the asynchronous concierge. Exercise the
    # deterministic observation-to-Slow route without requiring an LLM provider.
    event = {"source":"surface:"+"a"*64,"kind":"world.observation","seq":1,"logical_time":1,"payload":{"state":{"position":0}},"correlation_id":"1"*32}
    request = {"id":2,"op":"event","guest":"fast","event":event}
    first = session([{"id":1,"op":"boot"},request])
    assert all(r["ok"] for r in first), first
    journal = first[1]["result"]["committed"]["journal"]
    assert journal["status"] == "committed" and journal["usage"]["compute"] > 0
    assert [a["capability"] for a in journal["actions"]] == ["slow.route"]
    second = session([{"id":3,"op":"boot"},request])
    assert second[1]["ok"], second[1].get("error")
    assert second[1]["result"]["committed"]["journal"]["actions"] == [], "reopen lost replay fence"
    def event_request(guest, kind, payload, seq):
        return {"id":seq,"op":"event","guest":guest,"event":{"source":"hub:"+"e"*64,"kind":kind,"seq":seq,"logical_time":seq,"payload":payload,"correlation_id":f"{seq:032x}"}}
    slow = event_request("slow", "slow.intent", {"request":"request-1","reconciliation":"replace","mission":"mission-1","intent":"advance","total":1,"unit":"steps","phase":"moving","evidence":"changed","tasks":[{"id":"task-1","skill":"advance"}]}, 2)
    third = session([{"id":0,"op":"boot"},slow])
    assert all(r["ok"] for r in third), third
    actions = third[1]["result"]["committed"]["journal"]["actions"]
    assert [a["capability"] for a in actions] == ["intent.report", "slow.start"], actions
    fourth = session([{"id":0,"op":"boot"},slow])
    assert all(r["ok"] for r in fourth), fourth
    assert fourth[1]["result"]["committed"]["journal"]["actions"] == [], "Slow replay fence lost"
    # Every guest event refusal closes the session, including validation before
    # DeviceHandler admission. A subsequent valid event requires explicit reopen.
    for invalid in [
        event_request("product", "body.not_dispatched", {"action_id": "3" * 32}, 3),
        event_request("face", "runtime.inbox", {}, 3),
        event_request("face", "face.say", {"text": "must not speak"}, 4),
        event_request("memory", "face.say", {"text": "wrong guest"}, 5),
    ]:
        if invalid["event"]["kind"] == "face.say" and invalid["guest"] == "face":
            invalid["event"]["source"] = "hub:" + "0" * 64
        valid = event_request("face", "face.say", {"text": "explicitly reopened"}, 6)
        denied = session([{"id":0,"op":"boot"}, invalid, valid,
                          {"id":7,"op":"reopen"}, valid])
        assert denied[0]["ok"] and not denied[1]["ok"], denied
        if invalid["guest"] == "product":
            assert denied[1]["error"] == "event source differs from pinned upstream binding", denied
        assert not denied[2]["ok"] and denied[2]["error"] == "not booted", denied
        assert denied[3]["ok"] and denied[4]["ok"], denied
    print("PASS: five actual guests initialized; Fast route and Slow intent/start; process reopen retained both replay fences; inbox source/kind/reserved-event refusals latch closed; no body dispatch")
