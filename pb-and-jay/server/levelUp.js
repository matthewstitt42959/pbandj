// Leveling up a campaign's party: everyone in this campaign, and nobody else's.
import { levelUpDbChar } from '../src/utils/characterUtils.js';

/** Returns { party: [{ id, name, from, level, hp, maxHp }] }, or { status, error }. The dead gain the level but stay dead. */
export async function levelUpParty(prisma, campaignId, user) {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, include: { characters: { where: { isRetired: false }, orderBy: { createdAt: 'asc' } } } });
  if (!campaign) return { status: 404, error: 'Campaign not found' };
  const runs = user.role === 'SUPER_DM' || [campaign.createdById, campaign.dmId].includes(user.id);
  if (!runs) return { status: 403, error: 'Only whoever runs this campaign can level up the party.' };
  if (await prisma.fight.findUnique({ where: { activeKey: campaignId } })) return { status: 409, error: 'Finish the fight first.' };
  const ready = campaign.characters.filter(c => c.level < 20);
  if (!ready.length) return { status: 400, error: campaign.characters.length ? 'Everyone is already level 20.' : 'Nobody is in this campaign yet.' };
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
