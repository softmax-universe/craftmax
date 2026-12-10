import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { refreshDependencies, prepareWorkspace } from './launch-setup.mjs';
import { modelFiles } from './preflight.mjs';

let workspace;
try {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 24 || (major === 24 && minor < 12)) throw Error('Command Deck requires Node >=24.12');
  for (const key of ['AIDE2_HARNESS_V4', 'ADAPTER_TOKEN_FILE', 'CRAFTMAX_BODY', 'CRAFTMAX_OWNER']) {
    if (!process.env[key]) throw Error(`${key} required`);
  }
  // Validate private model files before installs or workspace creation.
  modelFiles({
    AIDE_SPEAKER_MODEL_CONFIG: process.env.AIDE_SPEAKER_MODEL_CONFIG || process.env.AIDE_MODEL_CONFIG,
    AIDE_BUILDER_MODEL_CONFIG: process.env.AIDE_BUILDER_MODEL_CONFIG || process.env.AIDE_MODEL_CONFIG,
  });
  refreshDependencies(fileURLToPath(new URL('../../', import.meta.url)));
  workspace = await prepareWorkspace(process.env);
  const child = spawn(process.execPath, [fileURLToPath(new URL('./run.mjs', import.meta.url))], { env: workspace.env, stdio: 'inherit' });
  const forward = signal => child.kill(signal);
  const interrupt = () => forward('SIGINT'), terminate = () => forward('SIGTERM');
  process.on('SIGINT', interrupt); process.on('SIGTERM', terminate);
  try {
    const { code, signal } = await new Promise((resolve, reject) => {
      child.once('error', reject); child.once('exit', (code, signal) => resolve({ code, signal }));
    });
    process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 143);
  } finally {
    process.off('SIGINT', interrupt); process.off('SIGTERM', terminate);
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally { workspace?.cleanup(); }
