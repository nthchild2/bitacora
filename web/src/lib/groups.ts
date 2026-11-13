const GROUP_PALETTE = [1, 2, 3, 4, 5, 6, 7, 8].map(k => `var(--grp-${k})`);
/** The colour a treatment group wears on every screen. It is worked out from the group's name alone, so it never depends on which other groups happen to be on screen. */
export function groupColor(group: string | null | undefined): string {
  if (!group) return 'var(--grp-8)';
  let h = 5381;
  for (const c of group.toLowerCase()) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return GROUP_PALETTE[h % GROUP_PALETTE.length];
}
