import { Router } from 'express';
import { LIMITS, cleanRecipe } from './bossRecipe.js';

/** Player-made bosses: make, change, share, fight. Mounted at /api/bosses behind requireAuth. */
export function bossRoutes(prisma) {
  const router = Router();
  const withAuthor = { createdBy: { select: { displayName: true, username: true } } };

  // Only what a player may see: never the maker's id or email.
  const view = (boss, user) => ({
    id: boss.id, recipe: boss.recipe, isShared: boss.isShared, fights: boss.fights, kills: boss.kills,
    author: boss.createdBy?.displayName || boss.createdBy?.username || 'Unknown',
    mine: boss.createdById === user.id,
    canDelete: boss.createdById === user.id || user.role === 'SUPER_DM',
  });

  const route = handler => async (req, res) => {
    try {
      await handler(req, res);
    } catch (err) {
      console.error(`${req.method} /api/bosses error:`, err.message);
      res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
  };

  router.get('/', route(async (req, res) => {
    const bosses = await prisma.boss.findMany({
      where: { OR: [{ createdById: req.authUser.id }, { isShared: true }] },
      include: withAuthor, orderBy: { createdAt: 'desc' }, take: 200,
    });
    res.json(bosses.map(b => view(b, req.authUser)));
  }));

  router.post('/', route(async (req, res) => {
    const { recipe, error } = cleanRecipe(req.body?.recipe);
    if (error) return res.status(400).json({ error });
    const count = await prisma.boss.count({ where: { createdById: req.authUser.id } });
    if (count >= LIMITS.bossesPerPlayer) return res.status(409).json({ error: `You can keep ${LIMITS.bossesPerPlayer} bosses. Delete one to make room.` });
    const boss = await prisma.boss.create({
      data: { recipe, isShared: req.body.isShared === true, createdById: req.authUser.id }, include: withAuthor,
    });
    res.status(201).json(view(boss, req.authUser));
  }));

  router.put('/:id', route(async (req, res) => {
    const { recipe, error } = cleanRecipe(req.body?.recipe);
    if (error) return res.status(400).json({ error });
    const mine = await prisma.boss.findFirst({ where: { id: req.params.id, createdById: req.authUser.id } });
    if (!mine) return res.status(404).json({ error: 'Boss not found' });
    const boss = await prisma.boss.update({ where: { id: mine.id }, data: { recipe, isShared: req.body.isShared === true }, include: withAuthor });
    res.json(view(boss, req.authUser));
  }));

  // Makers delete their own; SUPER_DM can remove anyone's.
  router.delete('/:id', route(async (req, res) => {
    const boss = await prisma.boss.findUnique({ where: { id: req.params.id } });
    if (!boss || !(boss.createdById === req.authUser.id || (req.authUser.role === 'SUPER_DM' && boss.isShared))) return res.status(404).json({ error: 'Boss not found' });
    await prisma.boss.delete({ where: { id: boss.id } });
    res.json({ ok: true });
  }));

  // A finished fight. The browser reports it, so it's a scoreboard for fun and nothing hangs on it.
  // Fights against your own boss don't count.
  router.post('/:id/fights', route(async (req, res) => {
    const boss = await prisma.boss.findFirst({ where: { id: req.params.id, isShared: true, NOT: { createdById: req.authUser.id } } });
    if (boss) await prisma.boss.update({ where: { id: boss.id }, data: { fights: { increment: 1 }, ...(req.body?.bossWon === true && { kills: { increment: 1 } }) } });
    res.json({ ok: true });
  }));

  return router;
}
