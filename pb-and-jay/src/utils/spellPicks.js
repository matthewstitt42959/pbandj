import { CLASS_KITS, averageDice, toBattleSpell } from '../data/bossBattle';
import { getCasterInfo } from '../data/casterProgression';
import { describeSpells } from './spellBook';

/** 'fight' if the battle screen offers this spell, otherwise 'story'. */
export const spellUse = spell => (toBattleSpell(spell) ? 'fight' : 'story');

/** How many cantrips and spells this character may know, and the highest spell level they can cast. */
export function allowance(cls, level) {
  const info = getCasterInfo(cls, level);
  return { cantrips: info?.cantrips ?? 0, spells: info?.known ?? 0, top: info?.slotLevel ?? 0 };
}

/** How many spells of any kind this character still has to pick. */
export function picksLeft({ class: cls, level, spells }) {
  const { cantrips, spells: known } = allowance(cls, level);
  return Math.max(0, cantrips + known - (spells?.length ?? 0));
}

/** What this character could learn, cantrips first. */
export function learnable(cls, level, book) {
  const { cantrips, top } = allowance(cls, level);
  return book
    .filter(s => s.classes?.some(c => c.toLowerCase() === cls.toLowerCase()) && (s.level === 0 ? cantrips > 0 : s.level <= top))
    .sort((a, b) => a.level - b.level || spellUse(a).localeCompare(spellUse(b)) || a.name.localeCompare(b.name));
}

/** How many of the chosen spells are cantrips, and how many are not. */
export function tally(chosen, book) {
  const groups = describeSpells(chosen, book);
  const cantrips = groups.find(([level]) => level === 0)?.[1].length ?? 0;
  return { cantrips, spells: groups.reduce((n, [, list]) => n + list.length, 0) - cantrips };
}

/** Fills what is still open: strong, varied fight spells, and one for the story. Keeps everything already chosen. */
export function pickForMe({ class: cls, level }, chosen, book) {
  const may = allowance(cls, level);
  const have = tally(chosen, book);
  const known = new Set(describeSpells(chosen, book).flatMap(([, list]) => list.map(s => s.name)));
  const types = new Set();
  const added = [];
  const healer = CLASS_KITS[cls.toLowerCase()]?.power === 'healingWord';
  const fill = (pool, room) => {
    for (let left = room; left > 0; left--) {
      const open = pool.filter(s => !known.has(s.name));
      const lacksStory = room > 1 && left === 1 && !pool.some(s => known.has(s.name) && spellUse(s) === 'story');
      const worth = s => {
        const b = toBattleSpell(s);
        if (lacksStory) return b ? 0 : 1;
        if (b?.mends) return b.mends === 'heal' && healer && !types.has('healing') ? 90 : 5; // a healer takes one good heal first
        if (b?.effect) return 9;
        return b ? 10 + averageDice(b.dice) * (b.rays ?? 1) * (types.has(b.type) ? 0.5 : 1) : 0;
      };
      const best = open.sort((a, b) => worth(b) - worth(a))[0];
      if (!best) return;
      known.add(best.name);
      const b = toBattleSpell(best);
      types.add(b?.mends && b.mends !== 'heal' ? b.mends : b?.type);
      added.push(best);
    }
  };
  const pool = learnable(cls, level, book);
  fill(pool.filter(s => s.level === 0), may.cantrips - have.cantrips);
  fill(pool.filter(s => s.level > 0), may.spells - have.spells);
  return [...chosen, ...added.map(toSaved)];
}

/** The shape spells are saved in on a character. */
export const toSaved = s => ({ name: s.name, level: s.level ?? 0, description: s.description ?? '', school: s.school ?? '', castingTime: s.castingTime ?? '', range: s.range ?? '', duration: s.duration ?? '', notes: '' });
