// Host-owned model choices. Provider credentials/endpoints never enter the UI.
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { nativeModelPortFromConfig } from './native-product.mjs';
export const MODEL_ROLES = ['fast', 'slow', 'face', 'factory'];
export async function nativeModels({ env, directory, modelPort, createPort = nativeModelPortFromConfig }) {
  const fallback = env.LLM_MODEL ?? env.OPENAI_MODEL;
  const defaults = Object.fromEntries(MODEL_ROLES.map(role => [role, env[`CRAFTMAX_${role.toUpperCase()}_MODEL`] ?? fallback ?? 'host configured']));
  const choices = [...new Set((env.CRAFTMAX_MODELS ?? Object.values(defaults).join(',')).split(',').map(s => s.trim()).filter(Boolean))];
  if (!choices.length || choices.length > 64 || choices.some(s => s.length > 200)) throw Error('Invalid model catalog');
  const file = join(directory, 'models.json');
  let selected = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : defaults;
  function validate(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== MODEL_ROLES.length ||
      MODEL_ROLES.some(role => !choices.includes(value[role]))) throw Error('Select one configured model for each role');
    return Object.fromEntries(MODEL_ROLES.map(role => [role, value[role]]));
  }
  selected = validate(selected);
  const ports = new Map();
  async function port(model) {
    if (modelPort) return modelPort;
    if (!ports.has(model)) ports.set(model, await createPort({ env: { ...env, LLM_MODEL: model } }));
    return ports.get(model);
  }
  await port(selected.slow); // Fail launch on missing live credentials, never canned fallback.
  const snapshot = () => ({ choices: [...choices], selected: { ...selected },
    active: ['slow'], note: 'Slow plans Minecraft actions. Fast, Face and Factory are native deterministic guests; their model choices are retained for model-capable calls.' });
  return {
    snapshot,
    async update(value) {
      const next = validate(value);
      await port(next.slow);
      const temporary = file + '.tmp';
      writeFileSync(temporary, JSON.stringify(next) + '\n', { mode: 0o600 });
      renameSync(temporary, file); selected = next;
      return snapshot();
    },
    dispatch: async (message, options) => {
      // Pin the selected model at dispatch; settings never re-route an in-flight reply.
      const target = await port(selected.slow);
      return target.dispatch(message, options);
    },
  };
}
