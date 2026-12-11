// The Controller owns persistence and enforces scope. The Deck only reads it;
// credentials and the private bootstrap remain ephemeral on every launch.
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function workspaceIdentity(directory, controllerName = 'controller') {
  if (typeof controllerName !== 'string' || controllerName.split('/').length > 2 ||
      !controllerName.split('/').every(part => /^\w[\w.-]*$/.test(part))) {
    throw Error('Invalid Controller name; refusing a new scope');
  }
  const data = join(directory, 'data');
  const path = join(data, controllerName, 'relay.sqlite');
  if (!existsSync(path)) {
    if (existsSync(data) && readdirSync(data).length) {
      throw Error('Existing workspace has no relay custody identity; refusing a new scope');
    }
    return randomUUID();
  }
  let db;
  try {
    db = new DatabaseSync(path, { readOnly: true });
    const scopes = db.prepare('SELECT workspace FROM scope').all();
    if (scopes.length !== 1 || typeof scopes[0].workspace !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(scopes[0].workspace)) {
      throw Error('Ambiguous or invalid relay custody identity');
    }
    return scopes[0].workspace;
  } catch (cause) {
    throw Error('Cannot read one valid relay custody identity; refusing a new scope', { cause });
  } finally {
    db?.close();
  }
}
