// Campaign fights: real dice, rolled here so nobody picks their own. The rules live in
// src/data/fight.js; this file decides who may do what, saves the fight, writes each turn into
// the campaign log as a post, and keeps everyone's HP up to date.
import { randomInt } from 'crypto';
import { Router } from 'express';
import { MAX_PARTY, autoTurn, createFight, current, describeFight, fairCount, hpAfter, monstersOf, takeTurn } from '../src/data/fight.js';
import { MONSTERS } from '../src/data/monsters.js';
import { placeFor } from './scene.js';
import { QUEST_MARK, equip, readStash, settle } from './stash.js';

const rng = () => randomInt(0, 2 ** 32) / 2 ** 32;
const WORDS_MAX = 1500;
/** After this long, anyone in the party can play the turn of someone who hasn't shown up. */
export const AWAY_AFTER = 12 * 60 * 60 * 1000;

/** One post per hero turn; everything the monsters do in between becomes one DM post. */
export function postsFrom(state, authorId) {
  const posts = [];
  for (const { by, words, lines } of state.beats) {
    const text = [words, lines.join('\n')].filter(Boolean).join('\n\n');
    if (!text) continue;
    const hero = state.units[by]?.kind === 'hero' ? state.units[by] : null;
    const last = posts.at(-1);
    if (!hero && last?.type === 'dm') last.content += `\n\n${text}`;
    else posts.push({ author: hero ? hero.name : 'DM', type: hero ? 'player' : 'dm', authorId: hero && !hero.ai && hero.ownerId === authorId ? authorId : null, content: text });
  }
  return posts;
}

/** The Wiki keeps each spell as JSON. */
export const readSpells = entries => entries.flatMap(e => { try { return [JSON.parse(e.content)]; } catch { return []; } });

/** What the AI Dungeon Master is told about the fight going on, or one whose aftermath nobody has written yet. Otherwise null. */
export async function fightForDM(prisma, campaignId) {
  if (typeof campaignId !== 'string') return null;
  const fight = await prisma.fight.findFirst({ where: { campaignId, turnAt: { gt: new Date(Date.now() - 48 * 60 * 60 * 1000) } }, orderBy: { createdAt: 'desc' } }).catch(() => null);
  if (!fight) return null;
  if (fight.status !== 'active') {
    // The fight's own posts are saved within a moment of its last turn. Any DM post after that has dealt with it.
    const since = await prisma.campaignPost.findFirst({ where: { campaignId, type: 'dm', createdAt: { gt: new Date(new Date(fight.turnAt).getTime() + 2000) }, NOT: { content: { startsWith: QUEST_MARK } } } });
    if (since) return null;
  }
  return describeFight({ ...fight.state, status: fight.status });
}

/** The campaign's characters, if this person plays in it or runs it. Otherwise nobody. */
export async function partyFor(prisma, campaignId, user) {
  if (typeof campaignId !== 'string') return [];
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, include: { characters: { where: { isRetired: false }, orderBy: { createdAt: 'asc' } } } });
  const allowed = campaign && (user.role === 'SUPER_DM' || [campaign.dmId, campaign.createdById].includes(user.id) || campaign.characters.some(c => c.userId === user.id));
  return allowed ? campaign.characters : [];
}

/** Raises HP to what `to` says and returns who changed. Nobody ever loses HP here. */
async function raise(prisma, party, to) {
  const changed = [];
  for (const c of party) {
    const hp = Math.min(c.maxHp, to(c));
    if (!(hp > c.hp)) continue;
    // Only if their HP is still what we saw, so a fight that just ended is never overwritten.
    const { count } = await prisma.character.updateMany({ where: { id: c.id, hp: c.hp }, data: { hp } });
    if (count) changed.push({ name: c.name, hp, maxHp: c.maxHp });
  }
  return changed;
}

/** A night's sleep: everyone back to full HP, except the dead, who are at 0. */
export const restParty = (prisma, party) => raise(prisma, party, c => (c.hp > 0 ? c.maxHp : 0));

/** Healing in the story. "Everyone" means the living; the dead only come back if they are named. */
export function healParty(prisma, party, { who, full }) {
  const said = ` ${who.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  const all = /\b(everyone|everybody|all|party)\b/.test(said);
  const named = c => { const words = c.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); return said.includes(` ${words} `) || (party.filter(o => o.name.split(/\s+/)[0] === c.name.split(/\s+/)[0]).length === 1 && said.includes(` ${words.split(' ')[0]} `)); };
  return raise(prisma, party, c => ((all && c.hp > 0) || named(c) ? (full ? c.maxHp : c.hp + Math.ceil(c.maxHp / 2)) : 0));
}

/** Mounted at /api/campaigns/:id/fight behind requireAuth. */
export function fightRoutes(prisma) {
  const router = Router({ mergeParams: true });

  const route = handler => async (req, res) => {
    try {
      const campaign = await prisma.campaign.findUnique({ where: { id: req.params.id }, include: { characters: { where: { isRetired: false }, orderBy: { createdAt: 'asc' } } } });
      if (!campaign) return res.status(404).json({ error: 'Campaign not found' });
      const { id, role } = req.authUser;
      const runs = role === 'SUPER_DM' || (role === 'DM' && [campaign.dmId, campaign.createdById].includes(id));
      const plays = campaign.characters.some(c => c.userId === id && !c.isAiCharacter);
      // With a person as DM, the DM starts fights. With the AI, or nobody, the players can.
      const may = { run: runs, play: plays, start: runs || (plays && (campaign.isAiGame || !campaign.dmId)) };
      await handler(req, res, campaign, may);
    } catch (err) {
      console.error(`${req.method} fight error:`, err.message);
      res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
  };

  const view = (fight, user, may) => {
    if (!fight) return { fight: null, may };
    const hero = fight.status === 'active' ? current(fight.state) : null;
    const yours = Boolean(hero) && hero.ownerId === user.id && !hero.ai;
    const away = Date.now() - new Date(fight.turnAt).getTime() > AWAY_AFTER;
    return { fight: { id: fight.id, version: fight.version, status: fight.status, state: fight.state, turnAt: fight.turnAt, startedById: fight.startedById }, may: { ...may, act: yours, cover: Boolean(hero) && !yours && (may.run || (may.play && away)) } };
  };

  /** Everything a turn changes, saved together or not at all. */
  const save = async (tx, campaignId, state, userId, stash) => {
    if (stash) await tx.stash.update({ where: { campaignId }, data: stash });
    const at = Date.now();
    await tx.campaignPost.createMany({ data: postsFrom(state, userId).map((p, i) => ({ ...p, campaignId, createdAt: new Date(at + i) })) }); // 1 ms apart keeps them in order
    for (const { id, hp } of hpAfter(state)) await tx.character.updateMany({ where: { id, campaignId }, data: { hp } });
  };
  const over = state => state.status !== 'active';

  router.get('/', route(async (req, res, campaign, may) => {
    const fight = await prisma.fight.findFirst({ where: { campaignId: campaign.id }, orderBy: { createdAt: 'desc' } });
    res.json(view(fight, req.authUser, may));
  }));

  router.post('/', route(async (req, res, campaign, may) => {
    if (!may.start) return res.status(403).json({ error: 'Only the DM can start a fight in this campaign.' });
    const { monster, count: asked, place, told } = req.body ?? {};
    const rested = !campaign.isAiGame && (req.body?.rested ?? true); // in a solo game damage stays until the party sleeps
    const fair = asked === undefined; // the story started it, so make it tense but winnable
    if (typeof monster !== 'string' || !Object.hasOwn(MONSTERS, monster) || (!fair && (!Number.isInteger(asked) || asked < 1 || asked > MONSTERS[monster].most))) return res.status(400).json({ error: 'Pick a monster from the list.' });
    if (!campaign.characters.length) return res.status(400).json({ error: 'Nobody is in this campaign to fight.' });
    if (campaign.characters.length > MAX_PARTY) return res.status(400).json({ error: `A fight fits ${MAX_PARTY} characters.` });
    if (rested !== true && !campaign.characters.some(c => c.hp > 0)) return res.status(400).json({ error: 'Everyone is down. Get someone back on their feet first.' });
    const spellbook = await prisma.wikiEntry.findMany({ where: { category: 'Spells' } }).then(readSpells);
    const label = typeof req.body.label === 'string' ? req.body.label.replace(/[^\p{L}\p{N} '’-]/gu, '').trim().slice(0, 40) : '';
    const stash = await readStash(prisma, campaign.id);
    const setup = { characters: equip(campaign.characters, stash), spellbook, monster, rested: rested === true };
    const count = fair ? fairCount(setup, rng) : asked;
    const state = createFight({ ...setup, count, label, place: placeFor(monster, place), told: told === true, bag: stash ? { ...stash.items } : undefined }, rng);
    const books = settle(stash, state, rng);
    try {
      const fight = await prisma.$transaction(async tx => {
        // activeKey is unique, so a campaign can only have one fight going.
        const made = await tx.fight.create({ data: { campaignId: campaign.id, activeKey: over(state) ? null : campaign.id, startedById: req.authUser.id, status: state.status, state, turnAt: new Date() } });
        await save(tx, campaign.id, state, req.authUser.id, books);
        return made;
      });
      res.status(201).json(view(fight, req.authUser, may));
    } catch (err) {
      if (err.code === 'P2002') return res.status(409).json({ error: 'A fight is already going on.' });
      throw err;
    }
  }));

  const play = (pickTurn, allowed) => route(async (req, res, campaign, may) => {
    const fight = await prisma.fight.findUnique({ where: { activeKey: campaign.id } });
    if (!fight) return res.status(409).json({ error: 'That fight is over.' });
    if (req.body?.version !== fight.version) return res.status(409).json({ error: 'Someone else just took a turn. Have a look and try again.' });
    const seen = view(fight, req.authUser, may);
    if (!allowed(seen.may)) return res.status(403).json({ error: 'It is not your turn.' });
    const { error, ...state } = takeTurn(fight.state, pickTurn(fight.state, req.body), rng);
    if (error) return res.status(400).json({ error });
    const books = settle(await readStash(prisma, campaign.id), state, rng);
    const saved = await prisma.$transaction(async tx => {
      const data = { state, status: state.status, version: fight.version + 1, activeKey: over(state) ? null : campaign.id, turnAt: new Date() };
      // The version check makes a double tap, or two people at once, count only once.
      const { count } = await tx.fight.updateMany({ where: { id: fight.id, version: fight.version, status: 'active' }, data });
      if (!count) return null;
      await save(tx, campaign.id, state, req.authUser.id, books);
      return { ...fight, ...data };
    });
    if (!saved) return res.status(409).json({ error: 'Someone else just took a turn. Have a look and try again.' });
    res.json(view(saved, req.authUser, may));
  });

  router.post('/turn', play((_state, body) => ({ action: body.action, bonus: body.bonus, words: typeof body.words === 'string' ? body.words.trim().slice(0, WORDS_MAX) : '' }), may => may.act));
  router.post('/cover', play(state => autoTurn(state), may => may.cover));

  router.post('/stop', route(async (req, res, campaign, may) => {
    const fight = await prisma.fight.findUnique({ where: { activeKey: campaign.id } });
    if (!fight) return res.status(409).json({ error: 'That fight is over.' });
    if (!may.run && fight.startedById !== req.authUser.id) return res.status(403).json({ error: 'Only the DM or whoever started this fight can stop it.' });
    const { name, plural } = fight.state;
    const state = { ...fight.state, status: 'stopped', beats: [{ by: null, lines: [`The ${monstersOf(fight.state).length > 1 ? plural : name} slip${monstersOf(fight.state).length > 1 ? '' : 's'} away. The fight is called off.`] }] };
    const data = { state, status: 'stopped', activeKey: null, version: fight.version + 1, turnAt: new Date() };
    const done = await prisma.$transaction(async tx => {
      const { count } = await tx.fight.updateMany({ where: { id: fight.id, version: fight.version }, data });
      if (count) await save(tx, campaign.id, state, req.authUser.id);
      return count;
    });
    if (!done) return res.status(409).json({ error: 'Someone just took a turn. Try again.' });
    res.json(view({ ...fight, ...data }, req.authUser, may));
  }));

  return router;
}
