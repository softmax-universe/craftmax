import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function restoreNativeConversation(sidecar, directory, { body, owner, adapter }) {
  if ((body !== undefined && !/^h_[0-9A-Za-z_-]{1,70}$/.test(body)) || !/^p_[0-9A-Za-z_-]{1,70}$/.test(owner))
    throw Error('Invalid native body/owner identity');
  const file = join(directory, 'conversation.json');
  const scope = { body: body ?? null, owner, adapter };
  let source;
  try { source = readFileSync(file, 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const record = source === undefined
    ? { version: 1, scope, thread: randomUUID(), messages: [] }
    : JSON.parse(source);
  if (record?.version !== 1 || !record.scope ||
      Object.keys(scope).some(key => record.scope[key] !== scope[key]))
    throw Error('Native conversation scope mismatch');
  const { thread, messages } = record;
  if (typeof thread !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(thread) ||
      !Array.isArray(messages) || messages.length > sidecar.limit ||
      messages.some(message => !message || message.thread !== thread ||
        !['user', 'cogent'].includes(message.role) || typeof message.id !== 'string' ||
        typeof message.text !== 'string' || typeof message.body !== 'string' ||
        !/^h_[0-9A-Za-z_-]{1,70}$/.test(message.body) || !Number.isSafeInteger(message.at)))
    throw Error('Invalid native conversation history');

  function persistChat(messages) {
    const temporary = file + '.' + randomUUID() + '.tmp';
    try {
      writeFileSync(temporary, JSON.stringify({ version: 1, scope, thread, messages }) + '\n',
        { flag: 'wx', mode: 0o600 });
      renameSync(temporary, file);
    } finally {
      try { unlinkSync(temporary); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
  }
  if (source === undefined) persistChat(messages);
  sidecar.pinThread(thread);
  sidecar.view.chat = messages.slice(-Math.min(100, sidecar.limit));
  sidecar.persistChat = persistChat;
}
