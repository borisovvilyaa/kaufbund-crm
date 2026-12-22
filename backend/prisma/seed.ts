import { PrismaClient } from '@prisma/client';
import {
  ALL_PERMISSION_CODES,
  OWNER_PERMISSIONS,
  PERMISSION_DESCRIPTIONS,
  WORKER_DEFAULT_PERMISSIONS,
} from '../src/common/constants/permissions.js';

const prisma = new PrismaClient();

async function main() {
  const storefrontCategories = [
    { name: 'Tobacco', slug: 'tobacco', description: 'Hookah tobacco. This category is for in-store browsing only.', sortOrder: 10 },
    { name: 'Hookahs', slug: 'hookahs', description: 'Hookahs and complete setups.', sortOrder: 20 },
    { name: 'Charcoal', slug: 'charcoal', description: 'Coconut charcoal and lighting accessories.', sortOrder: 30 },
    { name: 'Accessories', slug: 'accessories', description: 'Everything you need for your setup.', sortOrder: 40 },
    { name: 'Bowls', slug: 'bowls', description: 'Hookah bowls in a range of styles and materials.', sortOrder: 50 },
    { name: 'Merch', slug: 'merch', description: 'Branded apparel and accessories.', sortOrder: 60 },
    { name: 'E-cigarettes', slug: 'e-cigarettes', description: 'Devices and accessories.', sortOrder: 70 },
    { name: 'Oral tobacco', slug: 'oral-tobacco', description: 'Oral tobacco and related products.', sortOrder: 80 },
    { name: 'Tea', slug: 'tea', description: 'Tea collections.', sortOrder: 90 },
    { name: 'Electronic hookahs', slug: 'electronic-hookahs', description: 'Electronic hookah devices.', sortOrder: 100 },
  ];

  for (const category of storefrontCategories) {
    await prisma.category.upsert({
      where: { slug: category.slug },
      create: { ...category, showInMenu: true, showOnHome: true, isActive: true },
      update: { name: category.name, description: category.description, sortOrder: category.sortOrder, showInMenu: true, showOnHome: true },
    });
  }

  await prisma.category.updateMany({ where: { slug: 'legacy-tobacco' }, data: { name: 'Legacy Tobacco', description: 'Legacy category retained for historical records.', showInMenu: false, showOnHome: false } });

  for (const code of ALL_PERMISSION_CODES) {
    await prisma.permission.upsert({
      where: { code },
      create: {
        code,
        description: PERMISSION_DESCRIPTIONS[code],
      },
      update: {
        description: PERMISSION_DESCRIPTIONS[code],
      },
    });
  }

  const ownerRole = await prisma.role.upsert({
    where: { name: 'OWNER' },
    create: {
      name: 'OWNER',
      description: 'Full administrative access',
    },
    update: {},
  });

  const workerRole = await prisma.role.upsert({
    where: { name: 'WORKER' },
    create: {
      name: 'WORKER',
      description: 'Store employee with operational permissions',
    },
    update: {},
  });

  const ctoRole = await prisma.role.upsert({
    where: { name: 'CTO' },
    create: {
      name: 'CTO',
      description: 'Full administrative access (same as OWNER)',
    },
    update: {
      description: 'Full administrative access (same as OWNER)',
    },
  });

  const allPermissions = await prisma.permission.findMany();
  const byCode = new Map(allPermissions.map((p) => [p.code, p]));

  await prisma.rolePermission.deleteMany({ where: { roleId: ownerRole.id } });
  await prisma.rolePermission.createMany({
    data: OWNER_PERMISSIONS.map((code) => ({
      roleId: ownerRole.id,
      permissionId: byCode.get(code)!.id,
    })),
  });

  await prisma.rolePermission.deleteMany({ where: { roleId: ctoRole.id } });
  await prisma.rolePermission.createMany({
    data: OWNER_PERMISSIONS.map((code) => ({
      roleId: ctoRole.id,
      permissionId: byCode.get(code)!.id,
    })),
  });

  await prisma.rolePermission.deleteMany({ where: { roleId: workerRole.id } });
  await prisma.rolePermission.createMany({
    data: WORKER_DEFAULT_PERMISSIONS.map((code) => ({
      roleId: workerRole.id,
      permissionId: byCode.get(code)!.id,
    })),
  });

  const currency = (process.env.DEFAULT_CURRENCY ?? 'USD').toUpperCase();
  await prisma.systemSetting.upsert({
    where: { key: 'default_currency' },
    create: { key: 'default_currency', value: currency },
    update: { value: currency },
  });
  await prisma.systemSetting.upsert({
    where: { key: 'max_percent_discount' },
    create: {
      key: 'max_percent_discount',
      value: process.env.MAX_PERCENT_DISCOUNT ?? '100',
    },
    update: {},
  });
  await prisma.systemSetting.upsert({
    where: { key: 'max_fixed_discount' },
    create: {
      key: 'max_fixed_discount',
      value: process.env.MAX_FIXED_DISCOUNT ?? '10000',
    },
    update: {},
  });

  console.log('Seed completed: catalog categories, roles, permissions, and system settings.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
