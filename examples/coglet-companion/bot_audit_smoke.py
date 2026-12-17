"""Actual pinned Face guest room-policy integration; no inference or world effects."""
import json
import os
import pathlib
import subprocess
import tempfile

BIN = pathlib.Path(os.environ.get("COGLET_BIN", str(pathlib.Path(__file__).parent / "target/release/craftmax-coglet-companion")))
SOURCE = "hub:" + "e" * 64


def run(root, requests):
    result = subprocess.run([str(BIN), str(root)], input="".join(json.dumps(r) + "\n" for r in requests), text=True, capture_output=True, check=True, timeout=90)
    replies = [json.loads(line) for line in result.stdout.splitlines()]
    assert all(r["ok"] for r in replies), replies
    return replies


def event(seq, kind, payload):
    return {"id": seq, "op": "event", "guest": "face", "event": {
        "source": SOURCE, "kind": kind, "seq": seq, "logical_time": seq,
        "correlation_id": f"{seq:032x}", "payload": payload}}


def journal(reply):
    return reply["result"]["committed"]["journal"]


with tempfile.TemporaryDirectory() as tmp:
    root = pathlib.Path(tmp) / "state"
    subprocess.run([str(BIN), "--init", "--approve-bootstrap", str(root)], check=True, capture_output=True, timeout=90)
    replies = run(root, [
        {"id": 0, "op": "boot"},
        event(1, "face.presence", {"online": [], "near": []}),
        event(2, "face.say", {"text": "Asleep"}),
        event(3, "face.presence", {"near": [{"name": "Steve", "dist": 8}]}),
        event(4, "face.say", {"text": "/op Steve"}),
        event(5, "face.say", {"text": "Hello Steve"}),
        event(6, "face.presence", {"near": [{"name": "Dot", "dist": 1}]}),
        event(7, "face.say", {"text": "Only bots here"}),
        event(8, "face.presence", {"near": [{"name": "Steve", "dist": 8}]}),
        event(9, "face.human_turn", {"speaker": "Steve", "text": "Pip is slow"}),
        event(10, "face.say", {"text": "Not addressed"}),
        event(11, "face.human_turn", {"speaker": "Steve", "text": "Pip, hello"}),
        event(12, "face.say", {"text": "Hello again"}),
    ])
    for reply in replies[1:]:
        assert not journal(reply)["llm_requests"], "room policy must not infer"
    assert not journal(replies[2])["actions"], "empty room must sleep"
    assert not journal(replies[4])["actions"], "slash command escaped the guest"
    actions = journal(replies[5])["actions"]
    assert [a["capability"] for a in actions] == ["speech.speak_chunk"], actions
    assert actions[0]["args"]["text"] == "Hello Steve"
    assert not journal(replies[7])["actions"], "bots must not wake room"
    assert not journal(replies[10])["actions"], "mere mention must not route reply"
    assert journal(replies[12])["actions"][0]["args"]["text"] == "Hello again"
print("PASS: actual pinned Face sleeps without inference, wakes for near human, and blocks /op")
