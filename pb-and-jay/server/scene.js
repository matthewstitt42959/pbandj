// The AI Dungeon Master ends every reply with a [SCENE: ...] line saying what kind of moment it
// is. That is how the story turns into a real fight without anyone pressing a button.
import { MONSTERS, PLACES, beneath, fitting } from '../src/data/monsters.js';
import { STORY_ODDS, winChance } from '../src/data/fight.js';

const plain = text => text.toLowerCase().replace(/[^a-z]/g, '');

/** Finds a monster by whatever the DM called it: "Dire Wolves", "dire wolf", "direWolf". */
export function findMonster(text = '') {
  const want = plain(text);
  if (!want) return null;
  const names = Object.entries(MONSTERS).map(([id, m]) => [id, [id, m.name, m.plural].map(plain)]);
  return (names.find(([, all]) => all.includes(want)) ?? names.filter(([, all]) => all.some(n => want.includes(n))).sort((a, b) => b[1][1].length - a[1][1].length)[0])?.[0] ?? null;
}

/** True when the story must not throw a fight at them: the living are down to a third of their HP, or nobody is left. */
export function tooHurt(party) {
  const living = party.filter(c => c.hp > 0);
  const sum = key => living.reduce((n, c) => n + c[key], 0);
  return !living.length || sum('hp') * 3 <= sum('maxHp');
}

/** The monsters this party usually beats one of, with the HP they have right now. */
export function beatable(party, spellbook, rng) {
  return fitting(party).filter(monster => winChance({ characters: party, spellbook, monster, rested: false }, 30, rng) >= STORY_ODDS - 0.1);
}

/** Splits the DM's reply into the words to show and what happens next: { narrative, fight, rest, heal?, trader? }. `able` is what the party can beat. */
export function parseScene(text, party = [], able = fitting(party)) {
  let fight = null;
  let rest = false;
  let heal = null;
  let trader; // undefined: nothing changed; null: they left
  const narrative = text.replace(/\[\s*SCENE\s*:\s*([^\]\n]*)\]?/gi, (_, inside) => {
    const [kind, what = '', called = '', where = ''] = inside.split('|').map(part => part.trim());
    if (/^(shop|trader)/i.test(kind)) trader = what.replace(/[^\p{L}\p{N} '’.-]/gu, '').trim().slice(0, 40) || 'A trader';
    if (/^travel/i.test(kind)) trader = null;
    if (/^rest/i.test(kind)) rest = true;
    if (/^heal/i.test(kind) && what) heal = { who: what, full: /full/i.test(called) };
    if (/^fight/i.test(kind)) {
      const meant = findMonster(what);
      const known = !able.length || able.includes(meant) || (meant && beneath(party, meant)) ? meant : null;
      // Not on the list, or too strong? The story still needs its fight, so the name stays and the stats come from something this party can beat.
      const list = able.filter(id => Boolean(MONSTERS[id].sea) === (plain(where) === 'water'));
      const monster = known ?? list[Math.floor(list.length / 2)] ?? 'bandit';
      const label = (called || (known ? '' : meant ? MONSTERS[meant].name : what)).replace(/[^\p{L}\p{N} '’-]/gu, '').trim().slice(0, 40);
      fight = { monster, place: placeFor(monster, where), ...(label && findMonster(label) !== monster && { label }) };
    }
    return '';
  }).replace(/^(✨|💰|📜).*$/gmu, '').trim(); // only the game itself may say who was healed or paid
  return { narrative, fight, rest: rest && !fight, ...(fight ? { trader: null } : trader !== undefined && { trader }), ...(heal && !fight && { heal }) };
}

export function placeFor(monster, where) {
  if (MONSTERS[monster].sea) return 'water';
  const place = plain(String(where ?? ''));
  return Object.hasOwn(PLACES, place) && place !== 'water' ? place : 'city';
}

/** The part of the DM's instructions about fights and rest. */
export function sceneRules(party, able = fitting(party), trader = null) {
  const list = able.map(id => MONSTERS[id].name).join(', ');
  const hurt = tooHurt(party);
  const health = party.map(c => `${c.name} ${c.hp}/${c.maxHp}${c.hp > 0 ? '' : ' (dead)'}`).join(', ');
  return `## Fights and rest

This game has a real battle system. It rolls real dice against real monsters. **You never play out combat yourself.**

- When a fight breaks out, whether something attacks the party or a player attacks someone who will fight back, write up to the moment BEFORE the first blow lands, then stop. No hits, no misses, no damage, no deaths, no dice. Do not say how many enemies there are. The battle takes over from your last sentence.
- An attack a player just declared has not landed yet. The battle decides it. This is the one exception to "Player actions are final."
- Do not drag it out. If blades are drawn and nobody is talking any more, it is a fight.
${hurt ? `- **They are too badly hurt to survive a fight now, so do not start one.** Danger can be near, but give them a real way out: somewhere to hide, someone who helps, a price to pay, a night's sleep. If a player attacks anyway, whatever they attack backs off, gets away or wants something else from them.
` : ''}- Not everything is a fight. Threats, chases, sneaking and arguments are story until someone strikes. Fights should mean something, so do not start one in every reply.

**Everyone's real HP right now:** ${health}. Trust these numbers over the story. Someone at 1 HP can barely stand, even if an earlier post says they feel fine.

**The very last line of every reply must be exactly one of these:**

[SCENE: story]
[SCENE: rest]
[SCENE: heal | who | some or full]
[SCENE: shop | name of the seller]
[SCENE: travel]${hurt ? '' : '\n[SCENE: fight | monster | name | place]'}

- story: anything that is not one of the others. Use it most of the time.
- rest: the party slept the night. It heals them. When a player says they sleep, camp or rest for the night, let them: skip straight to the morning in this reply and use this line. Do not ask if they are sure, and do not wake them.
- If the latest DM post ends with "✨ Rested", that night has already happened. It is morning: go on from there, with rested people, and use story.
- heal: only when something in this reply truly heals someone: a healer, a potion, a god who answers. Their HP really goes up, so if you write that wounds close, use this line, and if you don't use it, leave the wounds. Name who, or say everyone. "some" is half their HP, "full" is all of it. A blessing is rare and always costs something. The dead come back only if you name them, and only for a terrible price.
- shop: the party has just reached somewhere they can buy things: a town, a camp, a traveling trader. Give the seller a name and a personality. This opens the shop, which has potions, weapons and armor. Don't list prices or sell anything yourself.
- travel: they have left the place where the shop was. This closes it.
- ${trader ? `Right now the shop is OPEN: ${trader} is here. Use travel in the reply where they move on, and only then.` : 'Right now there is NO shop here. Do not use travel. Let them come across a seller every so often, where it makes sense.'}
- When a player goes looking for a trader, let them find one in this same reply, with a bit of trouble or a story on the way, and use shop.
- Never write a line that starts with ✨. The game adds that itself when someone is healed.${hurt ? '' : `
- fight: the battle starts now.
  - monster is one of these, whichever fits the story best (toughest first): ${list || 'Bandit'}.
  - name is what it is called in this story, one of them, no number. It may be the monster's own name, or something from this world that fights the same way.
  - place is one of: ${Object.keys(PLACES).join(', ')}.

Example: [SCENE: fight | Ogre | Kimerian Brute | factory]`}`;
}
