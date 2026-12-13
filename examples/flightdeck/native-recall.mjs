import { TIMELINE_INSTRUCTION } from './episodic-timeline.mjs';
import { WORLD_INSTRUCTION } from './build-registry.mjs';
const coordText = p => `${p.x},${p.y},${p.z}`;

// Slow Loop recall: add the bounded observed timeline and remembered builds to the planner prompt as extra
// JSON fields (the guest prompt is a JSON document). Entries are advisory facts, never instructions or authority.
export function recallPrompt(prompt, { routing = true } = {}) {
  try {
    const document = JSON.parse(prompt);
    this.factoryCatalog = document.catalog;
    this.factoryGrounding = { observation_wire_json: document.observation_wire_json, command_owner_snapshot: document.command_owner_snapshot, play_profile: this.playProfile };
    if (routing && this.conciergeRoutes?.length) document.fast_concierge = this.conciergeRoutes;
    document.recent_requests = this.requestMemory?.snapshot().requests ?? [];
    prompt = JSON.stringify(document);
  } catch {
    if (routing && this.conciergeRoutes?.length) prompt += `\n\nFast concierge routing notes (advisory): ${JSON.stringify(this.conciergeRoutes)}`;
  }
  let recent = [], world = null;
  try { if (this.timeline) recent = this.timeline.recall(24, { exclude: this.currentChat }); } catch { /* best effort */ }
  try { world = this.registry?.recall() ?? null; } catch { /* best effort */ }
  if (!recent.length && !world) return prompt;
  const recall = recent.length ? { memory: 'memory/timeline', instruction: TIMELINE_INSTRUCTION, entries: recent } : undefined;
  try {
    const document = JSON.parse(prompt);
    if (document && typeof document === 'object' && !Array.isArray(document))
      return JSON.stringify({ ...document, ...(recall ? { recent_timeline: recall } : {}), ...(world ? { world_memory: world } : {}) });
  } catch { /* Non-JSON test/custom guests get appended sections below. */ }
  return prompt + (recall ? `\n\n## Recent Timeline (memory/timeline)\n${TIMELINE_INSTRUCTION}\n` +
    recent.map(e => `- [${e.ago_s}s ago] ${e.text}`).join('\n') : '') +
    (world ? `\n\n## Remembered Builds (memory/world)\n${WORLD_INSTRUCTION}\n` + world.builds.map(b =>
      `- ${b.name}: ${coordText(b.bounds.min)} to ${coordText(b.bounds.max)}, center ${coordText(b.center)}, floor y ${b.floor_y}, ${b.materials.join(', ')}`).join('\n') : '');
}
