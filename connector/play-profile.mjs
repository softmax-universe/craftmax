// App-local policy projection of trusted body discovery, never a wire capability.
// Missing/unknown owner classification stays on the restrictive public profile.
export const playProfiles = Object.freeze(['public-minor', 'creative-sandbox', 'survival']);
export function playProfile(body) {
  if (body?.owner?.data_class !== 'adult') return 'public-minor';
  return (body?.capabilities?.creative === true || body?.capabilities?.['creative-helper'] === true) ? 'creative-sandbox' : 'survival';
}

// Survival retains the existing authenticated-adult reply policy. Creative only
// changes building workflow, not OwnerTextGate or adapter moderation authority.
export function replyModeForBody(body) {
  return playProfile(body) === 'public-minor' ? 'strict-allowlist' : 'blocklist-moderation';
}

export const playProfileGuide = 'In creative-sandbox dig and clear use instant native creative break timing, never survival tools, drops or crafting prerequisites; poll receipts for actual completion. play_profile is derived separately for each discovered body, never a server-wide setting: owner.data_class other than adult (including missing/unknown) means public-minor; otherwise capabilities.creative === true means creative-sandbox, and otherwise survival. Use the selected body\'s profile, not another helper\'s capabilities. public-minor keeps strict-allowlist replies; creative-sandbox and survival retain authenticated-adult blocklist-moderation replies, always behind OwnerTextGate and adapter moderation. In creative-sandbox place final materials directly: no survival inventory, source chest, crafting, fuel or workstation prerequisite. Creative never bypasses advertised operations, claim, reach, placement-state constraints or receipts. Survival keeps material acquisition and approval rules. Only creative-sandbox may call advertised mc_build directly without an approval; preview/critique is optional unless the owner explicitly requests it. public-minor and survival still need trusted exact approval. A profile is app guidance, not additional server authority.';
