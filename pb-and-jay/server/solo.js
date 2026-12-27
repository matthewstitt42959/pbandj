// A campaign run by the AI Dungeon Master is a solo game: one person, their characters, and the AI.
// Nobody else can see it, join it or write in it.
import { requireAuth } from './auth-middleware.js';

const owns = (campaign, user) => [campaign.createdById, campaign.dmId].includes(user.id);

/** Goes in front of every /api/campaigns/:id route. */
export const soloGuard = prisma => async (req, res, next) => {
  try {
    const campaign = await prisma.campaign.findUnique({ where: { id: req.params.id }, select: { isAiGame: true, createdById: true, dmId: true } });
    if (!campaign?.isAiGame) return next();
    return requireAuth(req, res, async () => {
      try {
        const { id, role } = req.authUser;
        if (role === 'SUPER_DM' || owns(campaign, req.authUser)) return next();
        const playing = await prisma.character.findFirst({ where: { userId: id, campaignId: req.params.id, isRetired: false } });
        return playing ? next() : res.status(404).json({ error: 'Campaign not found' });
      } catch (err) { return next(err); }
    });
  } catch (err) { return next(err); }
};

/** Why this character can't be put in this campaign, or null. Only your own characters go in your solo game. */
export async function soloRefusal(prisma, campaignId, character, user) {
  const campaign = campaignId && await prisma.campaign.findUnique({ where: { id: campaignId }, select: { isAiGame: true, createdById: true, dmId: true } });
  if (!campaign?.isAiGame) return null;
  if (character.userId === user.id && (user.role === 'SUPER_DM' || owns(campaign, user))) return null;
  return 'This is a solo campaign. Only its owner can add characters, and only their own.';
}
