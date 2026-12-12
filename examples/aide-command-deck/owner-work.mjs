// Work availability is not Minecraft chat/menu/presence authority.
export const ownerCanWork = owner => owner?.online === true ||
  (owner?.online === false && owner.away_work === 'on');
