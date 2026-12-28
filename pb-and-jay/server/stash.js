// The party's gold, potions, gear and quest. The Dungeon Master tells the story; this keeps the
// books, so nothing here is decided by what the AI happens to write.
import { randomInt } from 'crypto';
import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { MONSTERS, XP } from '../src/data/monsters.js';
import { MOST_POTIONS, POTIONS, SEEK_TRADER, START_GOLD, buy, gearOf } from '../src/data/shop.js';
import { open } from './campaign.js';

const dice = () => randomInt(0, 2 ** 32) / 2 ** 32;
const plain = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
/** Posts that start with this are bookkeeping, not the Dungeon Master talking. */
export const QUEST_MARK = '📜';

/** A campaign's stash, made on first use. Null if it can't be read, so a fight still works without it. */
export async function readStash(prisma, campaignId) {
  try {
    const s = await prisma.stash.upsert({ where: { campaignId }, create: { campaignId, gold: START_GOLD }, update: {} });
    return { ...s, items: plain(s.items), gear: plain(s.gear), quest: s.quest ?? null };
  } catch (err) {
    console.error('Stash error:', err.message);
    return null;
  }
}

/** Who is selling after a DM reply: a name, null for nobody, undefined for no change. Going looking always works. */
export function traderAfter(scene, posts = []) {
  const lastDm = posts.findLastIndex(p => p.author === 'DM');
  const looking = posts.slice(lastDm + 1).some(p => String(p.content).includes(SEEK_TRADER));
  return looking && !scene.fight && !scene.trader ? 'A trader' : scene.trader;
}

/** Opens or closes the shop. */
export async function setTrader(prisma, campaignId, trader) {
  if (trader === undefined) return;
  await prisma.stash.update({ where: { campaignId }, data: { trader } }).catch(err => console.error('Trader error:', err.message));
}

/** Characters with their gear on, for src/data/fight.js. */
export const equip = (characters, stash) => characters.map(c => ({ ...c, gear: gearOf(stash?.gear[c.id]) }));

/** What a won fight pays: { gold, potion }. */
export function lootFor(state, rng = dice) {
  const foes = Object.values(state.units).filter(u => u.kind === 'monster');
  const xp = foes.reduce((n, m) => n + XP[MONSTERS[m.def].cr], 0);
  return { gold: Math.max(5, Math.round(xp * 0.15 * (0.8 + rng() * 0.4))), potion: rng() < 0.25 ? 'potion' : null };
}

/**
 * What a turn does to the stash: potions drunk, and pay and quest progress if the fight was just won.
 * Adds its own line to the fight's last post. Returns data for an update, or null for no change.
 */
export function settle(stash, state, rng = dice) {
  if (!stash) return null;
  const items = { ...stash.items, ...state.bag };
  if (state.status !== 'won') return state.bag ? { items } : null;
  const { gold, potion } = lootFor(state, rng);
  const found = potion && (items[potion] ?? 0) < MOST_POTIONS ? potion : null;
  if (found) items[found] = (items[found] ?? 0) + 1;
  const lines = [`💰 The party finds ${gold} gold${found ? ` and a ${POTIONS[found].name}` : ''}.`];
  const quest = stash.quest && stash.quest.have < stash.quest.need ? { ...stash.quest, have: stash.quest.have + 1 } : stash.quest;
  if (quest !== stash.quest) lines.push(`${QUEST_MARK} ${quest.title}: ${quest.have} of ${quest.need} fights won.${quest.have === quest.need ? ' Turn it in to get paid.' : ''}`);
  state.beats.push({ by: null, round: state.round, lines });
  return { items, gold: { increment: gold }, ...(quest && { quest }), version: { increment: 1 } };
}

// ── Quests ──────────────────────────────────────────────────────────────────
const SPARE = [
  { title: 'The Road Out', text: 'A convoy driver has a full tank and nobody brave enough to sit up front. Something keeps stopping the trucks.', goal: 'Clear the road so the convoy can leave.' },
  { title: 'Lights in the Mall', text: 'Someone is burning lamps in the dead mall every night. The last two people who went to look did not come back.', goal: 'Find out what lives in the mall, and end it.' },
  { title: 'What the Rip Left', text: 'A rip opened behind the water tower and closed again. It did not take everything back with it.', goal: 'Hunt down what came through.' },
  { title: 'A Debt in Teeth', text: 'The butcher pays by the tooth, no questions. She is running low, and she is not smiling about it.', goal: 'Bring down whatever is stalking the settlement.' },
];
const short = (v, max) => (typeof v === 'string' ? v.replace(/[[\]\n]+/g, ' ').trim().slice(0, max) : '');

export const questPrompt = (campaign, posts) => ({
  systemPrompt: `You write quests for a solo tabletop campaign set in Teraphobia: post-apocalyptic America, thirty years after rips opened to another world, Kimeria.
Campaign: ${campaign.name}
Setting: ${campaign.setting}

Write one quest that grows out of what just happened below: use its people, places and trouble. Someone in the story wants it done. It must be the kind of job that leads to a fight or two. Plain words, a little dry wit, no fantasy clichés.
Return ONLY JSON: {"title": "2 to 5 words", "text": "who asks, and why, in 1 or 2 short sentences", "goal": "what to do, in one short sentence", "size": 1, 2 or 3}
size is how many fights it should take.`,
  userPrompt: `The story so far:\n${posts.map(p => `[${p.author}] ${p.content}`).join('\n') || 'It has only just begun.'}`,
});

/** Turns the AI's answer (or nothing) into a quest the game can keep score of. */
export function questFrom(raw, party, rng = dice) {
  let q = null;
  try { q = JSON.parse(/\{[\s\S]*\}/.exec(raw ?? '')?.[0]); } catch { /* use a spare one */ }
  const spare = SPARE[Math.floor(rng() * SPARE.length)];
  const good = short(q?.title, 60) && short(q?.goal, 200);
  const need = good && [1, 2, 3].includes(Number(q.size)) ? Number(q.size) : 1 + Math.floor(rng() * 2);
  const level = party.reduce((n, c) => n + c.level, 0) / Math.max(1, party.length);
  const reward = Math.round((need * 30 * (1 + (level - 1) * 0.5)) / 5) * 5;
  return { ...(good ? { title: short(q.title, 60), text: short(q.text, 300), goal: short(q.goal, 200) } : spare), need, have: 0, reward };
}

/** What the Dungeon Master is told about all this. */
export function stashForDM(stash) {
  if (!stash) return '';
  const { quest } = stash;
  const bag = Object.entries(POTIONS).filter(([id]) => stash.items[id] > 0).map(([id, p]) => `${stash.items[id]} ${p.name}`).join(', ');
  return `## Gold, gear and the quest

The game keeps these books, not you. The party has ${stash.gold} gold and carries ${bag || 'no potions'}. Never say how much gold they gain, lose or have left, never hand out magic items, and never write a line that starts with 💰 or ${QUEST_MARK}. People can haggle, bribe and promise, but the shop and the quest are where gold really moves.
${quest ? `
CURRENT QUEST: ${quest.title}. ${quest.text} Goal: ${quest.goal} Progress: ${quest.have} of ${quest.need} fights won.
${quest.have >= quest.need ? 'It is done. Let whoever asked for it hear about it. Do not invent more steps.' : 'Let the story lean toward it: leave tracks, rumors and people who know something. The players may wander off; let them.'}` : ''}`;
}

// ── Routes ──────────────────────────────────────────────────────────────────
/** Mounted at /api/campaigns/:id/stash behind requireAuth. `ask` sends a prompt to the AI, or throws. */
export function stashRoutes(prisma, ask, quota = (_req, _res, next) => next()) {
  const router = Router({ mergeParams: true });
  // With a person running the game there is no story to read, so their shop is always open.
  const sellerIn = (campaign, stash) => (campaign.isAiGame ? stash.trader ?? null : 'Shop');
  const view = ({ gold, items, gear, quest, trader }, characters) => ({ gold, items, quest, trader, party: equip(characters, { gear }).map(c => ({ id: c.id, name: c.name, class: c.class, level: c.level, hp: c.hp, maxHp: c.maxHp, ac: c.ac, abilityScores: c.abilityScores, gear: c.gear })) });

  const route = (handler, calm = true) => async (req, res) => {
    try {
      const found = await open(prisma, req.params.id, req.authUser, calm);
      if (found.error) return res.status(found.status).json({ error: found.error });
      const stash = await readStash(prisma, req.params.id);
      if (!stash) return res.status(503).json({ error: 'The shop is closed right now. Please try again later.' });
      await handler(req, res, { ...stash, trader: sellerIn(found.campaign, stash) }, found);
    } catch (err) {
      console.error(`${req.method} stash error:`, err.message);
      res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
  };

  /** Saves a change and its log post together, unless something else changed the stash first. */
  const save = async (res, stash, data, { post, raised } = {}) => {
    const { campaignId, version } = stash;
    const done = await prisma.$transaction(async tx => {
      const { count } = await tx.stash.updateMany({ where: { campaignId, version }, data: { ...data, ...(data.quest === null && { quest: Prisma.DbNull }), version: version + 1 } });
      if (!count) return false;
      if (raised) await tx.character.updateMany({ where: { id: raised.id, campaignId, hp: { lte: 0 } }, data: { hp: Math.ceil(raised.maxHp / 2) } });
      if (post) await tx.campaignPost.create({ data: { campaignId, author: 'DM', type: 'dm', authorId: null, content: post } });
      return true;
    });
    if (!done) { res.status(409).json({ error: 'That was already done. Have a look and try again.' }); return null; }
    return { ...stash, ...data, version: version + 1 };
  };

  router.get('/', route((_req, res, stash, { characters }) => res.json(view(stash, characters)), false));

  router.post('/buy', route(async (req, res, stash, { characters }) => {
    if (!stash.trader && req.body?.kind !== 'raise') return res.status(409).json({ error: 'There is nobody selling here. Find a trader first.' });
    const { error, raised, said, ...data } = buy(stash, characters, req.body ?? {});
    if (error) return res.status(400).json({ error });
    const who = raised && characters.find(c => c.id === raised);
    const post = who && `They carry ${who.name} to the seam doctor, who takes the gold first and asks nothing. It takes until dark. Then ${who.name} coughs, and swears, and is back.\n\n✨ Healed: ${who.name} ${Math.ceil(who.maxHp / 2)}/${who.maxHp} HP`;
    const next = await save(res, stash, data, { post, raised: who });
    if (next) res.json({ ...view(next, characters.map(c => (c.id === raised ? { ...c, hp: Math.ceil(c.maxHp / 2) } : c))), said });
  }));

  router.post('/quest', quota, route(async (req, res, stash, { characters, campaign }) => {
    if (stash.quest) return res.status(409).json({ error: 'Finish or drop the quest you have first.' });
    const posts = await prisma.campaignPost.findMany({ where: { campaignId: campaign.id }, orderBy: { createdAt: 'desc' }, take: 12 });
    const raw = await ask(questPrompt(campaign, posts.reverse())).catch(err => { console.error('Quest AI error:', err.message); return ''; });
    const quest = questFrom(raw, characters);
    const next = await save(res, stash, { quest }, { post: `${QUEST_MARK} New quest: ${quest.title}\n${quest.text}\n${quest.goal}\nPays ${quest.reward} gold. Win ${quest.need} fight${quest.need > 1 ? 's' : ''} to finish it.` });
    if (next) res.status(201).json(view(next, characters));
  }));

  router.post('/quest/finish', route(async (_req, res, stash, { characters }) => {
    const { quest } = stash;
    if (!quest) return res.status(409).json({ error: 'There is no quest to turn in.' });
    if (quest.have < quest.need) return res.status(400).json({ error: `Not yet: ${quest.have} of ${quest.need} fights won.` });
    const next = await save(res, stash, { quest: null, gold: stash.gold + quest.reward }, { post: `${QUEST_MARK} Quest done: ${quest.title}\nThe party is paid ${quest.reward} gold.` });
    if (next) res.json(view(next, characters));
  }));

  router.post('/quest/drop', route(async (_req, res, stash, { characters }) => {
    if (!stash.quest) return res.status(409).json({ error: 'There is no quest to drop.' });
    const next = await save(res, stash, { quest: null }, { post: `${QUEST_MARK} Quest dropped: ${stash.quest.title}` });
    if (next) res.json(view(next, characters));
  }));

  return router;
}
