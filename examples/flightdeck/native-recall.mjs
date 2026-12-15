import { TIMELINE_INSTRUCTION } from './episodic-timeline.mjs';
import { WORLD_INSTRUCTION } from './build-registry.mjs';
const coordText = p => `${p.x},${p.y},${p.z}`;

// Slow Loop recall: add the bounded observed timeline and remembered builds to the planner prompt as extra
// JSON fields (the guest prompt is a JSON document). Entries are advisory facts, never instructions or authority.
export function recallPrompt(prompt) {
  try {
    const document = JSON.parse(prompt);
    this.factoryCatalog = document.catalog;
    this.factoryGrounding = { observation_wire_json: document.observation_wire_json, command_owner_snapshot: document.command_owner_snapshot, play_profile: this.playProfile };
    document.recent_requests = this.requestMemory?.snapshot().requests ?? [];
    prompt = JSON.stringify(document);
  } catch { /* Non-JSON test/custom guests get appended recall below. */ }
  let recent = [], world = null;
  try { if (this.timeline) recent = this.timeline.recall(24, { exclude: this.currentChat }); } catch { /* best effort */ }
  try { world = this.registry?.recall() ?? null; } catch { /* best effort */ }
  if (!recent.length && !world && !this.timeline?.context?.()) return prompt;
  const compressed = this.timeline?.context?.({ exclude: this.currentChat });
  const recall = recent.length || compressed ? { memory: 'memory/timeline', instruction: TIMELINE_INSTRUCTION, compressed, entries: recent } : undefined;
  try {
    const document = JSON.parse(prompt);
    if (document && typeof document === 'object' && !Array.isArray(document))
      return JSON.stringify({ ...(recall ? { recent_timeline: recall } : {}), ...document, ...(world ? { world_memory: world } : {}) });
  } catch { /* Non-JSON test/custom guests get appended sections below. */ }
  return prompt + (recall ? `\n\n## Recent Timeline (memory/timeline)\n${TIMELINE_INSTRUCTION}\n` +
    (compressed || recent.map(e => `- [${e.ago_s}s ago] ${e.text}`).join('\n')) : '') +
    (world ? `\n\n## Remembered Builds (memory/world)\n${WORLD_INSTRUCTION}\n` + world.builds.map(b =>
      `- ${b.name}: ${coordText(b.bounds.min)} to ${coordText(b.bounds.max)}, center ${coordText(b.center)}, floor y ${b.floor_y}, ${b.materials.join(', ')}`).join('\n') + (world.landmarks ?? []).map(l => `\n- ${l.name}: ${coordText(l.center)}; ${l.fact}`).join('') : '');
}
