// The live build (Broken Archive's platform/build-games.mjs) never runs `prisma db push`, so a
// new table in schema.prisma would never reach the live database. Tables added since then are
// created here when the server starts. This only ever adds: it can't change or drop anything.
//
// Adding a model? Add its CREATE statements here, copied from
// `prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script`,
// with IF NOT EXISTS and its foreign keys written inline. A change to an existing table needs
// a real migration instead.
export const TABLES = [
  `CREATE TABLE IF NOT EXISTS "Boss" (
    "id" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "recipe" JSONB NOT NULL,
    "isShared" BOOLEAN NOT NULL DEFAULT false,
    "fights" INTEGER NOT NULL DEFAULT 0,
    "kills" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Boss_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Boss_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  'CREATE INDEX IF NOT EXISTS "Boss_createdById_idx" ON "Boss"("createdById")',
  'CREATE INDEX IF NOT EXISTS "Boss_isShared_createdAt_idx" ON "Boss"("isShared", "createdAt")',
  `CREATE TABLE IF NOT EXISTS "BossRide" (
    "characterId" TEXT NOT NULL,
    "cleared" INTEGER NOT NULL DEFAULT 0,
    "losses" INTEGER NOT NULL DEFAULT 0,
    "ending" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "BossRide_pkey" PRIMARY KEY ("characterId"),
    CONSTRAINT "BossRide_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS "ArchiveLink" (
    "archiveId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ArchiveLink_pkey" PRIMARY KEY ("archiveId"),
    CONSTRAINT "ArchiveLink_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  'CREATE UNIQUE INDEX IF NOT EXISTS "ArchiveLink_userId_key" ON "ArchiveLink"("userId")',
  `CREATE TABLE IF NOT EXISTS "Fight" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "activeKey" TEXT,
    "startedById" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "state" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "turnAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Fight_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Fight_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  'CREATE UNIQUE INDEX IF NOT EXISTS "Fight_activeKey_key" ON "Fight"("activeKey")',
  'CREATE INDEX IF NOT EXISTS "Fight_campaignId_createdAt_idx" ON "Fight"("campaignId", "createdAt")',
  `CREATE TABLE IF NOT EXISTS "Stash" (
    "campaignId" TEXT NOT NULL,
    "gold" INTEGER NOT NULL DEFAULT 0,
    "items" JSONB NOT NULL DEFAULT '{}',
    "gear" JSONB NOT NULL DEFAULT '{}',
    "quest" JSONB,
    "version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "Stash_pkey" PRIMARY KEY ("campaignId"),
    CONSTRAINT "Stash_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  'ALTER TABLE "Stash" ADD COLUMN IF NOT EXISTS "trader" TEXT',
];

/** Never throws: the rest of the app works without these tables. */
export async function ensureTables(prisma) {
  try {
    for (const sql of TABLES) await prisma.$executeRawUnsafe(sql);
    console.log('Database tables are up to date.');
  } catch (err) {
    console.error('Could not add new database tables:', err.message);
  }
}
