#!/usr/bin/env node
// Opt-in only; terminate TLS at the host's reverse proxy. Never log credentials.
import {readFile} from 'node:fs/promises';
import {createVoiceSidecar,durableStore,providerSTT} from './sidecar.mjs';
const token=(await readFile(process.env.VOICE_ADAPTER_TOKEN_FILE,'utf8')).trim();
const app=await createVoiceSidecar({
  origins:(process.env.VOICE_ORIGINS??'').split(',').filter(Boolean),adapterToken:token,
  persist:durableStore(process.env.VOICE_STATE_DIR??'./voice-state'),
  transcribe:providerSTT({key:process.env.OPENAI_API_KEY,endpoint:process.env.VOICE_STT_ENDPOINT,model:process.env.VOICE_STT_MODEL,language:process.env.VOICE_STT_LANGUAGE})
});
app.server.listen(Number(process.env.VOICE_PORT??8787),'127.0.0.1');
for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>app.close().then(()=>process.exit(0)));
