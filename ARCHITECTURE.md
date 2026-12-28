# Architecture

This is a one-person indie arcade: one Hub, several games, not all built the same way.
This doc exists so the next game doesn't have to be a judgment call about where it goes.

## The three kinds of "game" here

| Kind | Examples | Lives in |
|---|---|---|
| **Arcade-wide** | the Hub (`/`), sign-in (`/login`, `/register`, password reset) | this app's own router |
| **Internal mini-game** | Aerial War, Dogfight 21, Chess at Sea | this app's own router, under `/games/<slug>` |
| **PB & Jay** (the flagship) | the D&D campaign app itself | this app's own router, flat top-level paths (`/pbj`, `/dashboard`, `/campaigns`, `/dm`, `/admin`, `/character/*`, `/boss`, `/wiki`, `/rules`) |
| **Separate app** | Skyward Islands, cwb-foundry | its own repo, its own Render service — just linked from the Hub |

The PB & Jay routes being flat (not nested under `/pbj/*`) is a known inconsistency —
not worth renaming on a live app for existing bookmarks/links, but **new PB & Jay
features should still conceptually belong to PB & Jay**, not be mistaken for
arcade-wide routes just because the URL doesn't say so.

## Sign-in

On the live site, people sign in once, on broken-archive.com. Its gateway tells this app who they
are in a signed header, and `server/archiveAuth.js` signs them in here (linked by the `ArchiveLink`
table). A new player only picks a name. Someone with an older account here enters its password
once to connect it. `/login` and `/register` still work without the gateway, such as in local dev.

## New database tables

The live build never runs `prisma db push`. Add new tables to `server/ensureTables.js` as well as
`schema.prisma`, or they won't exist on the live site.

## Where does a new game go?

- **Another plane-card-style mini-game, built in this app** → a page under
  `src/pages/`, a route under `/games/<slug>` in `src/App.jsx`, and an entry in
  `src/data/arcadeGames.js` (that one array feeds both the Hub's game grid and
  `ArcadeMenu`'s in-game hamburger — only add it there, not in both places by hand).
- **A new PB & Jay feature** → a route at the top level (matching the existing flat
  style), wrapped in `<PrivateRoute>` if it needs login.
- **A whole separate app/deploy** (different stack, different team of one working on
  it separately, etc.) → its own repo and Render service, with a standalone card on
  the Hub (`src/pages/HubPage.jsx`, `hub-secondary-row`) linking out via a
  `*_URL` constant (dev override + prod default — see `SKYWARD_ISLANDS_URL` /
  `CWB_FOUNDRY_URL` for the pattern). Don't try to fold a separate app into this
  app's own router or Render service — different stack, different deploy cadence,
  and coupling them would make a crash or redeploy in one take down the other.

## Boss Battle (`/boss`)

One of the player's own characters against one boss. All rules live in
`src/data/bossBattle.js` (pure, no React or network), and the screen in
`src/components/bossBattle/` only plays back the events it returns. A boss is a data
object (`CONDUCTOR`): turn patterns, damage shares and the lines that hint at each move.
`src/data/bossTuning.js` sets boss HP per character by simulating fights, so the best
simulated play wins about 45% of the time. The pixel art in
`src/assets/boss-battle/` is drawn by `scripts/build-boss-art.py`; replace the
`conductor-*.webp` files to use other boss artwork. Fights never write to the saved character;
attempts and discovered notes are kept in `localStorage`.

Spells come from the live spell book (`/api/spells`, the wiki's Spells category), falling back
to `server/spellData.js` if it can't be loaded. `toBattleSpell` reads each description: dice and
a damage type plus a save, a spell attack or "unerring"; or "pull/summon a Small/Medium/Large/
Huge/mighty ... spirit" for a summon. Anything else has no effect in a fight and isn't offered.

"The Last Line" (`src/data/bossStory.js`) is the story mode: seven bosses in order, ending with
the Conductor and a choice of two endings. The keepers are ordinary recipes with their own
words and win rates. Progress is saved per character in `BossRide` through
`/api/bosses/story`; to add a stop, also change `STORY_STOPS` in `server/bossRecipe.js`.

Players can make their own bosses. A boss is saved as a small recipe (names, look, guard,
style, damage types), never as stats: `server/bossRecipe.js` lists every allowed choice and
checks what comes in, and `src/data/bossForge.js` turns a recipe into the same shape as
`CONDUCTOR`. `server/bosses.js` serves `/api/bosses`: a boss is private until its maker shares
it, only the maker can change it, and a SUPER_DM can delete a shared one. Win counts are
reported by the browser, so treat them as a fun scoreboard. Two-handed weapons never break a
guard; without that rule, simply attacking beat some bosses.

## Chrome: who gets the navbar

`src/App.jsx`'s `AppShell` decides this with `hideChrome`: the Hub, `/games/*`, and
the auth routes render with no navbar at all (arcade-wide pages shouldn't look like
they belong to PB & Jay specifically). Everything else gets PB & Jay's `<Navbar>`.
If a new arcade-wide route needs to exist, it almost certainly wants to be added to
that `hideChrome` check too.

## Identity

There's one user table (`User`, in this app's own Postgres schema via Prisma,
`prisma/schema.prisma`), not one per game. Login issues a JWT (`server/index.js`,
`jwt.sign({userId, email, username, role}, SESSION_SECRET, {expiresIn: '30d'})`),
verified on every request by `server/auth-middleware.js`. The frontend keeps it in
`localStorage` (`pb-and-jay-token`, `src/context/AuthContext.jsx`) and sends it as
`Authorization: Bearer <token>`.

Because the token is a portable, self-contained JWT rather than a server-side
session, **a separate app can recognize the same logged-in user without touching
this app's database at all** — it just needs the same `SESSION_SECRET` to verify
the token's signature independently. cwb-foundry does exactly this:

1. `AuthContext.jsx` exports `getToken()` so other code in this app can read the
   current token.
2. The Hub's card for that app appends it as a URL fragment when the visitor is
   logged in (`#token=...` — a fragment because browsers never send those to a
   server or log them anywhere, unlike a query string).
3. The other app reads that fragment once, stores it under its own key, and
   verifies it server-side using the same `SESSION_SECRET` env var.

This is the template for any future app that wants to recognize these same
accounts: no new login UI, no shared database table, just the same secret and the
fragment handoff. An app that *doesn't* need to know who's logged in (Skyward
Islands, so far) just gets a plain link with no token at all.

## Data and deployment

- **Database**: one Supabase Postgres instance, managed here via Prisma
  (`prisma/schema.prisma`, `server/prisma.js`). A separate app sharing this same
  Supabase project (cwb-foundry) gets its *own* Postgres schema
  (`?schema=cwb_foundry` on its connection string) so its tables can never collide
  with this app's — never add another app's tables into this app's own schema.
- **Deployment**: Render, one service per app (`render.yaml` here covers only this
  app). Secrets (`SESSION_SECRET`, `DATABASE_URL`, etc.) are set directly in the
  Render dashboard for this service, never committed. A separate app that needs to
  share one of these values (cwb-foundry's `SESSION_SECRET`, for the identity
  handoff above) gets it copied into *its own* service's dashboard — still never
  written into either repo.

## Campaign fights

A party against real D&D monsters, played on the Game Board. Paths are inside `pb-and-jay/`.

- `src/data/monsters.js` joins `landMonsters.js` and `seaMonsters.js`: official SRD 5.1 stats, never scaled to the party. Add a monster here and draw it in `scripts/build-boss-art.py`. Keep the CC BY credit.
- `src/data/fight.js`: the rules, as pure functions. The server runs the real fight; the browser uses the same code for the list of moves and the odds. Heroes, weapons and spells come from `bossBattle.js`.
- `server/fights.js`: `/api/campaigns/:id/fight`. Rolls the dice, checks whose turn it is, saves the fight (`Fight` table), writes each turn as a `CampaignPost` and updates `Character.hp`. `activeKey` allows one fight per campaign; `version` makes a double tap count once.
- The AI Dungeon Master is told the true result through `fightForDM` until it has written the aftermath, so it can't invent another one.
- `server/stash.js` + `src/data/shop.js`: the party's gold, potions, gear and quest (`Stash` table, `/api/campaigns/:id/stash`). Winning a fight pays and counts toward the quest. The AI only writes a quest's words; the game keeps score. `version` stops two taps from both spending. The shop only opens where the story has a trader (`trader` column, set by the DM's `[SCENE: shop | name]` and cleared by `[SCENE: travel]` or a story fight); "Find a trader" always works.
- `src/components/PartySetup.jsx` + `src/utils/spellPicks.js`: pick spells for everyone in a solo campaign. "Works in fights" means `toBattleSpell` can use it, so the label follows the battle rules by itself. Healing spells carry `mends` (heal, steady or raise) and are read from their Spellbook text too.
- `src/data/spellEffects.js`: spells that hold, weaken, shield, bless or keep hurting, listed by name. To make another spell work in fights, add a line there.
- In a solo campaign HP carries over from fight to fight (the server ignores `rested`). Sleeping, potions, spells and the seam doctor are what heal. `PartyStrip.jsx` keeps everyone's HP above the composer on phones.
- `server/party.js`: leveling up and sleeping for one campaign's whole party.
- The story starts fights too. The AI Dungeon Master ends every reply with a `[SCENE: story|rest|heal|fight ...]` line (`server/scene.js`): it is cut from the text, `rest` and `heal` really raise HP (the server adds a ✨ line saying who), and `fight` makes the Game Board open the battle. The server picks monsters and numbers the party should beat about 80% of the time, and starts no story fight while the party is nearly dead (`tooHurt`).

## Solo campaigns

A campaign with `isAiGame` is a solo game: the AI is its only Dungeon Master, so the Game Board hides every DM tool. `server/solo.js` keeps everyone but its owner (and the site admin) out of `/api/campaigns/:id/*`, and only the owner's own characters can be added.
