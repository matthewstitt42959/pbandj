import { describe, it, expect } from 'vitest';
import { SPELLS } from '../../server/spellData';
import { armorOf, autoTurn, createFight, current, describeFight, fairCount, heroesOf, hpAfter, isDown, monstersOf, notesOn, options, takeTurn, winChance } from './fight';
import { MONSTERS } from './monsters';

const seeded = n => () => { n = (n * 1664525 + 1013904223) % 4294967296; return n / 4294967296; };
/** Every d20 comes up `n` (and every other die near the same share of its size). */
const always = n => () => (n - 1) / 20 + 0.001;
const hero = (cls, extra = {}) => ({
  id: cls, userId: 'me', name: cls, class: cls, species: 'Human', level: 1, hp: 12, maxHp: 12, ac: 15, feats: [], inventory: [], skills: { athletics: 1 },
  abilityScores: { str: 16, dex: 14, con: 14, int: 14, wis: 14, cha: 16 },
  spells: SPELLS.filter(s => s.level <= 1 && s.classes?.some(c => c.toLowerCase() === cls)).map(s => s.name), ...extra,
});
const party = () => [hero('fighter'), ...['rogue', 'cleric', 'summoner'].map(c => hero(c, { isAiCharacter: true }))];
const start = (extra = {}, rng = seeded(1)) => createFight({ characters: party(), spellbook: SPELLS, monster: 'giantOctopus', ...extra }, rng);
/** A one-on-one fight where it is the hero's turn. */
const duel = (monster = 'giantOctopus', extra = {}) => {
  const s = createFight({ characters: [hero('fighter', extra)], spellbook: SPELLS, monster }, seeded(1));
  Object.assign(s, { status: 'active', turn: s.order.indexOf('fighter') });
  Object.assign(s.units.fighter, { hp: s.units.fighter.maxHp, heldBy: null });
  Object.assign(s.units.m1, { hp: s.units.m1.maxHp, holding: [] });
  return s;
};
const swing = (s, id = 'longsword', more = {}) => ({ action: { type: 'attack', id: s.units.fighter.weapons.includes(id) ? id : s.units.fighter.weapons[0], target: 'm1' }, ...more });
const said = s => s.beats.flatMap(b => b.lines).join('\n');

describe('campaign fights', () => {
  it('uses the official monster numbers whatever the party', () => {
    for (const level of [1, 20]) {
      const s = start({ characters: [hero('fighter', { level, maxHp: 200, hp: 200 })] }, always(10));
      expect(s.units.m1.maxHp).toBe(52);
    }
    expect(MONSTERS.giantOctopus).toMatchObject({ ac: 11, attacks: [{ hit: 5, dice: '2d6+3', grab: 16 }] });
  });

  it('stops on the player, having played everyone else', () => {
    const s = start();
    expect(current(s).id).toBe('fighter');
    const next = takeTurn(s, swing(s), seeded(5));
    if (next.status === 'active') expect(current(next).id).toBe('fighter');
    expect(next.beats[0].by).toBe('fighter');
    expect(next.beats.length).toBeGreaterThan(1);
  });

  it('never changes the state it was given, and survives being saved', () => {
    const s = start();
    const before = JSON.stringify(s);
    const a = takeTurn(s, swing(s), seeded(5));
    expect(JSON.stringify(s)).toBe(before);
    expect(takeTurn(JSON.parse(before), swing(s), seeded(5))).toEqual(a);
  });

  it('turns down what the rules do not allow', () => {
    const s = start({ count: 2 });
    expect(takeTurn(s, {}).error).toMatch(/can't do that/);
    expect(takeTurn(s, { action: { type: 'spell', id: 'Fireball' } }).error).toMatch(/can't do that/);
    expect(takeTurn(s, { action: { ...swing(s).action, target: 'nobody' } }).error).toMatch(/aimed at/);
    expect(takeTurn({ ...s, status: 'won' }, swing(s)).error).toBeTruthy();
    const spent = structuredClone(s);
    spent.units.fighter.powerUses = 0;
    expect(takeTurn(spent, swing(s, undefined, { bonus: {} })).error).toMatch(/no bonus action/);
  });

  it('misses against armour, and doubles the dice on a 20', () => {
    expect(said(takeTurn(duel(), swing(duel()), always(3)))).toMatch(/AC 11\. Miss/);
    expect(said(takeTurn(duel(), swing(duel()), always(20)))).toMatch(/CRITICAL HIT/);
  });

  it('grabs, holds on, and lets go when a hero breaks free', () => {
    const grabbed = takeTurn(duel('giantOctopus', { hp: 90, maxHp: 90 }), swing(duel()), always(15));
    expect(grabbed.units.fighter.heldBy).toBe('m1');
    expect(options(grabbed).actions.map(a => a.type)).toContain('escape');
    expect(options(grabbed).actions.map(a => a.type)).not.toContain('defend');
    const held = takeTurn(grabbed, { action: { type: 'escape' } }, always(2));
    expect(said(held)).toMatch(/It holds/);
    const free = takeTurn(grabbed, { action: { type: 'escape' } }, always(19));
    expect(said(free)).toMatch(/is free!/);
  });

  it('vanishes in ink once, when badly hurt', () => {
    const s = duel('giantOctopus', { hp: 90, maxHp: 90 });
    s.units.m1.hp = 20;
    const inked = takeTurn(s, swing(s), always(2));
    expect(said(inked)).toMatch(/Ink swallows the water/);
    expect(said(takeTurn(inked, swing(s), always(2)))).not.toMatch(/Ink swallows/);
  });

  it('gives sharks their advantage only on the bleeding', () => {
    const dice = [0.1, 0.5, 0.5, 0.1, 0.9]; // our miss, how it is told, who it picks, then its d20 (and a second with advantage)
    const run = hp => { const s = duel('hunterShark', { maxHp: 60, hp: 60 }); s.units.fighter.hp = hp; let i = 0; return said(takeTurn(s, swing(s), () => dice[i++] ?? 0.5)); };
    expect(run(60)).toMatch(/Bite: 3\+6/);
    expect(run(59)).not.toMatch(/Bite: 3\+6/);
  });

  it('halves plain weapons against a water elemental', () => {
    expect(said(takeTurn(duel('waterElemental'), swing(duel('waterElemental')), always(15)))).toMatch(/it resists, half damage/);
  });

  it('drops heroes to death saves, and a friend can get them up or keep them alive', () => {
    const s = start();
    Object.assign(s.units.rogue, { hp: 0 });
    s.units.m1.hp = 52;
    const help = options(s).actions.find(a => a.type === 'help');
    expect(help.targets).toContain('rogue');
    const helped = takeTurn(s, { action: { type: 'help', target: 'rogue' } }, always(15));
    expect(said(helped)).toMatch(/rogue is stable/);
    const alone = structuredClone(s);
    Object.assign(alone.units.rogue, { failed: 2, ai: true });
    Object.assign(alone.units.cleric, { powerUses: 0, spells: [] });
    alone.order = ['fighter', 'rogue', 'm1'];
    alone.turn = 0;
    expect(takeTurn(alone, swing(s), always(5)).units.rogue.dead).toBe(true);
  });

  it('never turns a summoned spirit on the friend being helped', () => {
    const s = start();
    Object.assign(s.units.rogue, { hp: 0 });
    s.units.fighter.spirit = true;
    const next = takeTurn(s, { action: { type: 'help', target: 'rogue' } }, always(15));
    expect(said(next)).toMatch(/bound spirit at Giant Octopus/);
  });

  it('tells the story of a turn unless the player wrote their own', () => {
    const plain = takeTurn(duel(), swing(duel()), always(15)).beats[0];
    expect(plain.lines[0]).not.toMatch(/🎲/);
    expect(plain.lines[0]).toMatch(/fighter|Giant Octopus/i);
    const mine = takeTurn(duel(), swing(duel(), undefined, { words: 'Back!' }), always(15)).beats[0];
    expect(mine.words).toBe('Back!');
    expect(mine.lines[0]).toMatch(/🎲/);
  });

  it('lets a hero help a friend their own healing word just got up', () => {
    const cleric = createFight({ characters: [hero('cleric'), hero('rogue', { isAiCharacter: true })], spellbook: SPELLS, monster: 'giantOctopus' }, seeded(2));
    Object.assign(cleric, { status: 'active', turn: cleric.order.indexOf('cleric') });
    Object.assign(cleric.units.cleric, { hp: 12, heldBy: null });
    Object.assign(cleric.units.rogue, { hp: 0, stable: false, dead: false, heldBy: null });
    const next = takeTurn(cleric, { action: { type: 'help', target: 'rogue' }, bonus: { target: 'rogue' } }, always(10));
    expect(next.error).toBeUndefined();
    expect(said(next)).toMatch(/pulls rogue upright/);
  });

  it('knocks people down until their next turn', () => {
    const down = takeTurn(duel('wolf', { hp: 90, maxHp: 90, abilityScores: { str: 1, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } }), swing(duel('wolf')), (() => { const d = [0.1, 0.5, 0.5, 0.95, 0.5, 0.5, 0.5, 0.1]; let i = 0; return () => d[i++] ?? 0.1; })());
    expect(said(down)).toMatch(/is knocked down/);
    expect(down.units.fighter.prone).toBe(true);
    expect(takeTurn(down, swing(down), always(2)).units.fighter.prone).toBe(false);
  });

  it('heals a troll every turn unless it was burned', () => {
    const s = duel('troll', { hp: 200, maxHp: 200 });
    s.units.m1.hp = 40;
    expect(said(takeTurn(s, swing(s), always(2)))).toMatch(/heals 10 HP \(50\/84\)/);
    s.units.m1.burned = true;
    expect(said(takeTurn(s, swing(s), always(2)))).not.toMatch(/heals/);
  });

  it('lets a zombie refuse to die, but not from a critical hit', () => {
    const s = duel('zombie');
    s.units.m1.hp = 1;
    let i = 0;
    const tough = takeTurn(s, swing(s), () => [0.6, 0.01, 0.99][i++] ?? 0.99);
    expect(said(tough)).toMatch(/It gets back up\. 1 HP/);
    expect(takeTurn(s, swing(s), always(20)).status).toBe('won');
  });

  it('uses the name the story gave it', () => {
    const s = start({ monster: 'ogre', count: 2, label: 'Kimerian Brute', told: true });
    expect(s.units.m2.name).toBe('Kimerian Brute 2');
    expect(said(s)).toMatch(/2 Kimerian Brutes\./);
    expect(describeFight(s)).toMatch(/2 x Kimerian Brute/);
  });

  it('picks a fair number of monsters', () => {
    const n = fairCount({ characters: party(), spellbook: SPELLS, monster: 'wolf' }, seeded(4));
    expect(n).toBeGreaterThan(1);
    expect(winChance({ characters: party(), spellbook: SPELLS, monster: 'wolf', count: n }, 200, seeded(5))).toBeGreaterThan(0.65); // tense, but usually won
    expect(fairCount({ characters: party(), spellbook: SPELLS, monster: 'tRex' }, seeded(4))).toBe(1);
  });

  it('ends when either side is gone', () => {
    const s = duel();
    s.units.m1.hp = 1;
    const won = takeTurn(s, swing(s), always(15));
    expect(won.status).toBe('won');
    expect(current(won)).toBeNull();
    const l = duel('giantShark');
    l.units.fighter.hp = 1;
    const lost = takeTurn(l, swing(l), always(12));
    expect(lost.status).toBe('lost');
    expect(describeFight(lost)).toMatch(/the party LOST/);
  });

  it('leaves survivors on their feet and the dead at 0', () => {
    const s = start();
    s.status = 'won';
    Object.assign(s.units.rogue, { hp: 0 });
    Object.assign(s.units.cleric, { hp: 0, dead: true });
    expect(Object.fromEntries(hpAfter(s).map(h => [h.id, h.hp]))).toMatchObject({ rogue: 1, cleric: 0 });
  });

  it('starts from full HP only if the party rested', () => {
    const tired = [hero('fighter', { hp: 3 })];
    const first = always(20); // the hero wins initiative, so nothing has hit them yet
    expect(createFight({ characters: tired, monster: 'giantOctopus', rested: false }, first).units.fighter.maxHp).toBe(12);
    const hp = rested => { for (let n = 1; n < 50; n++) { const s = createFight({ characters: tired, monster: 'reefShark', rested }, seeded(n)); if (s.order[0] === 'fighter') return s.units.fighter.hp; } };
    expect(hp(false)).toBe(3);
    expect(hp(true)).toBe(12);
  });

  it('plays thousands of turns without breaking a rule', () => {
    const rng = seeded(7);
    for (const monster of Object.keys(MONSTERS)) {
      for (const level of [1, 6, 12]) {
        for (let n = 0; n < 4; n++) {
          const characters = party().map(c => ({ ...c, level, spells: SPELLS.filter(x => n % 2 || x.classes?.some(k => k.toLowerCase() === c.class)).map(x => x.name), maxHp: 12 * level, hp: 12 * level, isAiCharacter: false }));
          let s = createFight({ characters, spellbook: SPELLS, monster, count: 1 + (n % 2) }, rng);
          while (s.status === 'active') {
            // anything on the list has to be allowed, not only the sensible choice
            const { actions, bonus } = options(s);
            const a = actions[Math.floor(rng() * actions.length)];
            const turn = n < 2 ? autoTurn(s) : { action: { ...a, target: a.targets[0] }, ...(bonus && rng() < 0.5 && { bonus: { target: bonus.targets[0] } }) };
            let next = takeTurn(s, turn, rng);
            if (n >= 2 && /only have a spell slot for one/.test(next.error)) next = takeTurn(s, { action: turn.action }, rng);
            expect(next.error).toBeUndefined();
            s = next;
            for (const u of [...heroesOf(s), ...monstersOf(s)]) { expect(u.hp).toBeGreaterThanOrEqual(0); expect(u.hp).toBeLessThanOrEqual(u.maxHp); }
            for (const h of heroesOf(s)) if (h.heldBy) { expect(isDown(h)).toBe(false); expect(s.units[h.heldBy].holding).toContain(h.id); }
          }
        }
      }
    }
  }, 30000);

  describe('healing spells', () => {
    /** A cleric's turn, with the fighter hurt, down or dead. */
    const clinic = (friend, { level = 1, slots, others = {} } = {}) => {
      const spells = SPELLS.filter(x => x.classes?.includes('Cleric')).map(x => x.name);
      const s = createFight({ characters: [hero('cleric', { level, spells }), hero('fighter')], spellbook: SPELLS, monster: 'zombie' }, seeded(1));
      Object.assign(s, { status: 'active', turn: s.order.indexOf('cleric') });
      Object.assign(s.units.cleric, { hp: 12, ...(slots && { slots }), ...others });
      Object.assign(s.units.fighter, { hp: 12, ...friend });
      return s;
    };
    const castIt = (s, id, target, more) => takeTurn(s, { action: { type: 'spell', id, target }, ...more }, always(10));
    const has = (s, id) => options(s).actions.some(a => a.id === id);

    it('mends a friend, gets the fallen up, and costs a slot', () => {
      const s = clinic({ hp: 0, failed: 2 });
      const next = castIt(s, 'Mend Flesh', 'fighter');
      expect(said(next)).toMatch(/cleric casts Mend Flesh. fighter recovers \d+ HP .* and gets back up/);
      expect(next.units.cleric.slots[0]).toBe(s.units.cleric.slots[0] - 1);
      expect(castIt(s, 'Mend Flesh', 'm1').error).toBeTruthy();
      expect(has(clinic({}), 'Mend Flesh')).toBe(false); // nobody needs it
      expect(has(clinic({ hp: 0, dead: true }), 'Mend Flesh')).toBe(false);
    });

    it('heals everyone at once, and brings back the dead', () => {
      const all = castIt(clinic({ hp: 0 }, { level: 9, others: { hp: 3 } }), 'Wide Mend');
      expect(said(all).match(/recovers/g)).toHaveLength(2);
      const back = clinic({ hp: 0, dead: true, failed: 3 }, { level: 9 });
      expect(said(castIt(back, 'One More Breath', 'fighter'))).toMatch(/fighter gasps and is back: 1\/12/);
      expect(has(clinic({ hp: 0 }, { level: 9 }), 'One More Breath')).toBe(false); // down is not dead
      expect(has(back, 'Second Wind')).toBe(false); // takes an hour
    });

    it('stops the dying with Stabilize, no dice needed', () => {
      const next = castIt(clinic({ hp: 0, failed: 2 }), 'Stabilize', 'fighter');
      expect(said(next)).toMatch(/fighter is stable, but still out/);
    });

    it('makes a healing word stronger for whoever knows Quick Mend', () => {
      const s = clinic({ hp: 1 });
      expect(has(s, 'Quick Mend')).toBe(false);
      expect(options(s).bonus.text).toMatch(/Quick Mend adds 1d4/);
    });

    it('does not spend one slot twice', () => {
      const s = clinic({ hp: 0 }, { slots: [1] });
      expect(castIt(s, 'Mend Flesh', 'fighter', { bonus: { target: 'cleric' } }).error).toBeTruthy(); // the cleric is not hurt
      expect(castIt(s, 'Mend Flesh', 'fighter', { bonus: { target: 'fighter' } }).error).toMatch(/only have a spell slot for one/);
      expect(takeTurn(s, autoTurn(s), always(10)).error).toBeUndefined();
    });

    it('is what a companion does when a friend is down', () => {
      const s = clinic({ hp: 0, failed: 2 }, { others: { powerUses: 0 } });
      expect(autoTurn(s).action).toEqual({ type: 'spell', id: 'Mend Flesh', target: 'fighter' });
      expect(autoTurn(clinic({ hp: 0, failed: 2 }, { slots: [0], others: { powerUses: 0 } })).action.id).toBe('Stabilize');
      expect(autoTurn(clinic({ hp: 11 })).action.id).not.toBe('Mend Flesh');
    });
  });

  describe('lasting spells', () => {
    /** A wizard's turn with every spell in the book, beside a fighter. */
    const ring = (monster = 'thug', count = 2, rng = seeded(1)) => {
      const s = createFight({ characters: [hero('wizard', { level: 9, maxHp: 60, hp: 60, spells: SPELLS.map(x => x.name) }), hero('fighter', { maxHp: 60, hp: 60 })], spellbook: SPELLS, monster, count }, rng);
      const { wizard, fighter } = s.units;
      Object.assign(s, { status: 'active', turn: s.order.indexOf('wizard') });
      for (const h of [wizard, fighter]) Object.assign(h, { hp: 60, prone: false, heldBy: null });
      wizard.slots = [4, 3, 3, 3, 1];
      return s;
    };
    const castIt = (s, id, target, rng = always(3)) => takeTurn(s, { action: { type: 'spell', id, target } }, rng);
    const names = s => options(s).actions.map(a => a.id);

    it('roots monsters: they miss more, and are easier to hit', () => {
      const s = castIt(ring(), 'Root Snare');
      expect(said(s)).toMatch(/It is rooted/);
      expect(s.units.wizard.conc).toBe('Root Snare');
      expect(notesOn(s.units.m1)).toEqual(['rooted']);
      expect(names({ ...s, turn: s.order.indexOf('wizard') })).not.toContain('Root Snare');
    });

    it('takes turns away, but not from what it cannot work on', () => {
      expect(said(castIt(ring(), 'Lockstep', 'm1'))).toMatch(/Thug 1 is frozen and loses its turn/);
      expect(names(ring('wolf'))).not.toContain('Lockstep');
      expect(names(ring('zombie'))).not.toContain('Fit of Giggles');
      expect(names(ring('zombie'))).toContain('Ward Against the Crossed');
      expect(names(ring('wolf'))).not.toContain('Ward Against the Crossed');
    });

    it('wakes a sleeper that gets hurt', () => {
      const s = castIt(ring('goblin', 2), 'Deep Still', undefined, always(15));
      const id = ['m1', 'm2'].find(m => s.units[m].fx?.length);
      s.turn = s.order.indexOf('fighter');
      expect(said(takeTurn(s, { action: { type: 'attack', id: 'longsword', target: id } }, always(12)))).toMatch(/snaps out of it|is dead/);
    });

    it('keeps only one concentration spell going', () => {
      const s = castIt(ring(), 'Rally');
      expect(s.units.fighter.fx).toHaveLength(1);
      s.turn = s.order.indexOf('wizard');
      const next = castIt(s, 'Shard Cloud', 'm1');
      expect(next.units.fighter.fx).toEqual([]);
      expect(said(next)).toMatch(/Shard Cloud\. Hit for \d+ slashing/);
    });

    it('shields: better armor, borrowed HP, one last chance', () => {
      expect(armorOf(castIt(ring(), 'Hidebound', 'fighter').units.fighter)).toBe(16);
      const s = castIt(ring('giantRat', 1), 'One Life Left', 'fighter');
      expect(notesOn(s.units.fighter)).toEqual(['one life left']);
      s.units.fighter.hp = 1;
      Object.assign(s, { order: ['wizard', 'm1', 'fighter'], turn: 0 });
      const after = Array.from({ length: 30 }, (_, i) => takeTurn(s, { action: { type: 'defend' } }, seeded((i + 1) * 98765431))).find(x => /should be down/.test(said(x)));
      expect(after.units.fighter.hp).toBe(1);
    });
  });

  it('is a real fight for a new party, in both directions', () => {
    const odds = (monster, count) => winChance({ characters: party(), spellbook: SPELLS, monster, count }, 150, seeded(3));
    expect(odds('giantOctopus', 1)).toBeGreaterThan(0.7);
    expect(odds('merrow', 2)).toBeLessThan(0.75);
    expect(odds('giantShark', 1)).toBeLessThan(0.6);
    expect(odds('dragonTurtle', 1)).toBe(0);
  });
});
