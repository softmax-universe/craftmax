#!/usr/bin/env node
// Static CI budget & runner enforcement for .github/workflows/*.yml.
// Guarantees every PR / merge_group workflow stays within the sub-minute budget
// and Linux checks use pinned Ubuntu or Blacksmith runners (except explicitly allowlisted pip-e2e:live).
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '../evals/node_modules/yaml/dist/index.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

// Explicit allowlist of cache-dependent build/gate jobs permitted timeout-minutes: 2
// (prevents cold-cache Catch-22 deadlocks while requiring a <=45s step timeout on tests).
export const CACHE_BUILD_ALLOWLIST = new Set([
  'demo.yml:regression-gate',
  'demo.yml:connector-unit',
  'demo.yml:adapter-unit',
  'repopt.yml:repopt-hygiene',
  'macos-ptt.yml:macos-ptt',
]);

// Explicit allowlist of non-Blacksmith runner jobs.
export const NON_BLACKSMITH_ALLOWLIST = new Set([
  'pip-e2e.yml:live',
]);

// Switchable runner form: `${{ vars.CI_RUNNER_<N>VCPU || 'ubuntu-24.04' }}`. Default (variable unset) is GitHub-hosted
// ubuntu-24.04; setting the repo variable to blacksmith-<N>vcpu-ubuntu-2404 flips the job back to Blacksmith.
export function isSwitchableRunsOn(runsOn) {
  return typeof runsOn === 'string'
    && /^\$\{\{\s*vars\.CI_RUNNER_\d+VCPU\s*\|\|\s*'(ubuntu-24\.04|blacksmith-\d+vcpu-ubuntu-2404)'\s*\}\}$/.test(runsOn);
}

const PR_EVENTS = new Set(['pull_request', 'pull_request_target', 'merge_group']);

function extractTriggers(onField) {
  if (typeof onField === 'string') return [onField];
  if (Array.isArray(onField)) return onField.map(String);
  if (onField && typeof onField === 'object') return Object.keys(onField);
  return [];
}

function normalizeIf(expr) {
  return String(expr ?? '')
    .trim()
    .replace(/^\$\{\{\s*/, '')
    .replace(/\s*\}\}$/, '')
    .replace(/\s+/g, ' ');
}

function isExcludedFromPrEvents(ifExpr, activePrEvents) {
  if (!ifExpr) return false;
  const norm = normalizeIf(ifExpr);
  const excludesPr = norm === "github.event_name != 'pull_request'"
    || norm === 'github.event_name != "pull_request"';
  const excludesBoth = norm === "github.event_name != 'pull_request' && github.event_name != 'merge_group'"
    || norm === "github.event_name != 'merge_group' && github.event_name != 'pull_request'";
  const onlyNonPr = /^github\.event_name == 'workflow_dispatch' && inputs\.suite == '[a-z]+'$/.test(norm)
    || norm === "github.event_name == 'push'"
    || norm === "github.event_name == 'schedule'"
    || norm === "github.event_name == 'workflow_dispatch'"
    || norm === "github.event_name == 'workflow_dispatch' && inputs.full_wrapper";

  if (onlyNonPr) return true;
  if (activePrEvents.includes('pull_request_target')) return false;
  if (activePrEvents.includes('merge_group')) return excludesBoth;
  return excludesPr || excludesBoth;
}

function hasBoundedStepTimeout(job, isMacOs) {
  const steps = Array.isArray(job.steps) ? job.steps : [];
  for (const step of steps) {
    const run = typeof step?.run === 'string' ? step.run : '';
    if (isMacOs) {
      const m = run.match(/perl\s+-e\s+['"]alarm\s+(\d+);\s*exec\s+@ARGV['"]/);
      if (m && Number(m[1]) > 0 && Number(m[1]) <= 45) return true;
    } else {
      const m = run.match(/\btimeout\s+(?:--[^\s]+\s+)*(\d+)s\b/);
      if (m && Number(m[1]) > 0 && Number(m[1]) <= 45) return true;
    }
  }
  return false;
}

function maxNeedsDepth(jobsMap, reachableIds) {
  const memo = new Map();
  const visiting = new Set();
  const depth = id => {
    if (memo.has(id)) return memo.get(id);
    if (visiting.has(id)) return 999; // cycle fails closed
    visiting.add(id);
    const job = jobsMap[id];
    const rawNeeds = job?.needs;
    const deps = (typeof rawNeeds === 'string' ? [rawNeeds] : Array.isArray(rawNeeds) ? rawNeeds : [])
      .filter(d => reachableIds.has(d));
    const d = deps.length === 0 ? 1 : 1 + Math.max(...deps.map(depth));
    visiting.delete(id);
    memo.set(id, d);
    return d;
  };
  let best = 0;
  for (const id of reachableIds) best = Math.max(best, depth(id));
  return best;
}

export function checkWorkflows(workflowsDir) {
  const errors = [];
  const files = readdirSync(workflowsDir).filter(f => f.endsWith('.yml') || f.endsWith('.yaml')).sort();

  // Reserve the eighth executed job for the organization's require-job-timeouts.
  // Count across workflows, not per file; path filters can all match one PR.
  const eventJobs = new Map([...PR_EVENTS].map(event => [event, 0]));
  for (const file of files) {
    const full = join(workflowsDir, file);
    let doc;
    try {
      doc = parse(readFileSync(full, 'utf8'));
    } catch (err) {
      errors.push(`${file}: invalid YAML (${err.message})`);
      continue;
    }
    if (!doc || typeof doc !== 'object') {
      errors.push(`${file}: empty or non-mapping workflow`);
      continue;
    }
    const triggers = extractTriggers(doc.on);
    const activePrEvents = triggers.filter(t => PR_EVENTS.has(t));
    const jobs = doc.jobs && typeof doc.jobs === 'object' ? doc.jobs : {};
    const reachablePrJobs = new Set();

    for (const [jobId, job] of Object.entries(jobs)) {
      if (!job || typeof job !== 'object') continue;
      const key = `${file}:${jobId}`;
      const isPrReachable = activePrEvents.length > 0 && !isExcludedFromPrEvents(job.if, activePrEvents);
      if (isPrReachable) reachablePrJobs.add(jobId);
      for (const event of activePrEvents) {
        if (isExcludedFromPrEvents(job.if, [event])) continue;
        const matrix = job.strategy?.matrix;
        // Automatic matrices must be literal, so the cap cannot be hidden in outputs.
        let size = 1;
        if (matrix !== undefined) {
          if (!matrix || typeof matrix !== 'object' || Array.isArray(matrix)
              || Object.keys(matrix).some(k => ['include', 'exclude'].includes(k))
              || Object.values(matrix).some(v => !Array.isArray(v) || !v.length)) {
            errors.push(`${key}: automatic matrix must have nonempty literal axes`);
            size = Infinity;
          } else {
            size = Object.values(matrix).reduce((n, axis) => n * axis.length, 1);
          }
        }
        eventJobs.set(event, eventJobs.get(event) + size);
      }

      if (job.uses !== undefined) {
        if (isPrReachable) {
          errors.push(`${key}: reusable workflow ('uses:') is forbidden on PR/merge_group triggers`);
        }
        continue;
      }

      // Runner policy across ALL workflows.
      if (!NON_BLACKSMITH_ALLOWLIST.has(key)) {
        const runsOn = job['runs-on'];
        if (runsOn !== 'ubuntu-24.04' && !isSwitchableRunsOn(runsOn) && (typeof runsOn !== 'string' || !/^blacksmith-[a-z0-9-]+$/.test(runsOn))) {
          errors.push(`${key}: runs-on must be ubuntu-24.04, a literal Blacksmith runner, or \${{ vars.CI_RUNNER_<N>VCPU || 'ubuntu-24.04' }} (got ${JSON.stringify(runsOn)})`);
        }
      }

      if (!isPrReachable) continue;

      // Timeout ceiling on PR/merge_group-reachable jobs.
      const timeout = job['timeout-minutes'];
      const isCacheBuild = CACHE_BUILD_ALLOWLIST.has(key);
      const maxMinutes = isCacheBuild ? 2 : 1;
      if (!Number.isInteger(timeout) || timeout < 1 || timeout > maxMinutes) {
        errors.push(`${key}: PR/merge_group job timeout-minutes must be integer 1..${maxMinutes} (got ${JSON.stringify(timeout)})`);
      }

      if (isCacheBuild) {
        const isMacOs = typeof job['runs-on'] === 'string' && job['runs-on'].includes('macos');
        if (!hasBoundedStepTimeout(job, isMacOs)) {
          errors.push(`${key}: cache-build allowlisted job must enforce a <=45s step-level timeout on test execution`);
        }
      }
    }

    if (reachablePrJobs.size > 0) {
      if (file === 'demo.yml' && !jobs.changes?.needs && !jobs.changes?.strategy) {
        reachablePrJobs.delete('changes');
      }
      const dagDepth = maxNeedsDepth(jobs, reachablePrJobs);
      if (dagDepth > 2) {
        errors.push(`${file}: PR/merge_group job DAG depth is ${dagDepth} (max allowed is 2)`);
      }
    }
  }

  for (const [event, count] of eventJobs) {
    if (count > 7) errors.push(`${event}: ${count} repo jobs exceed 7 (reserve one org policy job; total cap 8)`);
  }
  return errors;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const dir = process.argv[2] ? resolve(process.argv[2]) : join(ROOT, '.github/workflows');
  const errors = checkWorkflows(dir);
  if (errors.length > 0) {
    for (const err of errors) console.error(`CI-BUDGET ERROR: ${err}`);
    process.exit(1);
  }
  console.log(`CI budget OK (${dir})`);
}
