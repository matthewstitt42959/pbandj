/**
 * A character may have saved a spell as just its name, so the rest comes from the Spellbook.
 * Returns [[level, spells], ...] from cantrips up.
 */
export function describeSpells(saved, book) {
  const pages = new Map(book.map(s => [String(s.name).toLowerCase(), s]));
  const levels = new Map();
  for (const item of Array.isArray(saved) ? saved : []) {
    const own = typeof item === 'string' ? { name: item } : item;
    if (!own?.name) continue;
    const kept = Object.fromEntries(Object.entries(own).filter(([, v]) => v !== undefined && v !== null && v !== ''));
    const page = pages.get(own.name.toLowerCase());
    const level = Number(page?.level ?? own.level) || 0; // the book knows best
    const spell = { ...page, ...kept, level };
    if (!levels.has(level)) levels.set(level, new Map());
    levels.get(level).set(spell.name, spell);
  }
  return [...levels].sort(([a], [b]) => a - b).map(([level, spells]) => [level, [...spells.values()]]);
}
