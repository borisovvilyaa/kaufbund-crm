/**
 * Secure CLI to create the first OWNER.
 * Usage:
 *   OWNER_EMAIL=owner@example.com OWNER_PASSWORD='...' OWNER_FIRST_NAME=Ada OWNER_LAST_NAME=Lovelace \
 *     npx tsx prisma/create-owner.ts
 *
 * Password must be provided via env — never hardcoded for production.
 */
import * as argon2 from 'argon2';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const email = process.env.OWNER_EMAIL?.toLowerCase();
  const password = process.env.OWNER_PASSWORD;
  const firstName = process.env.OWNER_FIRST_NAME ?? 'Owner';
  const lastName = process.env.OWNER_LAST_NAME ?? 'Admin';

  if (!email || !password) {
    console.error(
      'Set OWNER_EMAIL and OWNER_PASSWORD environment variables (min 8 chars).',
    );
    process.exit(1);
  }
  if (password.length < 8) {
    console.error('OWNER_PASSWORD must be at least 8 characters.');
    process.exit(1);
  }

  const existingOwners = await prisma.user.count({
    where: { role: { name: 'OWNER' } },
  });
  if (existingOwners > 0 && process.env.ALLOW_ADDITIONAL_OWNER !== 'true') {
    console.error(
      'An OWNER already exists. Set ALLOW_ADDITIONAL_OWNER=true to create another.',
    );
    process.exit(1);
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.error(`User with email ${email} already exists.`);
    process.exit(1);
  }

  const role = await prisma.role.findUnique({ where: { name: 'OWNER' } });
  if (!role) {
    console.error('OWNER role missing. Run `npx prisma db seed` first.');
    process.exit(1);
  }

  const passwordHash = await argon2.hash(password);
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash,
      firstName,
      lastName,
      roleId: role.id,
    },
    select: { id: true, email: true, firstName: true, lastName: true },
  });

  console.log('OWNER created successfully:');
  console.log(`  id:    ${user.id}`);
  console.log(`  email: ${user.email}`);
  console.log(`  name:  ${user.firstName} ${user.lastName}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
