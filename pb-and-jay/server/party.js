// Things that happen to a whole campaign's party at once, at the tap of a button: leveling up and a
// night's sleep. Only this campaign's characters, and never in the middle of a fight.
import { levelUpDbChar } from '../src/utils/characterUtils.js';
import { restParty } from './fights.js';

const NIGHTS = [
  'They find a door that still shuts and push something heavy against it. Someone takes the first watch. Nobody has to take the second. It is morning.',
  'No fire, no talking, boots on. Somewhere in the dark the breathing slows down, one after another. Then there is light under the door, and it is only the sun.',
  'It is not a good place to sleep. They sleep anyway, all night, like people who have earned it. Morning comes up grey and quiet.',
];

/** The campaign with its party, or { status, error } if this person can't do that now. */
async function open(prisma, campaignId, user) {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, include: { characters: { where: { isRetired: false }, orderBy: { createdAt: 'asc' } } } });
  if (!campaign) return { status: 404, error: 'Campaign not found' };
  const runs = user.role === 'SUPER_DM' || [campaign.createdById, campaign.dmId].includes(user.id);
  if (!runs) return { status: 403, error: 'Only whoever runs this campaign can do that.' };
  if (await prisma.fight.findUnique({ where: { activeKey: campaignId } })) return { status: 409, error: 'Finish the fight first.' };
  if (!campaign.characters.length) return { status: 400, error: 'Nobody is in this campaign yet.' };
  return { characters: campaign.characters };
}

/** Returns { party: [{ id, name, from, level, hp, maxHp }] }, or { status, error }. The dead gain the level but stay dead. */
export async function levelUpParty(prisma, campaignId, user) {
  const { characters, ...no } = await open(prisma, campaignId, user);
  if (!characters) return no;
  const ready = characters.filter(c => c.level < 20);
  if (!ready.length) return { status: 400, error: 'Everyone is already level 20.' };
  const party = await prisma.$transaction(async tx => {
    const done = [];
    for (const c of ready) {
      const up = levelUpDbChar(c);
      const data = { ...up, hp: c.hp > 0 ? up.hp : 0 };
      // Only from the level we saw, so a double tap counts once.
      const { count } = await tx.character.updateMany({ where: { id: c.id, level: c.level }, data });
      if (count) done.push({ id: c.id, name: c.name, from: c.level, ...data });
    }
    return done;
  });
  return { party };
}

/** The ✨ line that tells players whose HP went up. */
export const healedLine = (word, healed) => (healed.length ? `\n\n✨ ${word}: ${healed.map(c => `${c.name} ${c.hp}/${c.maxHp} HP`).join(', ')}` : '');

/** A whole night's sleep, written into the log. Everyone but the dead wakes up at full HP. Returns {} or { status, error }. */
export async function sleepParty(prisma, campaignId, user, pick = Math.random) {
  const { characters, ...no } = await open(prisma, campaignId, user);
  if (!characters) return no;
  if (!characters.some(c => c.hp > 0)) return { status: 400, error: 'Sleep will not bring back the dead. Ask the story for help.' };
  await prisma.$transaction(async tx => {
    const line = healedLine('Rested', await restParty(tx, characters)) || '\n\n✨ Rested: everyone was already at full HP';
    await tx.campaignPost.create({ data: { campaignId, author: 'DM', type: 'dm', authorId: null, content: NIGHTS[Math.floor(pick() * NIGHTS.length)] + line } });
  });
  return {};
}
