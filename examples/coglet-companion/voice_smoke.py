#!/usr/bin/env python3
"""Real companion JSONL -> coglet-llm -> loopback HTTP (no paid inference)."""
import json
import os
from pathlib import Path
import subprocess
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class VoiceRPC(unittest.TestCase):
    def test_native_voice(self):
        requests = []
        mode = {"cleaner": "ok"}

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                requests.append((self.path, self.headers.get("Authorization"), body))
                status = 200
                if self.path == "/token":
                    status = 503 if mode.get("token") == "failure" else 200
                    result = {"value": "ephemeral-test", "expires_at": int(time.time()) + 60}
                elif mode["cleaner"] == "failure":
                    status, result = 503, {}
                elif mode["cleaner"] == "invalid":
                    result = {"choices": [{"finish_reason": "stop", "message": {"content": "not JSON"}}]}
                else:
                    result = {"choices": [{"finish_reason": "stop", "message": {"content": json.dumps({"cleaned": "Build six oak blocks."})}}]}
                data = json.dumps(result).encode()
                self.send_response(status)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        endpoint = f"http://127.0.0.1:{server.server_port}"
        env = dict(os.environ, OPENAI_API_KEY="host-only-test", VOICE_CLEANER="on",
                   VOICE_CLEANER_ENDPOINT=endpoint + "/clean", VOICE_STT_TOKEN_ENDPOINT=endpoint + "/token",
                   VOICE_STT_LANGUAGE="en", VOICE_STT_REALTIME_MODEL="gpt-4o-transcribe",
                   VOICE_CLEANER_MODEL="gpt-4.1-nano", VOICE_CLEANER_TIMEOUT_MS="600")
        binary = os.environ.get("COGLET_BIN", str(Path(__file__).parent / "target/release/craftmax-coglet-companion"))
        process = subprocess.Popen([binary, "--voice"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                   stderr=subprocess.PIPE, text=True, env=env)
        context = {"app_name": "Minecraft", "active_goal": "private goal: build a castle",
                   "recent_turns": ["private history"], "entities": ["Pip", "Oak", "build a castle"],
                   "domain_terms": ["oak planks"]}

        def rpc(op, **args):
            process.stdin.write(json.dumps({"id": 1, "op": op, **args}) + "\n")
            process.stdin.flush()
            response = json.loads(process.stdout.readline())
            self.assertEqual(response["id"], 1)
            return response

        try:
            session = rpc("voice.realtime_session", context=context)
            self.assertTrue(session["ok"], session)
            result = session["result"]
            self.assertEqual(result["token"], "ephemeral-test")
            self.assertEqual(result["url"], "wss://api.openai.com/v1/realtime?intent=transcription")
            self.assertEqual(result["asr_prompt"], "Pip, Oak.")
            minted = requests[-1]
            self.assertEqual(minted[:2], ("/token", "Bearer host-only-test"))
            session_body = minted[2]["session"]
            self.assertEqual(session_body["type"], "transcription")
            self.assertEqual(session_body, result["session_update"]["session"])
            audio = session_body["audio"]["input"]
            self.assertEqual(audio["turn_detection"], {"type": "server_vad"})
            self.assertEqual(audio["transcription"]["model"], "gpt-4o-transcribe")
            self.assertEqual(audio["transcription"]["language"], "en")
            self.assertNotIn("private", json.dumps(minted[2]))

            mode["token"] = "failure"
            before = len(requests)
            refused = rpc("voice.realtime_session", context=context)
            self.assertTrue(refused["ok"])
            self.assertTrue(refused["result"]["unavailable"])
            self.assertEqual(refused["result"]["asr_prompt"], "Pip, Oak.")
            self.assertNotIn("token", refused["result"])
            self.assertEqual(len(requests), before + 1)

            raw = "um build five actually six oak blocks"
            cleaned = rpc("voice.clean_transcript", raw=raw, context=context)
            self.assertTrue(cleaned["ok"], cleaned)
            self.assertEqual(cleaned["result"]["cleaned"], "Build six oak blocks.")
            self.assertFalse(cleaned["result"]["fallback"])
            self.assertEqual(requests[-1][1], "Bearer host-only-test")
            user = json.loads(requests[-1][2]["messages"][1]["content"])
            self.assertEqual(user["raw"], raw)
            self.assertEqual(json.loads(user["context"])["active_goal"], context["active_goal"])
            for failure in ("failure", "invalid"):
                mode["cleaner"] = failure
                before = len(requests)
                result = rpc("voice.clean_transcript", raw=raw, context=context)["result"]
                self.assertEqual(result["cleaned"], raw)
                self.assertTrue(result["fallback"])
                self.assertEqual(len(requests), before + 1, "provider failure must not retry")
            self.assertFalse(rpc("reopen")["ok"], "voice-only process cannot boot guests")
            self.assertFalse(rpc("voice.clean_transcript", raw=raw, context={"unknown": 1})["ok"])
            process.stdin.close()
            self.assertEqual(process.wait(timeout=5), 0)
            self.assertNotIn("host-only-test", process.stderr.read())
        finally:
            if process.poll() is None:
                process.terminate()
                process.wait(timeout=5)
            process.stdout.close()
            process.stderr.close()
            server.shutdown()
            server.server_close()
            thread.join()


if __name__ == "__main__":
    unittest.main()
