import { InventoryMovementType, OrderStatus, Prisma, PrismaClient } from '@prisma/client';
import { assertSafeDemoDatabase } from './demo-safety.js';
import {
  buildDemoOrders,
  DEMO_CLIENTS,
  DEMO_CURRENCY,
  DEMO_ORDER_PREFIX,
  DEMO_PRODUCTS,
  type DemoOrderPlan,
  type DemoProductKey,
} from './demo-data.js';

const prisma = new PrismaClient();
const STOCK_DEDUCTION_STATUSES = new Set<OrderStatus>([OrderStatus.CONFIRMED, OrderStatus.COMPLETED]);

type DemoProductRow = {
  id: string;
  name: string;
  sku: string;
  businessPrice: Prisma.Decimal;
  currency: string;
  weightGrams: number | null;
};

function totalFor(items: Array<{ unitPrice: Prisma.Decimal; quantity: number }>) {
  return items.reduce(
    (total, item) => total.plus(item.unitPrice.mul(item.quantity)),
    new Prisma.Decimal(0),
  );
}

async function seedDemo() {
  const plans = buildDemoOrders(new Date());

  await prisma.$transaction(async (tx) => {
    const owner = await tx.user.findFirst({
      where: { role: { name: 'OWNER' }, isActive: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    if (!owner) {
      throw new Error('No active OWNER user exists. Create an owner before loading demo data.');
    }

    const clientIdByKey = new Map<DemoOrderPlan['clientKey'], string>();
    for (const spec of DEMO_CLIENTS) {
      const client = await tx.client.upsert({
        where: { id: spec.id },
        create: {
          id: spec.id,
          type: 'BUSINESS',
          name: spec.name,
          companyName: spec.companyName,
          email: spec.email,
          city: spec.city,
          isActive: true,
          createdById: owner.id,
        },
        update: {
          type: 'BUSINESS',
          name: spec.name,
          companyName: spec.companyName,
          city: spec.city,
          isActive: true,
          createdById: owner.id,
        },
        select: { id: true },
      });
      clientIdByKey.set(spec.key, client.id);
    }

    const productByKey = new Map<DemoProductKey, DemoProductRow>();
    for (const spec of DEMO_PRODUCTS) {
      const product = await tx.product.upsert({
        where: { sku: spec.sku },
        create: {
          name: spec.name,
          slug: spec.slug,
          sku: spec.sku,
          retailPrice: new Prisma.Decimal(spec.retailPrice),
          businessPrice: new Prisma.Decimal(spec.businessPrice),
          currency: DEMO_CURRENCY,
          unit: spec.unit,
          weightGrams: spec.weightGrams,
          isActive: true,
          createdById: owner.id,
          updatedById: owner.id,
        },
        update: {
          name: spec.name,
          slug: spec.slug,
          retailPrice: new Prisma.Decimal(spec.retailPrice),
          businessPrice: new Prisma.Decimal(spec.businessPrice),
          currency: DEMO_CURRENCY,
          unit: spec.unit,
          weightGrams: spec.weightGrams,
          isActive: true,
          updatedById: owner.id,
        },
        select: { id: true, name: true, sku: true, businessPrice: true, currency: true, weightGrams: true },
      });
      productByKey.set(spec.key, product);
    }

    const orderPrefix = { orderNumber: { startsWith: DEMO_ORDER_PREFIX } };
    const oldOrders = await tx.order.findMany({ where: orderPrefix, select: { id: true } });
    if (oldOrders.length) {
      await tx.inventoryMovement.deleteMany({
        where: { referenceType: 'ORDER', referenceId: { in: oldOrders.map(({ id }) => id) } },
      });
      await tx.order.deleteMany({ where: orderPrefix });
    }

    const demoProductIds = [...productByKey.values()].map(({ id }) => id);
    await tx.inventoryMovement.deleteMany({ where: { productId: { in: demoProductIds } } });

    const deductedByProduct = new Map<DemoProductKey, number>();
    for (const plan of plans) {
      if (!STOCK_DEDUCTION_STATUSES.has(plan.status)) continue;
      for (const item of plan.items) {
        deductedByProduct.set(item.productKey, (deductedByProduct.get(item.productKey) ?? 0) + item.quantity);
      }
    }

    const openingStockDate = new Date();
    openingStockDate.setUTCHours(0, 0, 0, 0);
    openingStockDate.setUTCDate(openingStockDate.getUTCDate() - 181);
    const currentStockByProduct = new Map<DemoProductKey, number>();
    for (const spec of DEMO_PRODUCTS) {
      const product = productByKey.get(spec.key)!;
      const openingQuantity = spec.finalStock + (deductedByProduct.get(spec.key) ?? 0);
      await tx.inventory.upsert({
        where: { productId: product.id },
        create: { productId: product.id, quantity: openingQuantity, minimum: spec.minimum },
        update: { quantity: openingQuantity, minimum: spec.minimum },
      });
      await tx.inventoryMovement.create({
        data: {
          productId: product.id,
          type: InventoryMovementType.INBOUND,
          quantityChange: openingQuantity,
          quantityBefore: 0,
          quantityAfter: openingQuantity,
          reason: 'Kaufbund demo opening stock',
          referenceType: 'DEMO_STOCK',
          referenceId: product.id,
          createdById: owner.id,
          createdAt: openingStockDate,
        },
      });
      currentStockByProduct.set(spec.key, openingQuantity);
    }

    const orderIdByNumber = new Map<string, string>();
    for (const plan of plans) {
      const clientId = clientIdByKey.get(plan.clientKey);
      if (!clientId) throw new Error(`Missing demo client ${plan.clientKey}.`);
      const lines = plan.items.map((item) => {
        const product = productByKey.get(item.productKey);
        if (!product) throw new Error(`Missing demo product ${item.productKey}.`);
        const unitPrice = new Prisma.Decimal(product.businessPrice);
        const lineTotal = unitPrice.mul(item.quantity);
        return {
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          weightGrams: product.weightGrams,
          quantity: item.quantity,
          unitPrice,
          lineTotal,
        };
      });
      const total = totalFor(lines);
      const deducted = STOCK_DEDUCTION_STATUSES.has(plan.status);
      const order = await tx.order.create({
        data: {
          orderNumber: plan.orderNumber,
          clientId,
          status: plan.status,
          subtotal: total.toFixed(2),
          discountAmount: '0.00',
          totalAmount: total.toFixed(2),
          currency: DEMO_CURRENCY,
          inventoryDeducted: deducted,
          inventoryReturned: false,
          createdById: owner.id,
          updatedById: owner.id,
          createdAt: plan.createdAt,
          updatedAt: plan.createdAt,
          items: {
            create: lines.map((line) => ({
              productId: line.productId,
              productName: line.productName,
              sku: line.sku,
              weightGrams: line.weightGrams,
              quantity: line.quantity,
              unitPrice: line.unitPrice.toFixed(2),
              discountAmount: '0.00',
              lineTotal: line.lineTotal.toFixed(2),
            })),
          },
        },
        select: { id: true },
      });
      orderIdByNumber.set(plan.orderNumber, order.id);
    }

    const stockPlans = plans
      .filter(({ status }) => STOCK_DEDUCTION_STATUSES.has(status))
      .toSorted((left, right) => left.createdAt.getTime() - right.createdAt.getTime()
        || left.orderNumber.localeCompare(right.orderNumber));
    for (const plan of stockPlans) {
      const orderId = orderIdByNumber.get(plan.orderNumber);
      if (!orderId) throw new Error(`Missing demo order ${plan.orderNumber}.`);
      const orderedItems = [...plan.items].toSorted((left, right) =>
        productByKey.get(left.productKey)!.id.localeCompare(productByKey.get(right.productKey)!.id));
      for (const item of orderedItems) {
        const product = productByKey.get(item.productKey)!;
        const quantityBefore = currentStockByProduct.get(item.productKey) ?? 0;
        const quantityAfter = quantityBefore - item.quantity;
        if (quantityAfter < 0) throw new Error(`Demo stock is insufficient for ${product.sku}.`);
        await tx.inventory.update({ where: { productId: product.id }, data: { quantity: quantityAfter } });
        await tx.inventoryMovement.create({
          data: {
            productId: product.id,
            type: InventoryMovementType.ORDER_DEDUCT,
            quantityChange: -item.quantity,
            quantityBefore,
            quantityAfter,
            reason: `Order ${plan.orderNumber} confirmed`,
            referenceType: 'ORDER',
            referenceId: orderId,
            createdById: owner.id,
            createdAt: plan.createdAt,
          },
        });
        currentStockByProduct.set(item.productKey, quantityAfter);
      }
    }

    for (const spec of DEMO_PRODUCTS) {
      if (currentStockByProduct.get(spec.key) !== spec.finalStock) {
        throw new Error(`Demo stock did not reconcile for ${spec.sku}.`);
      }
    }
  }, { maxWait: 10_000, timeout: 120_000 });

  console.log(`Demo data loaded: ${DEMO_CLIENTS.length} business customers, ${DEMO_PRODUCTS.length} products, ${plans.length} orders.`);
  console.log('Espresso Roma: 86 bags in stock, $18.00 USD business price.');
}

try {
  assertSafeDemoDatabase({
    databaseUrl: process.env.DATABASE_URL,
    nodeEnv: process.env.NODE_ENV,
    allowDockerDatabaseHost: process.env.ALLOW_DOCKER_DATABASE_HOST,
  });
  await seedDemo();
} catch (error) {
  console.error(`Demo data was not loaded: ${error instanceof Error ? error.message : 'unknown error'}`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
