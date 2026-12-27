// The AI Dungeon Master ends every reply with a [SCENE: ...] line saying what kind of moment it
// is. That is how the story turns into a real fight without anyone pressing a button.
import { MONSTERS, PLACES, fitting } from '../src/data/monsters.js';

const plain = text => text.toLowerCase().replace(/[^a-z]/g, '');

/** Finds a monster by whatever the DM called it: "Dire Wolves", "dire wolf", "direWolf". */
export function findMonster(text = '') {
  const want = plain(text);
  if (!want) return null;
  const names = Object.entries(MONSTERS).map(([id, m]) => [id, [id, m.name, m.plural].map(plain)]);
  return (names.find(([, all]) => all.includes(want)) ?? names.filter(([, all]) => all.some(n => want.includes(n))).sort((a, b) => b[1][1].length - a[1][1].length)[0])?.[0] ?? null;
}

/** Splits the DM's reply into the words to show and what happens next: { narrative, fight, rest }. */
export function parseScene(text, party = []) {
  let fight = null;
  let rest = false;
  const narrative = text.replace(/\[\s*SCENE\s*:\s*([^\]\n]*)\]?/gi, (_, inside) => {
    const [kind, what = '', called = '', where = ''] = inside.split('|').map(part => part.trim());
    if (/^rest/i.test(kind)) rest = true;
    if (/^fight/i.test(kind)) {
      const known = findMonster(what);
      // Not on the list? The story still needs its fight, so the name stays and the stats come from something this party can face.
      const list = fitting(party).filter(id => Boolean(MONSTERS[id].sea) === (plain(where) === 'water'));
      const monster = known ?? list[Math.floor(list.length / 2)] ?? 'bandit';
      const label = (called || (known ? '' : what)).replace(/[^\p{L}\p{N} '’-]/gu, '').trim().slice(0, 40);
      fight = { monster, place: placeFor(monster, where), ...(label && findMonster(label) !== monster && { label }) };
    }
    return '';
  }).trim();
  return { narrative, fight, rest: rest && !fight };
}

export function placeFor(monster, where) {
  if (MONSTERS[monster].sea) return 'water';
  const place = plain(String(where ?? ''));
  return Object.hasOwn(PLACES, place) && place !== 'water' ? place : 'city';
}

/** The part of the DM's instructions about fights and rest. */
export function sceneRules(party) {
  const list = fitting(party).map(id => MONSTERS[id].name).join(', ');
  return `## Fights and rest

This game has a real battle system. It rolls real dice against real monsters. **You never play out combat yourself.**

- When a fight breaks out, whether something attacks the party or a player attacks someone who will fight back, write up to the moment BEFORE the first blow lands, then stop. No hits, no misses, no damage, no deaths, no dice. Do not say how many enemies there are. The battle takes over from your last sentence.
- An attack a player just declared has not landed yet. The battle decides it. This is the one exception to "Player actions are final."
- Do not drag it out. If blades are drawn and nobody is talking any more, it is a fight.
- Not everything is a fight. Threats, chases, sneaking and arguments are story until someone strikes. Fights should mean something, so do not start one in every reply.

**The very last line of every reply must be exactly one of these:**

[SCENE: story]
[SCENE: rest]
[SCENE: fight | monster | name | place]

- story: anything that is not one of the other two. Use it most of the time.
- rest: only when the party has just finished a full night's safe sleep. It heals them.
- fight: the battle starts now.
  - monster is one of these, whichever fits the story best (toughest first): ${list || 'Bandit'}.
  - name is what it is called in this story, one of them, no number. It may be the monster's own name, or something from this world that fights the same way.
  - place is one of: ${Object.keys(PLACES).join(', ')}.

Example: [SCENE: fight | Ogre | Kimerian Brute | factory]`;
}
