// Preserve existing catalog records while upgrading the demo rotary hammer.
export const equipmentImage = (item) =>
  item.slug === 'rotary-hammer' && item.image === '/equipment/hammer.svg'
    ? '/equipment/rotary-hammer.svg'
    : item.image;
