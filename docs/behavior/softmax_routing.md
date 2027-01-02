# Softmax.app routing

Kind: normative

- **softmax.ptt-right-option** `craftmax-ptt` yields Right Option only while Softmax.app is running and either the runtime reports a present Face or a process accepts connections on the Hub socket; otherwise, including when only a leftover socket file exists, it keeps capturing. `V` never yields. Witness: examples/macos-ptt/test/native.test.mjs (macOS only)
- **softmax.ptt-face-presence** The PTT companion passes the runtime's Face presence changes to the native driver, with or without TTS, and reports the Face absent when the runtime stream is lost. With TTS off, that loss does not discard an active voice turn. Witness: examples/macos-ptt/test/reconnect.test.mjs
- **softmax.demo-hub-or-pairing** The interactive demo launcher uses a Hub that accepts connections even if a device ID is set. If a configured Hub is not listening, it says so and pairs directly when `SOFTMAX_DEVICE_ID` is set, or waits for the Hub otherwise. Witness: scripts/demo-coglet.test.mjs
