/** The campaign and its party, or { status, error } if this person can't change it now. `calm`: not during a fight. */
export async function open(prisma, campaignId, user, calm = true) {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, include: { characters: { where: { isRetired: false }, orderBy: { createdAt: 'asc' } } } });
  if (!campaign) return { status: 404, error: 'Campaign not found' };
  const runs = user.role === 'SUPER_DM' || [campaign.createdById, campaign.dmId].includes(user.id);
  if (!runs) return { status: 403, error: 'Only whoever runs this campaign can do that.' };
  if (calm && await prisma.fight.findUnique({ where: { activeKey: campaignId } })) return { status: 409, error: 'Finish the fight first.' };
  if (!campaign.characters.length) return { status: 400, error: 'Nobody is in this campaign yet.' };
  return { campaign, characters: campaign.characters };
}
