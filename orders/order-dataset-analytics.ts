import { OrderStatus, Prisma } from '@prisma/client';

type HistoryFilters = {
  clientId?: string;
  status?: OrderStatus;
  dateFrom?: string;
  dateTo?: string;
};

type ProductAggregate = {
  productId: string | null;
  productName: string;
  sku: string;
  quantity: bigint;
  completedOrderCount: bigint;
  lastPurchaseAt: Date;
  unitPrice: Prisma.Decimal | null;
  totalsByCurrency: Array<{ currency: string; amount: string }>;
  productCount: bigint;
};

export async function analyzeOrderDataset(
  tx: Prisma.TransactionClient,
  filters: HistoryFilters,
  where: Prisma.OrderWhereInput,
  productLimit: number,
) {
  const purchaseScope = {
    ...where,
    AND: [{ status: OrderStatus.COMPLETED }],
  };
  const clauses = [Prisma.sql`o."status" = 'COMPLETED'::"OrderStatus"`];
  if (filters.clientId)
    clauses.push(Prisma.sql`o."clientId" = ${filters.clientId}::uuid`);
  if (filters.status)
    clauses.push(Prisma.sql`o."status" = ${filters.status}::"OrderStatus"`);
  if (filters.dateFrom)
    clauses.push(Prisma.sql`o."createdAt" >= ${new Date(filters.dateFrom)}`);
  if (filters.dateTo)
    clauses.push(Prisma.sql`o."createdAt" <= ${new Date(filters.dateTo)}`);
  const [statusGroups, productGroups, latestCompleted] = await Promise.all([
    tx.order.groupBy({
      by: ['status', 'currency'],
      where,
      _count: { _all: true },
      _sum: { totalAmount: true },
      _max: { createdAt: true },
      orderBy: [{ status: 'asc' }, { currency: 'asc' }],
    }),
    tx.$queryRaw<ProductAggregate[]>`
      WITH lines AS (
        SELECT
          CASE WHEN i."productId" IS NULL
            THEN json_build_array(i."sku", i."productName")::text
            ELSE i."productId"::text
          END AS key,
          i."productId", i."productName", i."sku", i."quantity",
          i."lineTotal", i."unitPrice", i."id", o."id" AS "orderId",
          o."currency", o."createdAt"
        FROM "OrderItem" i
        JOIN "Order" o ON o."id" = i."orderId"
        WHERE ${Prisma.join(clauses, ' AND ')}
      ),
      groups AS (
        SELECT key,
          sum("quantity") AS "quantity",
          count(DISTINCT "orderId") AS "completedOrderCount",
          max("createdAt") AS "lastPurchaseAt",
          CASE WHEN min("unitPrice") = max("unitPrice") AND count(DISTINCT "currency") = 1 THEN min("unitPrice") END AS "unitPrice",
          count(*) OVER () AS "productCount"
        FROM lines
        GROUP BY key
        ORDER BY "completedOrderCount" DESC, "quantity" DESC, key ASC
        LIMIT ${productLimit}
      ),
      names AS (
        SELECT DISTINCT ON (l.key) l.key, l."productId", l."productName", l."sku"
        FROM lines l JOIN groups g ON g.key = l.key
        ORDER BY l.key, l."createdAt" DESC, l."id" ASC
      ),
      totals AS (
        SELECT l.key, l."currency", sum(l."lineTotal")::text AS amount
        FROM lines l JOIN groups g ON g.key = l.key
        GROUP BY l.key, l."currency"
      ),
      amounts AS (
        SELECT key, json_agg(json_build_object('currency', "currency", 'amount', amount)
                             ORDER BY "currency") AS "totalsByCurrency"
        FROM totals GROUP BY key
      )
      SELECT names."productId", names."productName", names."sku", groups."quantity",
             groups."completedOrderCount", groups."lastPurchaseAt", groups."unitPrice",
             groups."productCount", amounts."totalsByCurrency"
      FROM groups JOIN names USING (key) JOIN amounts USING (key)
      ORDER BY groups."completedOrderCount" DESC, groups."quantity" DESC, groups.key ASC
    `,
    tx.order.findMany({
      where: purchaseScope,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: 2,
      include: { items: true },
    }),
  ]);

  const orderTotals = new Map<string, Prisma.Decimal>();
  const statuses = new Map<
    OrderStatus,
    {
      status: OrderStatus;
      count: number;
      totals: Array<{ currency: string; amount: string }>;
    }
  >();
  let orderCount = 0;
  let lastOrderAt: Date | null = null;
  let lastCompletedOrderAt: Date | null = null;
  for (const group of statusGroups) {
    const { status, currency } = group;
    const count = group._count._all;
    const amount = group._sum.totalAmount ?? new Prisma.Decimal(0);
    const date = group._max.createdAt;
    const entry = statuses.get(status) ?? { status, count: 0, totals: [] };
    entry.count += count;
    entry.totals.push({ currency, amount: amount.toFixed(2) });
    statuses.set(status, entry);
    orderTotals.set(
      currency,
      (orderTotals.get(currency) ?? new Prisma.Decimal(0)).plus(amount),
    );
    orderCount += count;
    if (date && (!lastOrderAt || date > lastOrderAt)) lastOrderAt = date;
    if (
      date &&
      status === OrderStatus.COMPLETED &&
      (!lastCompletedOrderAt || date > lastCompletedOrderAt)
    )
      lastCompletedOrderAt = date;
  }
  const completed = statuses.get(OrderStatus.COMPLETED);
  const completedOrderCount = completed?.count ?? 0;
  const productCount = Number(productGroups[0]?.productCount ?? 0n);
  const products = productGroups.map(
    ({
      productId,
      productName,
      sku,
      quantity,
      completedOrderCount: appearances,
      lastPurchaseAt,
      unitPrice,
      totalsByCurrency,
    }) => {
      const count = Number(appearances);
      return {
        productId,
        productName,
        sku,
        quantity: Number(quantity),
        completedOrderCount: count,
        lastPurchaseAt: lastPurchaseAt.toISOString(),
        totalsByCurrency,
        ...(unitPrice !== null ? { unitPrice: unitPrice.toNumber() } : {}),
        averageQuantityPerCompletedOrder: Number(
          (Number(quantity) / completedOrderCount).toFixed(4),
        ),
        averageQuantityPerOrderWhenPresent: Number(
          (Number(quantity) / count).toFixed(4),
        ),
        repeatedPurchase: count >= 2,
        recurringInObservedHistory: count >= 2,
      };
    },
  );

  return {
    facts: {
      basis: 'COMPLETED orders only',
      isComplete: true,
      completedOrderCount,
      completedTotals: completed?.totals ?? [],
      lastCompletedOrderAt: lastCompletedOrderAt?.toISOString() ?? null,
      lastOrderAt: lastOrderAt?.toISOString() ?? null,
      products,
      purchases: products,
      productCount,
      productPreviewComplete: products.length === productCount,
      orderCount,
      orderTotals: [...orderTotals].map(([currency, amount]) => ({
        currency,
        amount: amount.toFixed(2),
      })),
      ordersByStatus: [...statuses.values()],
      otherOrdersByStatus: [...statuses.values()]
        .filter(({ status }) => status !== OrderStatus.COMPLETED)
        .map(({ status, count }) => ({ status, count })),
      period: { from: filters.dateFrom ?? null, to: filters.dateTo ?? null },
      limitation:
        products.length < productCount
          ? 'Order counts and currency totals cover the full matching dataset. Product groups are a preview. Use row cursors for a complete line review.'
          : null,
    },
    latestCompleted,
  };
}
