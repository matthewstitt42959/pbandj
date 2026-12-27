// One sign-in: people signed in to broken-archive.com don't need a second account here.
//
// Broken Archive's gateway (its platform/gateway.mjs) already knows who is signed in. It adds
// a signed `x-archive-identity` header to every request it passes on, and removes any that a
// browser sends. This file trusts that header, and nothing else, to say who someone is there.
//
// Broken Archive does not check that people own the email they sign up with, so a matching
// email alone never opens an existing PB & Jay account. It takes proof: already being signed in
// to it, or its password, once. After that the two are linked.
import { Buffer } from 'buffer';
import { Router } from 'express';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import bcrypt from 'bcryptjs';

export const IDENTITY_HEADER = 'x-archive-identity';

const identityKey = secret => createHmac('sha256', secret).update('archive-identity-v1').digest();

/** Who the gateway says this is: { id, email, name }, or null. */
export function readIdentity(header, secret, now = Date.now()) {
  if (!secret || typeof header !== 'string') return null;
  const [body, signature] = header.split('.');
  if (!body || !signature) return null;
  const expected = createHmac('sha256', identityKey(secret)).update(body).digest();
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const { id, email, name, exp } = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!id || !email || !(exp > now)) return null;
    return { id: String(id), email: String(email).trim().toLowerCase(), name: name ? String(name) : '' };
  } catch {
    return null;
  }
}

const cleanName = name => (typeof name === 'string' ? [...name.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim()].slice(0, 40).join('').trim() : '');
const handleFrom = name => name.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 18);

/** Mounted at /api/auth/archive. `bearerUserId(req)` is the PB & Jay account already signed in, if any. */
export function archiveAuthRoutes(prisma, { secret, signToken, safeUser, bearerUserId }) {
  const router = Router();
  const signedIn = (res, user, status = 200) => res.status(status).json({ archive: true, token: signToken(user), user: safeUser(user) });
  const linkedUser = async archiveId => (await prisma.archiveLink.findUnique({ where: { archiveId }, include: { user: true } }))?.user ?? null;

  const route = handler => async (req, res) => {
    const who = readIdentity(req.headers[IDENTITY_HEADER], secret);
    if (!who) return res.json({ archive: false });
    try {
      await handler(req, res, who);
    } catch (err) {
      if (err.code === 'P2002') { // two tabs at once, or that account is linked to someone else
        const user = await linkedUser(who.id).catch(() => null);
        return user ? signedIn(res, user) : res.status(409).json({ error: 'That account is already connected to someone else.' });
      }
      console.error('Archive sign-in error:', err.message);
      res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
  };

  // Asked on every page load. Signs in anyone already linked.
  router.post('/', route(async (req, res, who) => {
    const user = await linkedUser(who.id);
    if (user) return signedIn(res, user);
    const same = await prisma.user.findUnique({ where: { email: who.email } });
    if (same && bearerUserId(req) === same.id) {
      await prisma.archiveLink.create({ data: { archiveId: who.id, userId: same.id } });
      return signedIn(res, same);
    }
    res.json({ archive: true, name: cleanName(who.name), email: who.email, hasAccount: Boolean(same) });
  }));

  // New here: all we need is a name for the table.
  router.post('/start', route(async (req, res, who) => {
    const user = await linkedUser(who.id);
    if (user) return signedIn(res, user);
    const displayName = cleanName(req.body?.displayName);
    if (displayName.length < 2) return res.status(400).json({ error: 'Your name needs at least 2 letters.' });
    if (await prisma.user.findUnique({ where: { email: who.email } })) return res.status(409).json({ error: 'You already have a PB & Jay account with this email. Connect it with its password.', hasAccount: true });

    const base = handleFrom(displayName);
    const taken = base.length < 3 || await prisma.user.findUnique({ where: { username: base } });
    const username = taken ? `${base || 'player'}_${randomBytes(3).toString('hex').slice(0, 5)}` : base;
    const password = await bcrypt.hash(randomBytes(32).toString('hex'), 10); // nobody knows it; "Forgot password" can set a real one
    const created = await prisma.user.create({ data: { email: who.email, username, displayName, password, archiveLink: { create: { archiveId: who.id } } } });
    signedIn(res, created, 201);
  }));

  // Already played here before: prove it once, then never again.
  router.post('/connect', route(async (req, res, who) => {
    const linked = await linkedUser(who.id);
    if (linked) return signedIn(res, linked);
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const user = email && password ? await prisma.user.findUnique({ where: { email } }) : null;
    if (!user || !(await bcrypt.compare(password, user.password))) return res.status(401).json({ error: 'That email or password is not right.' });
    await prisma.archiveLink.create({ data: { archiveId: who.id, userId: user.id } });
    signedIn(res, user);
  }));

  return router;
}
