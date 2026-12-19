import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { buildDMPrompt } from './dmPrompt.js';
import { buildPlayerPrompt } from './playerPrompt.js';
import { parseWorldFacts } from './parseWorldFacts.js';
import { createHmac, randomBytes } from 'crypto';
import { getProvider, listProviders } from './providers/index.js';
import prisma from './prisma.js';
import { requireAuth } from './auth-middleware.js';
import { assertSessionSecret, getSessionSecret } from './secret.js';
import { signSessionToken, verifySessionToken } from './tokens.js';
import { buildCorsOptions } from './cors-config.js';
import { newVerificationFields, isVerifyTokenUsable, publicUser } from './verification.js';
import { rateLimit } from 'express-rate-limit';
import { requireAiQuota } from './aiUsage.js';
import bcrypt from 'bcryptjs';
import { sendDmPostNotification, sendMembershipConfirmation, sendPasswordResetEmail, sendVerificationEmail, isEmailEnabled } from './email.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.join(__dirname, '..', 'dist');
const isProduction = process.env.NODE_ENV === 'production';

dotenv.config({ path: path.join(__dirname, '..', '.env') });
assertSessionSecret(); // fail fast: no fallback secret

const app = express();
const PORT = process.env.PORT || 3001;

// --- AI DM auth ---
function makeToken(password) {
  return createHmac('sha256', getSessionSecret()).update(password).digest('hex');
}

// DB-first password lookup with 30s in-memory cache
let _pwCache = { value: undefined, ts: 0 };
async function getAiPassword() {
  if (Date.now() - _pwCache.ts < 30000) return _pwCache.value;
  try {
    const row = await prisma.setting.findUnique({ where: { key: 'AI_DM_PASSWORD' } });
    _pwCache = { value: row?.value ?? process.env.AI_DM_PASSWORD ?? null, ts: Date.now() };
  } catch {
    _pwCache = { value: process.env.AI_DM_PASSWORD ?? null, ts: Date.now() };
  }
  return _pwCache.value;
}
function invalidatePasswordCache() { _pwCache.ts = 0; }

function validateAiToken(token, password) {
  if (!password) return true;
  if (!token) return false;
  return token === makeToken(password);
}

async function requireAiAuth(req, res, next) {
  const password = await getAiPassword();
  if (!password) return next();
  if (!validateAiToken(req.headers['x-ai-token'], password)) {
    return res.status(401).json({ error: 'AI DM requires authentication', code: 'UNAUTHORIZED' });
  }
  next();
}

// Render terminates TLS in front of us; trust one proxy hop so rate limiting sees real client IPs.
app.set('trust proxy', 1);
app.use(cors(buildCorsOptions()));
app.use(express.json({ limit: '1mb' }));

function buildUserPrompt(posts) {
  const recent = (posts ?? []).slice(-8);
  const lastPlayerPosts = recent.filter(p => p.type !== 'dm');

  if (lastPlayerPosts.length === 0) {
    return 'Start the session. Set the opening scene — vivid but brief. End somewhere that makes them want to act.';
  }

  const actionLines = lastPlayerPosts
    .map(p => `${p.author}: "${p.content}"`)
    .join('\n');

  return `The party just acted:\n${actionLines}\n\nWrite the DM response. React directly to what they did. Match their energy — short posts get short responses. Do not contradict or override any player action.`;
}

// --- Custom auth (email + password) ---
const signToken = signSessionToken;
const safeUser = publicUser;

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts — please wait a few minutes and try again' },
});
const resendLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many verification emails requested — please try again later' },
});
app.use('/api/auth', authLimiter);

async function issueVerificationEmail(user) {
  const fields = newVerificationFields();
  await prisma.user.update({ where: { id: user.id }, data: fields });
  if (!isEmailEnabled()) return;
  const appUrl = process.env.APP_URL || 'http://localhost:5173';
  sendVerificationEmail({
    email: user.email,
    displayName: user.displayName,
    verifyUrl: `${appUrl}/auth/verify?token=${fields.verifyToken}`,
  }).catch(err => console.error('Verification email error:', err.message));
}

app.post('/api/auth/register', async (req, res) => {
  const { email, password, username, displayName } = req.body;
  if (!email || !password || !username || !displayName) {
    return res.status(400).json({ error: 'All fields are required' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }
  const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (cleanUsername.length < 3) {
    return res.status(400).json({ error: 'Username must be at least 3 characters (letters, numbers, underscores)' });
  }
  try {
    const hash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: { email: email.trim().toLowerCase(), password: hash, username: cleanUsername, displayName: displayName.trim() },
    });
    // Verification must never block registration or play.
    await issueVerificationEmail(user).catch(err => console.error('Verification setup error:', err.message));
    res.status(201).json({ token: signToken(user), user: safeUser(user) });
  } catch (err) {
    if (err.code === 'P2002') {
      const field = err.meta?.target?.includes('email') ? 'email' : 'username';
      return res.status(409).json({ error: `That ${field} is already in use` });
    }
    console.error('Register error:', err.message);
    res.status(500).json({ error: 'Registration failed — please try again' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });
  try {
    const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    res.json({ token: signToken(user), user: safeUser(user) });
  } catch (err) {
    console.error('Login error:', err.message);
    res.status(500).json({ error: 'Login failed — please try again' });
  }
});

const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour

app.post('/api/auth/forgot-password', async (req, res) => {
  const email = (req.body.email ?? '').trim().toLowerCase();
  if (!email) return res.status(400).json({ error: 'Email is required' });

  try {
    const user = await prisma.user.findUnique({ where: { email } });

    // Always respond the same way whether or not the email exists, so this
    // endpoint can't be used to check which emails have accounts.
    if (user && isEmailEnabled()) {
      const resetToken = randomBytes(32).toString('hex');
      await prisma.user.update({
        where: { id: user.id },
        data: { resetToken, resetTokenExpiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS) },
      });

      const appUrl = process.env.APP_URL || 'http://localhost:5173';
      sendPasswordResetEmail({
        email: user.email,
        displayName: user.displayName,
        resetUrl: `${appUrl}/auth/reset?token=${resetToken}`,
      }).catch(err => console.error('Password reset email error:', err.message));
    }

    res.json({ ok: true });
  } catch (err) {
    console.error('Forgot-password error:', err.message);
    res.status(500).json({ error: 'Something went wrong — please try again' });
  }
});

app.post('/api/auth/reset-password', async (req, res) => {
  const { token, password } = req.body;
  if (!token || !password) return res.status(400).json({ error: 'Token and password are required' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });

  try {
    const user = await prisma.user.findUnique({ where: { resetToken: token } });
    if (!user || !user.resetTokenExpiresAt || user.resetTokenExpiresAt < new Date()) {
      return res.status(400).json({ error: 'This reset link is invalid or has expired — request a new one' });
    }

    const hash = await bcrypt.hash(password, 10);
    await prisma.user.update({
      where: { id: user.id },
      data: { password: hash, resetToken: null, resetTokenExpiresAt: null },
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Reset-password error:', err.message);
    res.status(500).json({ error: 'Something went wrong — please try again' });
  }
});

app.get('/api/auth/verify-email', async (req, res) => {
  // Read-only check so mail scanners that prefetch links can't burn the token.
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  if (!token) return res.status(400).json({ error: 'Token is required' });
  try {
    const user = await prisma.user.findUnique({ where: { verifyToken: token } });
    res.json({ valid: isVerifyTokenUsable(user) });
  } catch (err) {
    console.error('Verify-email check error:', err.message);
    res.status(500).json({ error: 'Something went wrong — please try again' });
  }
});

app.post('/api/auth/verify-email', async (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token : '';
  if (!token) return res.status(400).json({ error: 'Token is required' });
  try {
    const user = await prisma.user.findUnique({ where: { verifyToken: token } });
    if (!isVerifyTokenUsable(user)) {
      return res.status(400).json({ error: 'This verification link is invalid or has expired — request a new one' });
    }
    await prisma.user.update({
      where: { id: user.id },
      data: { emailVerifiedAt: new Date(), verifyToken: null, verifyTokenExpiresAt: null },
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('Verify-email error:', err.message);
    res.status(500).json({ error: 'Something went wrong — please try again' });
  }
});

app.post('/api/auth/resend-verification', resendLimiter, requireAuth, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.authUser.id } });
    if (!user) return res.status(404).json({ error: 'Profile not found' });
    if (user.emailVerifiedAt) return res.json({ ok: true, alreadyVerified: true });
    await issueVerificationEmail(user);
    res.json({ ok: true });
  } catch (err) {
    console.error('Resend-verification error:', err.message);
    res.status(500).json({ error: 'Something went wrong — please try again' });
  }
});

// Re-issue a session token from current DB state (e.g. after verifying email,
// so the emailVerified claim is up to date without a full sign-in).
app.post('/api/auth/refresh', requireAuth, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.authUser.id } });
    if (!user) return res.status(401).json({ error: 'Session expired — please sign in again' });
    res.json({ token: signToken(user), user: safeUser(user) });
  } catch (err) {
    console.error('Refresh error:', err.message);
    res.status(500).json({ error: 'Something went wrong — please try again' });
  }
});

// --- AI DM paywall unlock ---
app.post('/api/auth/unlock', async (req, res) => {
  const password = await getAiPassword();
  if (!password) return res.json({ token: 'open' });
  if (req.body.password !== password) {
    return res.status(401).json({ error: 'Incorrect access code' });
  }
  res.json({ token: makeToken(password) });
});

app.post('/api/dm/respond', requireAiAuth, requireAuth, requireAiQuota(prisma), async (req, res) => {
  let provider;
  try {
    provider = getProvider();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }

  if (!provider.isConfigured()) {
    return res.status(503).json({
      error: `No API key configured. Add ${provider.envKey} to your .env file.`,
      provider: provider.id,
    });
  }

  const { campaign, posts, characters, worldFacts } = req.body;

  try {
    const wikiEntries = await prisma.wikiEntry.findMany({ orderBy: [{ category: 'asc' }, { title: 'asc' }] });
    const { raw } = await provider.generateDMResponse({
      systemPrompt: buildDMPrompt({ campaign, posts, characters, worldFacts, wikiEntries }),
      userPrompt: buildUserPrompt(posts),
    });

    const { narrative, facts } = parseWorldFacts(raw);
    res.json({ narrative, facts, provider: provider.id });
  } catch (err) {
    console.error(`DM API error (${provider.id}):`, err.message);
    res.status(502).json({ error: err.message, provider: provider.id });
  }
});

app.post('/api/player/respond', requireAiAuth, requireAuth, requireAiQuota(prisma), async (req, res) => {
  let provider;
  try {
    provider = getProvider();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }

  if (!provider.isConfigured()) {
    return res.status(503).json({
      error: `No API key configured. Add ${provider.envKey} to your .env file.`,
      provider: provider.id,
    });
  }

  const { character, campaign, posts, characters, worldFacts } = req.body;

  try {
    const { raw } = await provider.generateDMResponse({
      systemPrompt: buildPlayerPrompt({ character, campaign, posts, characters, worldFacts }),
      userPrompt: `It is ${character.name}'s turn. What does ${character.name} do or say?`,
    });

    res.json({ action: raw.trim(), provider: provider.id });
  } catch (err) {
    console.error(`Player API error (${provider.id}):`, err.message);
    res.status(502).json({ error: err.message, provider: provider.id });
  }
});

function getRequestUserId(req) {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) return null;
  try {
    const payload = verifySessionToken(auth.slice(7));
    return payload.userId ?? null;
  } catch { return null; }
}

app.get('/api/game', async (req, res) => {
  try {
    const userId = getRequestUserId(req);
    if (userId) {
      const cId = req.query.campaign;
      // Per-campaign slot when ?campaign=<id> is provided; otherwise fall back to global slot
      const key = cId ? `${userId}:${cId}` : userId;
      const game = await prisma.userGame.findUnique({ where: { userId: key } });
      if (game) return res.json({ state: game.state });
      // Per-campaign slot not found — fall back to legacy global slot if it matches this campaign
      if (cId) {
        const legacy = await prisma.userGame.findUnique({ where: { userId } });
        if (legacy?.state?.campaign?.id === cId) return res.json({ state: legacy.state });
      }
      return res.json({ state: null });
    }
    const game = await prisma.game.findUnique({ where: { id: 'singleton' } });
    res.json({ state: game?.state ?? null });
  } catch (err) {
    console.error('Game load error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/game', async (req, res) => {
  const { state } = req.body;
  if (!state) return res.status(400).json({ error: 'Missing state' });
  try {
    const userId = getRequestUserId(req);
    if (userId) {
      const cId = req.query.campaign;
      const key = cId ? `${userId}:${cId}` : userId;
      await prisma.userGame.upsert({
        where: { userId: key },
        update: { state },
        create: { userId: key, state },
      });
      return res.json({ ok: true });
    }
    await prisma.game.upsert({
      where: { id: 'singleton' },
      update: { state },
      create: { id: 'singleton', state },
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('Game save error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// --- User profile endpoints ---

app.get('/api/users/me', requireAuth, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.authUser.id },
      include: { characters: { where: { isAiCharacter: false }, orderBy: { createdAt: 'desc' } } },
    });
    if (!user) return res.status(404).json({ error: 'Profile not found' });
    res.json(safeUser(user));
  } catch (err) {
    console.error('GET /api/users/me error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/users/me', requireAuth, async (req, res) => {
  const { username, displayName } = req.body;
  if (!username || !displayName) {
    return res.status(400).json({ error: 'username and displayName are required' });
  }
  try {
    const user = await prisma.user.create({
      data: { id: req.authUser.id, email: req.authUser.email, username, displayName },
    });
    res.status(201).json(user);
  } catch (err) {
    if (err.code === 'P2002') {
      return res.status(409).json({ error: 'Username already taken — please choose another' });
    }
    console.error('POST /api/users/me error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/users/me', requireAuth, async (req, res) => {
  const { emailUpdates } = req.body;
  if (typeof emailUpdates !== 'boolean') {
    return res.status(400).json({ error: 'emailUpdates must be a boolean' });
  }
  try {
    const user = await prisma.user.update({
      where: { id: req.authUser.id },
      data: { emailUpdates },
    });
    res.json(safeUser(user));
  } catch (err) {
    console.error('PATCH /api/users/me error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/users/me/password', requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: 'Current and new password are required' });
  }
  if (newPassword.length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters' });
  }
  try {
    const user = await prisma.user.findUnique({ where: { id: req.authUser.id } });
    if (!user || !(await bcrypt.compare(currentPassword, user.password))) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }
    const hash = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({ where: { id: user.id }, data: { password: hash } });
    res.json({ ok: true });
  } catch (err) {
    console.error('POST /api/users/me/password error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// --- Character endpoints ---

app.get('/api/characters', requireAuth, async (req, res) => {
  try {
    const characters = await prisma.character.findMany({
      where: { userId: req.authUser.id, isAiCharacter: false },
      orderBy: [{ isRetired: 'asc' }, { createdAt: 'desc' }],
    });
    res.json(characters);
  } catch (err) {
    console.error('GET /api/characters error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/characters/:id', requireAuth, async (req, res) => {
  try {
    const character = await prisma.character.findFirst({
      where: { id: req.params.id, userId: req.authUser.id },
    });
    if (!character) return res.status(404).json({ error: 'Character not found' });
    res.json(character);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/characters', requireAuth, async (req, res) => {
  const { name, pronouns, species, class: charClass, subclass, background, backstory,
    level, abilityScores, hp, maxHp, ac, skills, spells, speciesTrait, fightingStyle, feats } = req.body;

  if (!name || !species || !charClass || !background || !abilityScores || hp == null || maxHp == null) {
    return res.status(400).json({ error: 'Missing required character fields' });
  }

  // Enforce 2-character limit — scoped to the player's own personal characters,
  // matching GET /api/characters. AI companions generated for a DM's campaign
  // (isAiCharacter: true) share the DM's userId but aren't visible or retireable
  // from the dashboard, so they must not count against this cap.
  const activeCount = await prisma.character.count({
    where: { userId: req.authUser.id, isRetired: false, isAiCharacter: false },
  });
  if (activeCount >= 2) {
    return res.status(409).json({ error: 'You can have at most 2 active characters. Retire one first.' });
  }

  try {
    const character = await prisma.character.create({
      data: {
        userId: req.authUser.id,
        name, pronouns: pronouns || 'they/them', species,
        class: charClass,
        subclass: subclass || null,
        background, backstory,
        level: level ?? 1,
        abilityScores,
        hp, maxHp,
        ac: ac ?? 10,
        skills: skills ?? {},
        inventory: [],
        spells: spells ?? [],
        conditions: [],
        speciesTrait: speciesTrait || null,
        fightingStyle: fightingStyle || null,
        feats: feats ?? [],
      },
    });
    res.status(201).json(character);
  } catch (err) {
    console.error('POST /api/characters error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/characters/:id', requireAuth, async (req, res) => {
  try {
    const existing = await prisma.character.findFirst({
      where: { id: req.params.id, userId: req.authUser.id },
    });
    if (!existing) return res.status(404).json({ error: 'Character not found' });

    const updated = await prisma.character.update({
      where: { id: req.params.id },
      data: req.body,
    });
    res.json(updated);
  } catch (err) {
    console.error('PATCH /api/characters/:id error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/characters/:id/retire', requireAuth, async (req, res) => {
  try {
    const existing = await prisma.character.findFirst({
      where: { id: req.params.id, userId: req.authUser.id },
    });
    if (!existing) return res.status(404).json({ error: 'Character not found' });

    const updated = await prisma.character.update({
      where: { id: req.params.id },
      data: { isRetired: true, retiredAt: new Date() },
    });
    res.json(updated);
  } catch (err) {
    console.error('POST /api/characters/:id/retire error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GM-only: bring a retired character back to active status. Players can retire
// their own characters freely (see /retire above), but reversing that is a
// GM call, so this is scoped by role rather than by ownership.
app.post('/api/characters/:id/unretire', requireAuth, async (req, res) => {
  if (req.authUser.role === 'PLAYER') return res.status(403).json({ error: 'DM access required' });
  try {
    const existing = await prisma.character.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Character not found' });
    const updated = await prisma.character.update({
      where: { id: req.params.id },
      data: { isRetired: false, retiredAt: null },
    });
    res.json(updated);
  } catch (err) {
    console.error('POST /api/characters/:id/unretire error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Delete a character outright. Owners can delete their own; SUPER_DM can
// delete anyone's (cleaning up test/orphaned characters from the roster).
app.delete('/api/characters/:id', requireAuth, async (req, res) => {
  try {
    const existing = await prisma.character.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Character not found' });
    const isOwner = existing.userId === req.authUser.id;
    if (!isOwner && req.authUser.role !== 'SUPER_DM') {
      return res.status(403).json({ error: 'Not authorized to delete this character' });
    }
    await prisma.character.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  } catch (err) {
    console.error('DELETE /api/characters/:id error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/characters/:id/assign', requireAuth, async (req, res) => {
  const { campaignId } = req.body;
  try {
    const existing = await prisma.character.findFirst({
      where: { id: req.params.id, userId: req.authUser.id },
    });
    if (!existing) return res.status(404).json({ error: 'Character not found' });
    const updated = await prisma.character.update({
      where: { id: req.params.id },
      data: { campaignId: campaignId ?? 'singleton' },
    });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const HIT_DICE = {
  barbarian: 12, fighter: 10, paladin: 10, ranger: 10,
  monk: 8, cleric: 8, druid: 8, rogue: 8, warlock: 8, bard: 8,
  sorcerer: 6, wizard: 6,
};
function serverHitDie(cls) { return HIT_DICE[cls?.toLowerCase()] ?? 8; }

// DM-only: level up all characters currently assigned to the campaign
app.post('/api/campaign/levelup', requireAuth, async (req, res) => {
  if (req.authUser.role === 'PLAYER') {
    return res.status(403).json({ error: 'DM access required' });
  }
  try {
    const assigned = await prisma.character.findMany({
      where: { campaignId: { not: null }, isRetired: false },
    });
    const updates = await Promise.all(
      assigned.map(async (char) => {
        const hitDie = serverHitDie(char.class);
        const conScore = char.abilityScores?.con ?? 10;
        const conMod = Math.floor((conScore - 10) / 2);
        const gain = Math.max(1, Math.floor(hitDie / 2) + 1 + conMod);
        return prisma.character.update({
          where: { id: char.id },
          data: { level: char.level + 1, maxHp: char.maxHp + gain, hp: char.hp + gain },
        });
      })
    );
    res.json({ leveled: updates.length, characters: updates });
  } catch (err) {
    console.error('Level up error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/characters/:id/unassign', requireAuth, async (req, res) => {
  try {
    const existing = await prisma.character.findFirst({
      where: { id: req.params.id, userId: req.authUser.id },
    });
    if (!existing) return res.status(404).json({ error: 'Character not found' });
    const updated = await prisma.character.update({
      where: { id: req.params.id },
      data: { campaignId: null },
    });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Campaign endpoints ────────────────────────────────────────────────────────

const CAMPAIGN_SELECT = {
  id: true, name: true, setting: true, openingScene: true,
  hooks: true, npcs: true, dmNotes: true, status: true, isActive: true,
  isAiGame: true,
  rejectedNote: true, approvedAt: true, createdAt: true, updatedAt: true,
  createdBy: { select: { id: true, username: true, displayName: true } },
  approvedBy: { select: { id: true, username: true, displayName: true } },
  dm:          { select: { id: true, username: true, displayName: true } },
};

const MAX_ACTIVE_CAMPAIGNS = 5;

function canEditCampaign(campaign, authUser) {
  if (authUser.role === 'SUPER_DM') return true;
  if (authUser.role === 'DM' && campaign.createdById === authUser.id) return true;
  return false;
}

// Browse active campaigns — all authenticated users (players request to join here)
app.get('/api/campaigns/browse', requireAuth, async (req, res) => {
  try {
    const userId = req.authUser.id;
    const campaigns = await prisma.campaign.findMany({
      where: { isActive: true, status: 'APPROVED' },
      select: {
        id: true, name: true, setting: true, isAiGame: true, isActive: true,
        dm: { select: { displayName: true, username: true } },
        _count: { select: { characters: true } },
      },
      orderBy: { name: 'asc' },
    });
    const [userChars, userRequests] = await Promise.all([
      prisma.character.findMany({ where: { userId, isRetired: false, campaignId: { not: null } }, select: { campaignId: true } }),
      prisma.campaignJoinRequest.findMany({ where: { userId }, select: { campaignId: true, status: true } }),
    ]);
    const memberOf = new Set(userChars.map(c => c.campaignId));
    const requestMap = Object.fromEntries(userRequests.map(r => [r.campaignId, r.status]));
    res.json(campaigns.map(c => ({
      ...c,
      isMember: memberOf.has(c.id),
      joinStatus: requestMap[c.id] ?? null,
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Active campaign — auth-aware: returns the campaign the user's character is in, or first active
app.get('/api/campaigns/active', async (req, res) => {
  try {
    const userId = getRequestUserId(req);
    if (userId) {
      // Player: return the active campaign their character is assigned to
      const char = await prisma.character.findFirst({
        where: { userId, isRetired: false, campaign: { isActive: true } },
        include: { campaign: { select: CAMPAIGN_SELECT } },
      });
      if (char?.campaign) return res.json(char.campaign);
      // DM: return the first active campaign they run
      const dmCampaign = await prisma.campaign.findFirst({
        where: { isActive: true, dmId: userId },
        select: CAMPAIGN_SELECT,
      });
      if (dmCampaign) return res.json(dmCampaign);
    }
    // Fallback: first active campaign
    const campaign = await prisma.campaign.findFirst({
      where: { isActive: true },
      select: CAMPAIGN_SELECT,
    });
    res.json(campaign ?? null);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Activate a campaign (SUPER_DM only) — max MAX_ACTIVE_CAMPAIGNS can be active at once
app.post('/api/campaigns/:id/activate', requireAuth, async (req, res) => {
  if (req.authUser.role !== 'SUPER_DM') return res.status(403).json({ error: 'Super DM access required' });
  try {
    const existing = await prisma.campaign.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Campaign not found' });
    if (existing.status !== 'APPROVED') return res.status(409).json({ error: 'Only APPROVED campaigns can be activated' });
    if (existing.isActive) return res.json(existing); // already active

    const activeCount = await prisma.campaign.count({ where: { isActive: true } });
    if (activeCount >= MAX_ACTIVE_CAMPAIGNS) {
      return res.status(409).json({ error: `Maximum ${MAX_ACTIVE_CAMPAIGNS} campaigns can be active at once. Deactivate one first.` });
    }

    const updated = await prisma.campaign.update({
      where: { id: req.params.id },
      data: { isActive: true },
      select: CAMPAIGN_SELECT,
    });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Deactivate (SUPER_DM only)
app.post('/api/campaigns/:id/deactivate', requireAuth, async (req, res) => {
  if (req.authUser.role !== 'SUPER_DM') return res.status(403).json({ error: 'Super DM access required' });
  try {
    const updated = await prisma.campaign.update({
      where: { id: req.params.id },
      data: { isActive: false },
      select: CAMPAIGN_SELECT,
    });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Join requests ──────────────────────────────────────────────────────────

// Player requests to join a campaign
app.post('/api/campaigns/:id/join-request', requireAuth, async (req, res) => {
  const { message } = req.body;
  const campaignId = req.params.id;
  const userId = req.authUser.id;
  try {
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
    if (!campaign || campaign.status !== 'APPROVED') return res.status(404).json({ error: 'Campaign not found' });
    const alreadyIn = await prisma.character.findFirst({ where: { userId, campaignId, isRetired: false } });
    if (alreadyIn) return res.status(400).json({ error: 'You are already in this campaign' });
    const request = await prisma.campaignJoinRequest.upsert({
      where: { campaignId_userId: { campaignId, userId } },
      create: { campaignId, userId, message: message?.trim() || null, status: 'PENDING' },
      update: { status: 'PENDING', message: message?.trim() || null, requestedAt: new Date() },
    });
    res.status(201).json(request);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Player cancels their join request
app.delete('/api/campaigns/:id/join-request', requireAuth, async (req, res) => {
  await prisma.campaignJoinRequest.deleteMany({
    where: { campaignId: req.params.id, userId: req.authUser.id },
  });
  res.json({ ok: true });
});

// DM views pending join requests for a campaign
app.get('/api/campaigns/:id/join-requests', requireAuth, async (req, res) => {
  const role = req.authUser.role;
  if (role !== 'DM' && role !== 'SUPER_DM') return res.status(403).json({ error: 'Forbidden' });
  try {
    const requests = await prisma.campaignJoinRequest.findMany({
      where: { campaignId: req.params.id, status: 'PENDING' },
      include: {
        user: {
          select: {
            id: true, username: true, displayName: true,
            characters: { where: { isRetired: false, campaignId: null }, select: { id: true, name: true, class: true, level: true }, take: 3 },
          },
        },
      },
      orderBy: { requestedAt: 'asc' },
    });
    res.json(requests);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DM approves or denies a join request
app.patch('/api/campaigns/:id/join-requests/:userId', requireAuth, async (req, res) => {
  const role = req.authUser.role;
  if (role !== 'DM' && role !== 'SUPER_DM') return res.status(403).json({ error: 'Forbidden' });
  const { status } = req.body;
  if (!['APPROVED', 'DENIED'].includes(status)) return res.status(400).json({ error: 'status must be APPROVED or DENIED' });
  try {
    await prisma.campaignJoinRequest.updateMany({
      where: { campaignId: req.params.id, userId: req.params.userId },
      data: { status },
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// List — DMs see their own; Super DM sees all
app.get('/api/campaigns', requireAuth, async (req, res) => {
  if (req.authUser.role === 'PLAYER') return res.status(403).json({ error: 'DM access required' });
  try {
    const where = req.authUser.role === 'SUPER_DM' ? {} : { createdById: req.authUser.id };
    const campaigns = await prisma.campaign.findMany({
      where,
      select: CAMPAIGN_SELECT,
      orderBy: { updatedAt: 'desc' },
    });
    res.json(campaigns);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Lightweight campaign info — any authenticated user can load this to switch their session
app.get('/api/campaigns/:id/info', requireAuth, async (req, res) => {
  try {
    const campaign = await prisma.campaign.findUnique({
      where: { id: req.params.id },
      select: { id: true, name: true, setting: true, openingScene: true, isAiGame: true, isActive: true, status: true },
    });
    if (!campaign) return res.status(404).json({ error: 'Not found' });
    if (req.authUser.role === 'PLAYER') {
      const hasChar = await prisma.character.findFirst({
        where: { userId: req.authUser.id, campaignId: campaign.id, isRetired: false },
      });
      if (!hasChar && !campaign.isActive) return res.status(403).json({ error: 'Access denied' });
    }
    res.json(campaign);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get single
app.get('/api/campaigns/:id', requireAuth, async (req, res) => {
  if (req.authUser.role === 'PLAYER') return res.status(403).json({ error: 'DM access required' });
  try {
    const campaign = await prisma.campaign.findUnique({
      where: { id: req.params.id },
      select: { ...CAMPAIGN_SELECT, createdById: true },
    });
    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });
    if (req.authUser.role === 'DM' && campaign.createdById !== req.authUser.id) {
      return res.status(403).json({ error: 'Access denied' });
    }
    res.json(campaign);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create
app.post('/api/campaigns', requireAuth, async (req, res) => {
  if (req.authUser.role === 'PLAYER') return res.status(403).json({ error: 'DM access required' });
  const { name } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'Campaign name is required' });
  try {
    const campaign = await prisma.campaign.create({
      data: {
        name: name.trim(),
        setting: req.body.setting ?? '',
        openingScene: req.body.openingScene ?? '',
        hooks: req.body.hooks ?? [],
        npcs: req.body.npcs ?? [],
        dmNotes: req.body.dmNotes ?? '',
        isAiGame: req.body.isAiGame ?? false,
        createdById: req.authUser.id,
        dmId: req.authUser.id,
      },
      select: { ...CAMPAIGN_SELECT, createdById: true },
    });
    res.status(201).json(campaign);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update (only DRAFT or REJECTED)
app.patch('/api/campaigns/:id', requireAuth, async (req, res) => {
  if (req.authUser.role === 'PLAYER') return res.status(403).json({ error: 'DM access required' });
  try {
    const existing = await prisma.campaign.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Campaign not found' });
    if (!canEditCampaign(existing, req.authUser)) return res.status(403).json({ error: 'Access denied' });
    if (!['DRAFT', 'REJECTED'].includes(existing.status) && req.authUser.role !== 'SUPER_DM') {
      return res.status(409).json({ error: 'Only SUPER_DM can edit a submitted or approved campaign' });
    }
    const { name, setting, openingScene, hooks, npcs, dmNotes, isAiGame } = req.body;
    const updated = await prisma.campaign.update({
      where: { id: req.params.id },
      data: { ...(name && { name }), setting, openingScene, hooks, npcs, dmNotes, ...(isAiGame !== undefined && { isAiGame }) },
      select: { ...CAMPAIGN_SELECT, createdById: true },
    });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Submit for review
app.post('/api/campaigns/:id/submit', requireAuth, async (req, res) => {
  if (req.authUser.role === 'PLAYER') return res.status(403).json({ error: 'DM access required' });
  try {
    const existing = await prisma.campaign.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Campaign not found' });
    if (existing.createdById !== req.authUser.id && req.authUser.role !== 'SUPER_DM') {
      return res.status(403).json({ error: 'Access denied' });
    }
    if (!['DRAFT', 'REJECTED'].includes(existing.status)) {
      return res.status(409).json({ error: 'Campaign is already submitted or approved' });
    }
    const updated = await prisma.campaign.update({
      where: { id: req.params.id },
      data: { status: 'PENDING_REVIEW', rejectedNote: null },
      select: CAMPAIGN_SELECT,
    });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Approve (SUPER_DM only)
app.post('/api/campaigns/:id/approve', requireAuth, async (req, res) => {
  if (req.authUser.role !== 'SUPER_DM') return res.status(403).json({ error: 'Super DM access required' });
  try {
    const existing = await prisma.campaign.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Campaign not found' });
    const updated = await prisma.campaign.update({
      where: { id: req.params.id },
      data: { status: 'APPROVED', approvedById: req.authUser.id, approvedAt: new Date(), rejectedNote: null },
      select: CAMPAIGN_SELECT,
    });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Reject (SUPER_DM only)
app.post('/api/campaigns/:id/reject', requireAuth, async (req, res) => {
  if (req.authUser.role !== 'SUPER_DM') return res.status(403).json({ error: 'Super DM access required' });
  const { note } = req.body;
  try {
    const existing = await prisma.campaign.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Campaign not found' });
    const updated = await prisma.campaign.update({
      where: { id: req.params.id },
      data: { status: 'REJECTED', rejectedNote: note ?? null, approvedById: null, approvedAt: null },
      select: CAMPAIGN_SELECT,
    });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Assign DM to campaign — SUPER_DM can assign anyone; DM can claim their own campaign
app.post('/api/campaigns/:id/assign-dm', requireAuth, async (req, res) => {
  if (req.authUser.role === 'PLAYER') return res.status(403).json({ error: 'DM access required' });
  const { userId } = req.body;
  const targetId = userId ?? req.authUser.id;

  if (req.authUser.role === 'DM' && targetId !== req.authUser.id) {
    return res.status(403).json({ error: 'DMs can only assign themselves' });
  }

  try {
    const existing = await prisma.campaign.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Campaign not found' });

    if (req.authUser.role === 'DM' && existing.createdById !== req.authUser.id) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const target = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true, role: true } });
    if (!target) return res.status(404).json({ error: 'User not found' });
    if (target.role === 'PLAYER') return res.status(400).json({ error: 'Cannot assign a PLAYER as DM' });

    const updated = await prisma.campaign.update({
      where: { id: req.params.id },
      data: { dmId: targetId },
      select: { ...CAMPAIGN_SELECT, createdById: true },
    });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// AI generate campaign content
app.post('/api/campaigns/:id/generate', requireAuth, requireAiQuota(prisma), async (req, res) => {
  if (req.authUser.role === 'PLAYER') return res.status(403).json({ error: 'DM access required' });
  let provider;
  try { provider = getProvider(); } catch (err) { return res.status(500).json({ error: err.message }); }
  if (!provider.isConfigured()) return res.status(503).json({ error: 'No AI provider configured' });

  const { prompt } = req.body;
  if (!prompt?.trim()) return res.status(400).json({ error: 'Prompt is required' });

  try {
    const existing = await prisma.campaign.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Campaign not found' });
    if (!canEditCampaign(existing, req.authUser)) return res.status(403).json({ error: 'Access denied' });

    const { raw } = await provider.generateDMResponse({
      systemPrompt: `You are a creative campaign designer for Teraphobia — a post-apocalyptic setting where rips have torn open between this world and Kimeria, and Kimerian creatures cross through them. Given a prompt, generate a rich campaign outline in JSON format with exactly these fields:
{
  "name": "Campaign title",
  "setting": "World/location description (2-3 paragraphs)",
  "openingScene": "The very first scene the players encounter (1-2 paragraphs)",
  "hooks": ["hook 1", "hook 2", "hook 3"],
  "npcs": [{"name": "NPC Name", "description": "Role and personality"}]
}
Return only valid JSON, no markdown, no extra text.`,
      userPrompt: prompt.trim(),
    });

    let generated;
    try {
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      generated = JSON.parse(jsonMatch ? jsonMatch[0] : raw);
    } catch {
      return res.status(502).json({ error: 'AI returned invalid JSON — try again or edit manually' });
    }

    const updated = await prisma.campaign.update({
      where: { id: req.params.id },
      data: {
        name: generated.name ?? existing.name,
        setting: generated.setting ?? existing.setting,
        openingScene: generated.openingScene ?? existing.openingScene,
        hooks: generated.hooks ?? existing.hooks,
        npcs: generated.npcs ?? existing.npcs,
      },
      select: { ...CAMPAIGN_SELECT, createdById: true },
    });
    res.json(updated);
  } catch (err) {
    console.error('AI generate error:', err.message);
    res.status(502).json({ error: err.message });
  }
});

// ── Campaign posts ────────────────────────────────────────────────────────

// Get all posts for a campaign — used for polling by all clients
app.get('/api/campaigns/:id/posts', requireAuth, async (req, res) => {
  try {
    const posts = await prisma.campaignPost.findMany({
      where: { campaignId: req.params.id },
      orderBy: { createdAt: 'asc' },
    });
    res.json(posts.map(p => ({
      id: p.id,
      author: p.author,
      authorId: p.authorId,
      type: p.type,
      content: p.content,
      aiActions: p.aiActions ?? undefined,
      timestamp: p.createdAt.getTime(),
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create a post
app.post('/api/campaigns/:id/posts', requireAuth, async (req, res) => {
  const { author, type, content, aiActions } = req.body;
  if (!author?.trim() || !content?.trim()) {
    return res.status(400).json({ error: 'author and content required' });
  }
  try {
    const post = await prisma.campaignPost.create({
      data: {
        campaignId: req.params.id,
        author: author.trim(),
        authorId: req.authUser.id,
        type: type ?? 'player',
        content: content.trim(),
        aiActions: aiActions ?? undefined,
      },
    });
    res.status(201).json({
      id: post.id,
      author: post.author,
      authorId: post.authorId,
      type: post.type,
      content: post.content,
      aiActions: post.aiActions ?? undefined,
      timestamp: post.createdAt.getTime(),
    });

    // Fire email notifications to players when the DM posts — non-blocking
    if (type === 'dm' && isEmailEnabled()) {
      prisma.campaign.findUnique({
        where: { id: req.params.id },
        select: {
          name: true,
          characters: {
            where: { isRetired: false, isAiCharacter: false },
            select: { user: { select: { email: true, id: true } } },
          },
        },
      }).then(campaign => {
        if (!campaign) return;
        const playerEmails = campaign.characters
          .map(c => c.user.email)
          .filter(email => email !== req.authUser.email); // don't email the poster
        if (playerEmails.length === 0) return;
        sendDmPostNotification({
          campaignName: campaign.name,
          dmName: author.trim(),
          postContent: content.trim(),
          playerEmails,
        }).catch(err => console.error('Email notification failed:', err.message));
      }).catch(() => {});
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Edit a post (DM / SuperDM only)
app.patch('/api/campaigns/:id/posts/:postId', requireAuth, async (req, res) => {
  const role = req.authUser?.role;
  if (role !== 'DM' && role !== 'SUPER_DM') return res.status(403).json({ error: 'Forbidden' });
  const { content } = req.body;
  if (!content?.trim()) return res.status(400).json({ error: 'content required' });
  try {
    const post = await prisma.campaignPost.update({
      where: { id: req.params.postId, campaignId: req.params.id },
      data: { content: content.trim() },
    });
    res.json({
      id: post.id, author: post.author, authorId: post.authorId,
      type: post.type, content: post.content,
      aiActions: post.aiActions ?? undefined,
      timestamp: post.createdAt.getTime(),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Clear all posts for a campaign (DM owner or SuperDM only)
app.delete('/api/campaigns/:id/posts', requireAuth, async (req, res) => {
  const role = req.authUser?.role;
  if (role !== 'DM' && role !== 'SUPER_DM') return res.status(403).json({ error: 'Forbidden' });
  try {
    const campaign = await prisma.campaign.findUnique({ where: { id: req.params.id } });
    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });
    if (role === 'DM' && campaign.createdById !== req.authUser.id) return res.status(403).json({ error: 'Forbidden' });
    const { count } = await prisma.campaignPost.deleteMany({ where: { campaignId: req.params.id } });
    res.json({ ok: true, count });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete a post (DM / SuperDM only)
app.delete('/api/campaigns/:id/posts/:postId', requireAuth, async (req, res) => {
  const role = req.authUser?.role;
  if (role !== 'DM' && role !== 'SUPER_DM') return res.status(403).json({ error: 'Forbidden' });
  try {
    await prisma.campaignPost.delete({ where: { id: req.params.postId, campaignId: req.params.id } });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── DM — Player management ────────────────────────────────────────────────

// Characters assigned to a specific campaign (any authenticated user can read)
app.get('/api/campaigns/:id/characters', requireAuth, async (req, res) => {
  try {
    const characters = await prisma.character.findMany({
      where: { campaignId: req.params.id, isRetired: false },
      include: { user: { select: { id: true, username: true, displayName: true } } },
      orderBy: { createdAt: 'asc' },
    });
    res.json(characters);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// All users + their characters — for DMs to manage campaign rosters
app.get('/api/dm/players', requireAuth, async (req, res) => {
  if (req.authUser.role === 'PLAYER') return res.status(403).json({ error: 'DM access required' });
  try {
    const players = await prisma.user.findMany({
      select: {
        id: true, username: true, displayName: true, role: true,
        characters: {
          where: { isRetired: false },
          select: { id: true, name: true, class: true, level: true, campaignId: true },
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: { displayName: 'asc' },
    });
    res.json(players.filter(p => p.characters.length > 0));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DM assigns any character to a campaign
app.post('/api/dm/characters/:id/assign', requireAuth, async (req, res) => {
  if (req.authUser.role === 'PLAYER') return res.status(403).json({ error: 'DM access required' });
  const { campaignId } = req.body;
  if (!campaignId) return res.status(400).json({ error: 'campaignId required' });
  try {
    const character = await prisma.character.findUnique({ where: { id: req.params.id } });
    if (!character) return res.status(404).json({ error: 'Character not found' });
    const updated = await prisma.character.update({
      where: { id: req.params.id },
      data: { campaignId },
      select: { id: true, name: true, class: true, level: true, campaignId: true },
    });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DM removes any character from a campaign
app.post('/api/dm/characters/:id/unassign', requireAuth, async (req, res) => {
  if (req.authUser.role === 'PLAYER') return res.status(403).json({ error: 'DM access required' });
  try {
    const character = await prisma.character.findUnique({ where: { id: req.params.id } });
    if (!character) return res.status(404).json({ error: 'Character not found' });
    const updated = await prisma.character.update({
      where: { id: req.params.id },
      data: { campaignId: null },
      select: { id: true, name: true, class: true, level: true, campaignId: true },
    });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DM updates HP/conditions on any character — combat tracking, since players can
// only edit their own sheet (PATCH /api/characters/:id below is owner-scoped).
app.patch('/api/dm/characters/:id/status', requireAuth, async (req, res) => {
  if (req.authUser.role === 'PLAYER') return res.status(403).json({ error: 'DM access required' });
  const { hp, conditions } = req.body;
  try {
    const character = await prisma.character.findUnique({ where: { id: req.params.id } });
    if (!character) return res.status(404).json({ error: 'Character not found' });
    const data = {};
    if (hp != null) data.hp = Math.max(0, Math.min(character.maxHp, hp));
    if (conditions != null) data.conditions = conditions;
    const updated = await prisma.character.update({
      where: { id: req.params.id },
      data,
      select: { id: true, name: true, hp: true, maxHp: true, conditions: true },
    });
    res.json(updated);
  } catch (err) {
    console.error('PATCH /api/dm/characters/:id/status error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// AI generates a party of characters and assigns them to a campaign
app.post('/api/campaigns/:id/generate-characters', requireAuth, requireAiQuota(prisma), async (req, res) => {
  if (req.authUser.role === 'PLAYER') return res.status(403).json({ error: 'DM access required' });
  let provider;
  try { provider = getProvider(); } catch (err) { return res.status(500).json({ error: err.message }); }
  if (!provider.isConfigured()) return res.status(503).json({ error: 'No AI provider configured' });

  const { count = 3, prompt = '' } = req.body;

  try {
    const campaign = await prisma.campaign.findUnique({ where: { id: req.params.id } });
    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });

    const existing = await prisma.character.count({ where: { campaignId: req.params.id, isRetired: false } });
    const MAX_PARTY = 6;
    const slotsLeft = Math.max(0, MAX_PARTY - existing);
    if (slotsLeft === 0) return res.status(400).json({ error: `Party is full (${MAX_PARTY}/${MAX_PARTY})` });
    const clampedCount = Math.min(Math.max(Number(count) || 3, 1), slotsLeft);

    const systemPrompt = `You are a character creator for Teraphobia, a post-apocalyptic setting where rips have torn open between this world and Kimeria. Generate a party of ${clampedCount} characters suitable for this campaign.
Campaign: "${campaign.name}"
Setting: "${campaign.setting}"
${prompt ? `Additional guidance: ${prompt}` : ''}

Return a JSON array of exactly ${clampedCount} objects. Each object must have ALL of these fields:
{
  "name": "Character name",
  "pronouns": "Pronouns (e.g. she/her, he/him, they/them)",
  "species": "Species (e.g. Human, Elf, Dwarf, Halfling, Gnome, Orc, Kindled, Ashborn, Ridgeborn, or Warped)",
  "class": "Class (fighter, wizard, cleric, rogue, ranger, paladin, bard, druid, monk, barbarian, warlock, sorcerer, summoner, or tinker)",
  "background": "Background (e.g. Acolyte, Criminal, Guide, Sage, Soldier, etc.)",
  "backstory": "One sentence backstory",
  "level": 1,
  "abilityScores": { "str": 14, "dex": 12, "con": 13, "int": 10, "wis": 11, "cha": 9 },
  "inventory": ["item1", "item2"],
  "spells": []
}
Make each character distinct and interesting. Vary the classes, and vary genders/pronouns naturally rather than defaulting to one. Return ONLY the JSON array, no markdown.`;

    const { raw } = await provider.generateDMResponse({ systemPrompt, userPrompt: 'Generate the party.' });

    let chars;
    try {
      const match = raw.match(/\[[\s\S]*\]/);
      chars = JSON.parse(match ? match[0] : raw);
      if (!Array.isArray(chars)) throw new Error('Not an array');
    } catch {
      return res.status(502).json({ error: 'AI returned invalid JSON — try again' });
    }

    const HIT_DICE_GEN = { barbarian: 12, fighter: 10, paladin: 10, ranger: 10, monk: 8, cleric: 8, druid: 8, rogue: 8, warlock: 8, bard: 8, summoner: 8, tinker: 8, sorcerer: 6, wizard: 6 };
    const created = await Promise.all(chars.slice(0, clampedCount).map(c => {
      const scores = c.abilityScores ?? {};
      const conMod = Math.floor(((scores.con ?? 10) - 10) / 2);
      const hitDie = HIT_DICE_GEN[c.class?.toLowerCase()] ?? 8;
      const maxHp = Math.max(1, hitDie + conMod);
      return prisma.character.create({
        data: {
          userId: req.authUser.id,
          campaignId: req.params.id,
          isAiCharacter: true,
          name: c.name ?? 'Unknown',
          pronouns: c.pronouns || 'they/them',
          species: c.species ?? 'Human',
          class: c.class ?? 'fighter',
          background: c.background ?? 'Folk Hero',
          backstory: c.backstory ?? '',
          level: 1,
          abilityScores: scores,
          hp: maxHp,
          maxHp,
          ac: 10 + Math.floor(((scores.dex ?? 10) - 10) / 2),
          inventory: Array.isArray(c.inventory) ? c.inventory : [],
          spells: Array.isArray(c.spells) ? c.spells : [],
          conditions: [],
          skills: {},
        },
        include: { user: { select: { id: true, username: true, displayName: true } } },
      });
    }));

    res.json(created);
  } catch (err) {
    console.error('generate-characters error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Rules ──────────────────────────────────────────────────────────────────

const DEFAULT_RULES = [
  {
    title: 'Respect Everyone at the Table',
    body: 'Treat every player and the DM with kindness and respect. Real-world insults, harassment, or targeted aggression are not acceptable — in character or out.',
    order: 1,
  },
  {
    title: 'Collaborate, Don\'t Compete',
    body: 'This is a cooperative game. Work together as a party. Stealing from teammates, sabotaging plans, or intentionally disrupting other players\' moments undermines the fun for everyone.',
    order: 2,
  },
  {
    title: 'Share the Spotlight',
    body: 'Every player deserves moments to shine. Be mindful of how much airtime you\'re taking. Encourage quieter players and give space for everyone\'s character to develop.',
    order: 3,
  },
  {
    title: 'Communicate Openly',
    body: 'If something in the game makes you uncomfortable, say so — to the DM privately or to the group. Likewise, celebrate what\'s working. Good communication keeps the game fun for everyone.',
    order: 4,
  },
  {
    title: 'Good Sportsmanship',
    body: 'Accept both success and failure gracefully. Dice don\'t always go your way — that\'s what makes the story interesting. Avoid arguing with DM rulings mid-game; bring concerns up after the session.',
    order: 5,
  },
  {
    title: 'Come Prepared',
    body: 'Know your character\'s abilities, have your sheet up to date, and be ready when it\'s your turn. Showing up prepared is a sign of respect for everyone\'s time.',
    order: 6,
  },
  {
    title: 'What Happens at the Table, Stays There',
    body: 'Campaign secrets, plot twists, and in-game drama belong at the table. Don\'t spoil story moments for absent players, and keep out-of-character knowledge separate from in-character decisions.',
    order: 7,
  },
];

// Seed default rules if the table is empty
async function seedRules() {
  try {
    const count = await prisma.rule.count();
    if (count === 0) {
      await prisma.rule.createMany({ data: DEFAULT_RULES });
      console.log('Seeded default rules.');
    }
  } catch (err) {
    console.warn('Could not seed rules:', err.message);
  }
}

// ── DM Assist (writing helper, not full AI DM) ─────────────────────────────

app.post('/api/dm/assist', requireAuth, requireAiQuota(prisma), async (req, res) => {
  if (!['DM', 'SUPER_DM'].includes(req.authUser.role)) {
    return res.status(403).json({ error: 'DM only' });
  }

  let provider;
  try {
    provider = getProvider();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }

  if (!provider.isConfigured()) {
    return res.status(503).json({ error: `No API key configured. Add ${provider.envKey} to your environment.` });
  }

  const { prompt, campaign, posts, characters } = req.body ?? {};
  if (!prompt?.trim()) return res.status(400).json({ error: 'prompt required' });

  const recentPosts = (posts ?? [])
    .slice(-6)
    .map(p => `[${p.author}] ${p.content}`)
    .join('\n');

  const partyLine = (characters ?? [])
    .map(c => `${c.name} (${c.class} Lv${c.level})`)
    .join(', ');

  const systemPrompt = `You are a writing assistant helping a Dungeon Master write better tabletop narration. Your job is to give short, immediately usable suggestions — the DM pastes what they want and discards the rest.

Current campaign: ${campaign?.name ?? 'Unknown'}
Scene: ${campaign?.currentScene ?? ''}
Party: ${partyLine || 'Unknown'}

Recent log:
${recentPosts || 'Session just started.'}

Rules:
- Be brief. 1–4 sentences max unless the DM explicitly asks for more.
- Write in the style of a skilled human DM — direct, vivid, a little dry.
- Give the DM something they can use immediately. No caveats, no explanations, just the goods.
- If the request is for NPC dialogue, just write the dialogue.
- If the request is for a scene description, just describe it.
- Do not narrate what the players do — only what the world and NPCs do.`;

  try {
    const { raw } = await provider.generateDMResponse({
      systemPrompt,
      userPrompt: prompt.trim(),
    });
    res.json({ suggestion: raw.trim() });
  } catch (err) {
    console.error('DM assist error:', err.message);
    res.status(502).json({ error: err.message });
  }
});

// GET /api/rules — public
app.get('/api/rules', async (_req, res) => {
  try {
    const rules = await prisma.rule.findMany({ orderBy: { order: 'asc' } });
    res.json(rules);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/rules — SUPER_DM only
app.post('/api/rules', requireAuth, async (req, res) => {
  if (req.authUser.role !== 'SUPER_DM') return res.status(403).json({ error: 'Super DM only' });
  const { title, body, order } = req.body ?? {};
  if (!title?.trim() || !body?.trim()) return res.status(400).json({ error: 'title and body required' });
  try {
    const maxOrder = await prisma.rule.aggregate({ _max: { order: true } });
    const rule = await prisma.rule.create({
      data: { title: title.trim(), body: body.trim(), order: order ?? (maxOrder._max.order ?? 0) + 1 },
    });
    res.json(rule);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/rules/:id — SUPER_DM only
app.patch('/api/rules/:id', requireAuth, async (req, res) => {
  if (req.authUser.role !== 'SUPER_DM') return res.status(403).json({ error: 'Super DM only' });
  const { title, body, order } = req.body ?? {};
  try {
    const rule = await prisma.rule.update({
      where: { id: req.params.id },
      data: {
        ...(title !== undefined && { title: title.trim() }),
        ...(body !== undefined && { body: body.trim() }),
        ...(order !== undefined && { order }),
      },
    });
    res.json(rule);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/rules/:id — SUPER_DM only
app.delete('/api/rules/:id', requireAuth, async (req, res) => {
  if (req.authUser.role !== 'SUPER_DM') return res.status(403).json({ error: 'Super DM only' });
  try {
    await prisma.rule.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Admin (SUPER_DM only) ---

function requireSuperDM(req, res, next) {
  if (req.authUser?.role !== 'SUPER_DM') return res.status(403).json({ error: 'Forbidden' });
  next();
}

function generateTempPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 10 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

app.get('/api/admin/users', requireAuth, requireSuperDM, async (_req, res) => {
  const users = await prisma.user.findMany({
    select: { id: true, email: true, username: true, displayName: true, role: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ users });
});

app.patch('/api/admin/users/:id/role', requireAuth, requireSuperDM, async (req, res) => {
  const { role } = req.body;
  if (!['PLAYER', 'DM', 'SUPER_DM'].includes(role)) return res.status(400).json({ error: 'Invalid role' });
  if (req.params.id === req.authUser.userId) return res.status(400).json({ error: 'Cannot change your own role' });
  const user = await prisma.user.update({
    where: { id: req.params.id },
    data: { role },
    select: { id: true, email: true, username: true, displayName: true, role: true, createdAt: true },
  });
  res.json({ user });
});

app.patch('/api/admin/users/:id/password', requireAuth, requireSuperDM, async (req, res) => {
  const tempPassword = generateTempPassword();
  const hash = await bcrypt.hash(tempPassword, 10);
  await prisma.user.update({ where: { id: req.params.id }, data: { password: hash } });
  res.json({ tempPassword });
});

// ── Admin settings ────────────────────────────────────────────────────────────

// Get current AI password status (never return the actual value)
app.get('/api/admin/settings/ai-password', requireAuth, requireSuperDM, async (_req, res) => {
  const password = await getAiPassword();
  res.json({ isSet: !!password });
});

// Set AI password
app.post('/api/admin/settings/ai-password', requireAuth, requireSuperDM, async (req, res) => {
  const { password } = req.body;
  if (!password?.trim()) return res.status(400).json({ error: 'Password is required' });
  await prisma.setting.upsert({
    where: { key: 'AI_DM_PASSWORD' },
    update: { value: password.trim() },
    create: { key: 'AI_DM_PASSWORD', value: password.trim() },
  });
  invalidatePasswordCache();
  res.json({ ok: true });
});

// Clear AI password (open access)
app.delete('/api/admin/settings/ai-password', requireAuth, requireSuperDM, async (_req, res) => {
  await prisma.setting.deleteMany({ where: { key: 'AI_DM_PASSWORD' } });
  invalidatePasswordCache();
  res.json({ ok: true });
});

// ── AI subscribers (record-keeping only — access stays gated by the shared password) ──

const SUBSCRIBER_USER_SELECT = { id: true, username: true, displayName: true, email: true, emailUpdates: true };

app.get('/api/admin/subscribers', requireAuth, requireSuperDM, async (_req, res) => {
  const subscribers = await prisma.subscriber.findMany({
    include: { user: { select: SUBSCRIBER_USER_SELECT } },
    orderBy: { expiresAt: 'asc' },
  });
  res.json(subscribers);
});

app.post('/api/admin/subscribers', requireAuth, requireSuperDM, async (req, res) => {
  const { userId, amount, paidAt, expiresAt, notes } = req.body;
  if (!userId || !paidAt || !expiresAt) {
    return res.status(400).json({ error: 'userId, paidAt, and expiresAt are required' });
  }
  const subscriber = await prisma.subscriber.create({
    data: {
      userId,
      amount: amount != null ? Number(amount) : 5,
      paidAt: new Date(paidAt),
      expiresAt: new Date(expiresAt),
      notes: notes?.trim() || null,
    },
    include: { user: { select: SUBSCRIBER_USER_SELECT } },
  });
  res.status(201).json(subscriber);

  // Fire the confirmation email — non-blocking, opt-out respected
  if (isEmailEnabled() && subscriber.user.emailUpdates) {
    sendMembershipConfirmation({
      email: subscriber.user.email,
      displayName: subscriber.user.displayName,
      amount: subscriber.amount,
      expiresAt: subscriber.expiresAt,
    }).catch(err => console.error('Membership confirmation email error:', err.message));
  }
});

app.patch('/api/admin/subscribers/:id', requireAuth, requireSuperDM, async (req, res) => {
  const { amount, paidAt, expiresAt, notes } = req.body;
  const data = {};
  if (amount != null) data.amount = Number(amount);
  if (paidAt) data.paidAt = new Date(paidAt);
  if (expiresAt) {
    data.expiresAt = new Date(expiresAt);
  }
  if (notes !== undefined) data.notes = notes?.trim() || null;
  const subscriber = await prisma.subscriber.update({
    where: { id: req.params.id },
    data,
    include: { user: { select: SUBSCRIBER_USER_SELECT } },
  });
  res.json(subscriber);

  // Renewing (i.e. pushing the expiration out) gets the same confirmation email as a new signup
  if (expiresAt && isEmailEnabled() && subscriber.user.emailUpdates) {
    sendMembershipConfirmation({
      email: subscriber.user.email,
      displayName: subscriber.user.displayName,
      amount: subscriber.amount,
      expiresAt: subscriber.expiresAt,
    }).catch(err => console.error('Membership confirmation email error:', err.message));
  }
});

app.delete('/api/admin/subscribers/:id', requireAuth, requireSuperDM, async (req, res) => {
  await prisma.subscriber.delete({ where: { id: req.params.id } });
  res.json({ ok: true });
});

// ── Wiki ──────────────────────────────────────────────────────────────────────

function requireDM(req, res, next) {
  if (req.authUser?.role === 'DM' || req.authUser?.role === 'SUPER_DM') return next();
  return res.status(403).json({ error: 'DM access required' });
}

app.get('/api/wiki', async (_req, res) => {
  const entries = await prisma.wikiEntry.findMany({ orderBy: [{ category: 'asc' }, { title: 'asc' }] });
  res.json(entries);
});

app.post('/api/wiki', requireAuth, requireDM, async (req, res) => {
  const { title, category, content } = req.body;
  if (!title?.trim() || !content?.trim()) return res.status(400).json({ error: 'Title and content required' });
  const entry = await prisma.wikiEntry.create({
    data: { title: title.trim(), category: (category || 'General').trim(), content: content.trim() },
  });
  res.status(201).json(entry);
});

app.patch('/api/wiki/:id', requireAuth, requireDM, async (req, res) => {
  const { title, category, content } = req.body;
  const entry = await prisma.wikiEntry.update({
    where: { id: req.params.id },
    data: {
      ...(title !== undefined && { title: title.trim() }),
      ...(category !== undefined && { category: category.trim() }),
      ...(content !== undefined && { content: content.trim() }),
    },
  });
  res.json(entry);
});

app.delete('/api/wiki/:id', requireAuth, requireDM, async (req, res) => {
  await prisma.wikiEntry.delete({ where: { id: req.params.id } });
  res.json({ ok: true });
});

// --- Spells (stored as WikiEntry with category "Spells") ---
app.get('/api/spells', requireAuth, async (req, res) => {
  const entries = await prisma.wikiEntry.findMany({
    where: { category: 'Spells' },
    orderBy: [{ title: 'asc' }],
  });
  const spells = entries.map(e => {
    try { return { id: e.id, ...JSON.parse(e.content) }; }
    catch { return { id: e.id, name: e.title }; }
  });
  const cls = req.query.class;
  const clsLower = cls?.toLowerCase();
  const filtered = clsLower
    ? spells.filter(s => s.classes?.some(c => c.toLowerCase() === clsLower))
    : spells;
  res.json(filtered);
});

app.post('/api/admin/seed-spells', requireAuth, async (req, res) => {
  if (!['DM', 'SUPER_DM'].includes(req.authUser?.role)) {
    return res.status(403).json({ error: 'DM access required' });
  }
  const { SPELLS } = await import('./spellData.js');
  const currentNames = SPELLS.map(s => s.name);

  // Drop any wiki spell whose title no longer matches the current spell list
  // (e.g. stale entries left over from a previous, differently-named spell set).
  const removedResult = await prisma.wikiEntry.deleteMany({
    where: { category: 'Spells', title: { notIn: currentNames } },
  });

  let created = 0;
  let updated = 0;
  for (const spell of SPELLS) {
    const content = JSON.stringify({
      name: spell.name,
      level: spell.level,
      school: spell.school,
      castingTime: spell.castingTime,
      range: spell.range,
      duration: spell.duration,
      classes: spell.classes,
      description: spell.description,
    });
    const existing = await prisma.wikiEntry.findFirst({
      where: { category: 'Spells', title: spell.name },
    });
    if (existing) {
      await prisma.wikiEntry.update({ where: { id: existing.id }, data: { content } });
      updated++;
    } else {
      await prisma.wikiEntry.create({ data: { title: spell.name, category: 'Spells', content } });
      created++;
    }
  }
  res.json({ ok: true, created, updated, removed: removedResult.count });
});

app.get('/api/health', async (req, res) => {
  let provider;
  try {
    provider = getProvider();
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }

  const password = await getAiPassword();
  const aiLocked = !!password;
  const authenticated = validateAiToken(req.headers['x-ai-token'], password);

  res.json({
    ok: true,
    hasApiKey: provider.isConfigured(),
    aiLocked,
    authenticated,
    provider: provider.id,
    providerName: provider.name,
    model: provider.getModel(),
    envKey: provider.envKey,
    availableProviders: listProviders(),
  });
});

if (isProduction) {
  // Vite content-hashes every built asset filename (JS, CSS, images) — a
  // changed file always gets a new URL, so it's safe to tell browsers to
  // cache them forever instead of re-validating on every single visit.
  // index.html itself is the one file that must never be cached, since
  // it's what points at the current hashed asset names after each deploy.
  app.use(express.static(distPath, {
    maxAge: '1y',
    immutable: true,
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('index.html')) {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  }));
  app.get('*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

const server = app.listen(PORT, () => {
  seedRules();
  try {
    const provider = getProvider();
    console.log(`PB & Jay running on port ${PORT}`);
    if (isProduction) {
      console.log('Serving production build from /dist');
    }
    console.log(`AI provider: ${provider.name} (${provider.getModel()})`);
    if (!provider.isConfigured()) {
      console.warn(`Warning: ${provider.envKey} is not set — AI DM will not respond.`);
    }
  } catch (err) {
    console.log(`PB & Jay API running on http://localhost:${PORT}`);
    console.error(err.message);
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\nPort ${PORT} is already in use.`);
    console.error('Close other PB & Jay terminals, or run:');
    console.error(`  npx kill-port ${PORT}\n`);
  } else {
    console.error('Server error:', err.message);
  }
  process.exit(1);
});
