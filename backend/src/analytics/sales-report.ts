import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Matches } from 'class-validator';
import type { AuthUser } from '../auth/types/auth-user.type.js';
import {
  hasFullAdminAccess,
  PERMISSIONS as P,
  type PermissionCode,
} from '../common/constants/permissions.js';
import type { PrismaService } from '../prisma/prisma.service.js';

export class SalesQuery {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) from!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) to!: string;
}

const day = 86400000;
export function reportRange({ from, to }: SalesQuery) {
  function parse(value: string) {
    const date = new Date(value + 'T00:00:00Z');
    if (
      !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== value ||
      date.getUTCFullYear() < 1000
    )
      throw new BadRequestException('Invalid report date');
    return date.getTime();
  }
  const start = parse(from);
  const end = parse(to) + day;
  if (end <= start || end - start > 366 * day)
    throw new BadRequestException('Select between 1 and 366 days');
  return {
    start: new Date(start),
    end: new Date(end),
    previous: new Date(start - (end - start)),
  };
}

type SalesRow = {
  currency: string;
  section: string;
  label: string;
  sku: string | null;
  orders: number;
  units: number;
  revenue: string;
  turnover: number | null;
};

export async function salesReport(
  db: PrismaService,
  user: AuthUser,
  query: SalesQuery,
  defaultCurrency: string,
) {
  const can = (code: PermissionCode) =>
    hasFullAdminAccess(user.role) || user.permissions.includes(code);
  if (!user.isActive || user.accountType === 'BUSINESS' || !can(P.ORDERS_READ))
    throw new ForbiddenException();
  const { start, end, previous } = reportRange(query);
  const groups = ['Products', 'Brands', 'Customers', 'Employees'].filter(
    (group) =>
      can(
        group === 'Employees'
          ? P.USERS_READ
          : group === 'Customers'
            ? P.CLIENTS_READ
            : P.PRODUCTS_READ,
      ),
  );
  const stock = can(P.INVENTORY_READ) && can(P.PRODUCTS_READ);
  // Only use recorded balances. A missing opening/closing movement is not zero inventory.
  const turnover = stock
    ? Prisma.sql`
    round(2.0 * sum(l.quantity) / nullif((
      SELECT m."quantityAfter"::bigint FROM "InventoryMovement" m
      WHERE m."productId"=l."productId" AND m."createdAt" < ${start}
      ORDER BY m."createdAt" DESC, m.id DESC LIMIT 1
    ) + (
      SELECT m."quantityAfter"::bigint FROM "InventoryMovement" m
      WHERE m."productId"=l."productId" AND m."createdAt" < ${end}
      ORDER BY m."createdAt" DESC, m.id DESC LIMIT 1
    ),0),2)::float8`
    : Prisma.sql`NULL::float8`;
  // Allocate the order total in cents by cumulative line value. Differences of
  // rounded boundaries sum exactly to the saved total, even with order discounts.
  const rows = await db.$queryRaw<SalesRow[]>(Prisma.sql`
    WITH sales AS (
      SELECT o.id, o."createdAt", o.currency, o."totalAmount" AS amount, o."clientId", o."createdById",
        coalesce((SELECT sum(i.quantity) FROM "OrderItem" i WHERE i."orderId"=o.id),0) AS units
      FROM "Order" o WHERE o.status='COMPLETED'
        AND o."createdAt">=${previous} AND o."createdAt"<${end}
    ), current_sales AS (SELECT * FROM sales WHERE "createdAt">=${start})
    ${
      can(P.PRODUCTS_READ)
        ? Prisma.sql`, weighted AS (
      SELECT s.currency,s.amount,i."orderId",i."productId",i."productName",i.sku,i.quantity,i."lineTotal",
        sum(i."lineTotal") OVER (PARTITION BY s.id ORDER BY i.id) AS running,
        sum(i."lineTotal") OVER (PARTITION BY s.id) AS gross
      FROM current_sales s JOIN "OrderItem" i ON i."orderId"=s.id
    ), lines AS (
      SELECT *, coalesce(round(amount * running / nullif(gross,0),2)
        - round(amount * (running-"lineTotal") / nullif(gross,0),2),0) AS net FROM weighted
    )`
        : Prisma.empty
    }
    SELECT currency,'Daily' AS section,to_char("createdAt",'YYYY-MM-DD') AS label,NULL::text AS sku,
      count(*)::int AS orders,sum(units)::int AS units,sum(amount)::text AS revenue,NULL::float8 AS turnover
    FROM sales GROUP BY currency,to_char("createdAt",'YYYY-MM-DD')
    ${
      can(P.PRODUCTS_READ)
        ? Prisma.sql`
    UNION ALL SELECT l.currency,'Products',max(l."productName"),l.sku,count(distinct l."orderId")::int,
      sum(l.quantity)::int,sum(l.net)::text,${turnover}
    FROM lines l GROUP BY l.currency,l."productId",l.sku
    UNION ALL SELECT l.currency,'Brands',coalesce(b.name,'Unassigned'),NULL,count(distinct l."orderId")::int,
      sum(l.quantity)::int,sum(l.net)::text,NULL
    FROM lines l LEFT JOIN "Product" p ON p.id=l."productId" LEFT JOIN "Brand" b ON b.id=p."brandId"
    GROUP BY l.currency,b.id,b.name`
        : Prisma.empty
    }
    ${
      can(P.CLIENTS_READ)
        ? Prisma.sql`
    UNION ALL SELECT s.currency,'Customers',coalesce(nullif(c."companyName",''),c.name,'Unknown customer'),NULL,
      count(*)::int,sum(s.units)::int,sum(s.amount)::text,NULL
    FROM current_sales s LEFT JOIN "Client" c ON c.id=s."clientId" GROUP BY s.currency,s."clientId",c.id
    UNION ALL SELECT currency,'Retention','Customers',NULL,
      count(*) FILTER(WHERE prior)::int,count(*) FILTER(WHERE prior AND recent)::int,'0',NULL
    FROM (SELECT currency,"clientId",bool_or("createdAt"<${start}) AS prior,bool_or("createdAt">=${start}) AS recent
      FROM sales WHERE "clientId" IS NOT NULL GROUP BY currency,"clientId") cohort GROUP BY currency`
        : Prisma.empty
    }
    ${
      can(P.USERS_READ)
        ? Prisma.sql`
    UNION ALL SELECT s.currency,'Employees',coalesce(nullif(trim(concat_ws(' ',u."firstName",u."lastName")),''),'Unassigned'),NULL,
      count(*)::int,sum(s.units)::int,sum(s.amount)::text,NULL
    FROM current_sales s LEFT JOIN "User" u ON u.id=s."createdById" GROUP BY s.currency,s."createdById",u.id`
        : Prisma.empty
    }
    ORDER BY 1,2,3
  `);
  const currencies = [...new Set(rows.map((r) => r.currency))];
  if (!currencies.length) currencies.push(defaultCurrency);
  return {
    from: query.from,
    to: query.to,
    previous: previous.toISOString().slice(0, 10),
    groups,
    stock,
    reports: currencies.map((currency) => {
      const data = rows.filter((r) => r.currency === currency);
      const cohort = data.find((r) => r.section === 'Retention');
      return {
        currency,
        retention: cohort
          ? { previous: cohort.orders, returning: cohort.units }
          : null,
        rows: data
          .filter((r) => r.section !== 'Retention')
          .map(({ section, label, sku, orders, units, revenue, turnover }) => ({
            section,
            label,
            sku,
            orders,
            units,
            revenue,
            turnover,
          })),
      };
    }),
  };
}
