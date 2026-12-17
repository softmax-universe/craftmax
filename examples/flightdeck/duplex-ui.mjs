// Daemon Flightdeck voice I/O. Browser ASR supplies final text; no model sessions,
// prewarm, tool calls, intent routing or task cancellation on speech barge-in.
export function mountDaemonVoice({ window, display, onTranscript, onCapture = () => {} }) {
  let current, epoch = 0, enabled = false;
  const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
  function cancel() {
    enabled = false; epoch++; const r = current; current = undefined;
    r?.abort(); window.speechSynthesis?.cancel(); display('Voice off');
  }
  function start(continuous = false) {
    cancel();
    if (!Recognition) { display('Browser speech recognition unavailable. Use text chat or a daemon voice client.'); return; }
    enabled = true;
    const ticket = epoch, recognition = new Recognition(); current = recognition;
    recognition.continuous = continuous; recognition.interimResults = true;
    recognition.onresult = event => {
      if (ticket !== epoch) return;
      for (let index = event.resultIndex; index < event.results.length; index++) {
        const result = event.results[index], text = result[0]?.transcript;
        if (typeof text !== 'string') continue;
        if (result.isFinal) { display('Sending final transcript to daemon…'); void onTranscript(text); }
        else display('Listening: ' + text);
      }
    };
    recognition.onspeechstart = () => {
      if (ticket !== epoch || current !== recognition) return;
      window.speechSynthesis?.cancel();
      void onCapture();
    };
    recognition.onerror = () => { if (ticket === epoch) { current = undefined; display('Voice failed; no automatic restart or replay.'); } };
    recognition.onend = () => { if (ticket === epoch) { current = undefined; display('Voice ended'); } };
    try { recognition.start(); void onCapture(); display(continuous ? 'Continuous voice listening' : 'Listening · release to finish'); }
    catch { current = undefined; display('Microphone unavailable'); }
  }
  return { start, cancel, stop() { current?.stop(); }, reply(message) {
    // Local speech output reads only daemon speech actions, never plans a reply.
    if (enabled && window.speechSynthesis && window.SpeechSynthesisUtterance)
      window.speechSynthesis.speak(new window.SpeechSynthesisUtterance(message.text));
  } };
}
