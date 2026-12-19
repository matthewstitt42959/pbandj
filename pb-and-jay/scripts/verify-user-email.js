// One-off: mark a user's email as verified.
//   node scripts/verify-user-email.js you@example.com
// Uses DATABASE_URL / DIRECT_URL from the environment or .env. Prints no secrets.
import 'dotenv/config';
import prisma from '../server/prisma.js';

const email = (process.argv[2] ?? '').trim().toLowerCase();
if (!email) {
  console.error('Usage: node scripts/verify-user-email.js <email>');
  process.exit(1);
}

try {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    console.error(`No user found with email ${email}`);
    process.exitCode = 1;
  } else {
    await prisma.user.update({
      where: { id: user.id },
      data: { emailVerifiedAt: user.emailVerifiedAt ?? new Date(), verifyToken: null, verifyTokenExpiresAt: null },
    });
    console.log(`Marked ${email} as verified. (They may need to sign in again, or refresh, to pick up the new token claim.)`);
  }
} finally {
  await prisma.$disconnect();
}
