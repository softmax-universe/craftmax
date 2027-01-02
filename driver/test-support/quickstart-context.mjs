// Offline model of the Compose image's build context: the Dockerfile-specific
// ignore file decides which tracked files a stage can COPY.
import {copyFileSync, mkdirSync, readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

export const repo = fileURLToPath(new URL('../../', import.meta.url));
export const read = path => readFileSync(join(repo, path), 'utf8');

// Docker's matching for the forms used here: `**`, `**/`, `*` and literals. A
// rule also covers everything below a directory it matches, and the last
// matching rule wins. Other glob syntax fails instead of being guessed.
function pattern(glob) {
  if (/[?[\]\\]/.test(glob)) throw Error(`unsupported ignore pattern ${glob}`);
  const source = glob.replace(/\/$/, '').split(/(\*\*\/|\*\*|\*)/).map(part =>
    part === '**/' ? '(?:.*/)?' : part === '**' ? '.*' : part === '*' ? '[^/]*' :
    part.replace(/[.+^${}()|]/g, '\\$&')).join('');
  return new RegExp(`^${source}$`);
}
export function admitter(text = read('demo/quickstart.Dockerfile.dockerignore')) {
  const rules = text.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#'))
    .map(line => ({allow: line.startsWith('!'), match: pattern(line.replace(/^!/, ''))}));
  return file => {
    const paths = file.split('/').map((_, i, parts) => parts.slice(0, i + 1).join('/'));
    return rules.reduce((admitted, rule) => paths.some(path => rule.match.test(path)) ? rule.allow : admitted, true);
  };
}
export const tracked = () => execFileSync('git', ['ls-files', '-z'], {cwd: repo, encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024}).split('\0').filter(Boolean);
export function stage(target, files) {
  for (const file of files) {
    const to = join(target, file);
    mkdirSync(dirname(to), {recursive: true});
    copyFileSync(join(repo, file), to);
  }
}
