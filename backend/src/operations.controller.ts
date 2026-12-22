import { SalesQuery, salesReport } from './analytics/sales-report.js';
import { activeAlerts } from './common/operational-alerts.js';
import { OrderStatus, Prisma } from '@prisma/client';
import {
  ForbiddenException,
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsBoolean,
  IsIn,
  IsEnum,
  IsOptional,
  IsInt,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { PrismaService } from './prisma/prisma.service.js';
import { AuditService } from './audit/audit.service.js';
import { OrdersService } from './orders/orders.service.js';
import { InventoryService } from './inventory/inventory.service.js';
import { AdjustInventoryDto } from './inventory/dto/adjust-inventory.dto.js';
import { CurrentUser } from './common/decorators/current-user.decorator.js';
import { RequirePermissions as Allow } from './common/decorators/permissions.decorator.js';
import {
  PERMISSIONS as P,
  hasFullAdminAccess,
  type PermissionCode,
} from './common/constants/permissions.js';
import type { AuthUser } from './auth/types/auth-user.type.js';
import { PaginationQueryDto } from './common/dto/pagination.dto.js';
import { ConfigService } from '@nestjs/config';

class HistoryQuery extends PaginationQueryDto {
  @IsOptional() @IsEnum(OrderStatus) status?: OrderStatus;
  @IsOptional() @IsString() @Length(1, 80) search?: string;
}
class Batch {
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  ids!: string[];
}
class Transition extends Batch {
  @IsIn(['confirm', 'complete']) action!: 'confirm' | 'complete';
}
class Adjustment extends AdjustInventoryDto {
  @IsUUID() productId!: string;
}
class Adjustments {
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique((item: Adjustment) => item?.productId)
  @Type(() => Adjustment)
  @ValidateNested({ each: true })
  items!: Adjustment[];
}
class Minimum {
  @ValidateIf((_, v) => v !== null) @IsInt() @Min(0) @Max(2147483647) minimum!:
    number | null;
}
class Address {
  @IsString() @Length(1, 500) @Matches(/\S/) address!: string;
}
class Rate {
  @IsString() @Length(1, 100) sku!: string;
  @IsBoolean() percent!: boolean;
  @Matches(/^\d{1,10}(\.\d{1,2})?$/) amount!: string;
}

async function applyBatch(
  ids: string[],
  run: (id: string) => Promise<unknown>,
) {
  const failed: string[] = [];
  for (const id of ids) {
    try {
      await run(id);
    } catch {
      failed.push(id);
    }
  }
  return { failed };
}

@Controller('operations')
export class OperationsController {
  constructor(
    private db: PrismaService,
    private inventory: InventoryService,
    private orders: OrdersService,
    private audit: AuditService,
    private config: ConfigService,
  ) {}
  private readonly editors = new Map<string, Map<string, number>>();
  @Post('orders/:id/presence')
  @Allow(P.ORDERS_READ, P.ORDERS_UPDATE)
  presence(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    const now = Date.now();
    for (const [key, users] of this.editors) {
      for (const [actor, time] of users)
        if (now - time > 35000) users.delete(actor);
      if (!users.size) this.editors.delete(key);
    }
    const users = this.editors.get(id) ?? new Map<string, number>();
    users.set(user.id, now);
    this.editors.set(id, users);
    return { other: users.size > 1 };
  }

  @Get('clients/:id/quote')
  @Allow(P.CLIENTS_READ, P.PRODUCTS_READ)
  async quote(
    @Param('id', ParseUUIDPipe) clientId: string,
    @CurrentUser() user: AuthUser,
  ) {
    if (
      !hasFullAdminAccess(user.role) &&
      !user.permissions.some(
        (code) => code === P.ORDERS_CREATE || code === P.ORDERS_UPDATE,
      )
    )
      throw new ForbiddenException();
    const rates = await this.db.clientRate.findMany({
      where: { clientId },
      include: { product: { select: { businessPrice: true } } },
    });
    return Object.fromEntries(
      rates.map((r) => [
        r.productId,
        r.percent
          ? r.product.businessPrice
              .mul(new Prisma.Decimal(100).minus(r.amount))
              .div(100)
              .toFixed(2)
          : r.amount.toFixed(2),
      ]),
    );
  }

  @Get('notifications')
  async notifications(@CurrentUser() user: AuthUser) {
    if (!user.isActive || user.accountType === 'BUSINESS') throw new ForbiddenException();
    const full = hasFullAdminAccess(user.role);
    const orders = full || user.permissions.includes(P.ORDERS_READ)
      ? await this.db.order.findMany({
          orderBy: [{createdAt:'desc'}, {id:'asc'}], take:20,
          select:{id:true, orderNumber:true, createdAt:true, client:{select:{name:true,companyName:true}}},
        })
      : [];
    const alerts = full || user.permissions.includes(P.SETTINGS_MANAGE) ? await activeAlerts() : [];
    return {orders,alerts};
  }

  @Get('analytics')
  @Allow(P.ORDERS_READ)
  analytics(@CurrentUser() user: AuthUser, @Query() query: SalesQuery) {
    return salesReport(this.db, user, query, this.config.getOrThrow<string>('defaultCurrency'));
  }

  // Equal rolling 24-hour buckets. Status counts describe today's status
  // of each creation cohort, not historical snapshots of open orders.
  @Get('trends')
  async trends(@CurrentUser() user: AuthUser) {
    const can = (code: PermissionCode) =>
      user.isActive && user.accountType !== 'BUSINESS' &&
      (hasFullAdminAccess(user.role) || user.permissions.includes(code));
    const series: Record<string, number[]> = {};
    const end = new Date();
    const start = new Date(end.getTime() - 8 * 86400000);
    const bucket = Prisma.sql`floor(extract(epoch from ("createdAt" - ${start}::timestamp)) / 86400)::int`;
    const range = Prisma.sql`"createdAt" >= ${start} AND "createdAt" < ${end}`;
    const empty = () => Array<number>(8).fill(0);
    if (can(P.ORDERS_READ)) {
      const rows = await this.db.$queryRaw<{day:number; total:number; drafts:number; confirmed:number}[]>`
        SELECT ${bucket} AS day, count(*)::int AS total,
          (count(*) FILTER (WHERE status='DRAFT'))::int AS drafts,
          (count(*) FILTER (WHERE status='CONFIRMED'))::int AS confirmed
        FROM "Order" WHERE ${range} GROUP BY 1`;
      const all = empty(), drafts = empty(), confirmed = empty();
      for (const row of rows) {
        all[row.day] = row.total;
        drafts[row.day] = row.drafts;
        confirmed[row.day] = row.confirmed;
      }
      Object.assign(series, { newOrders: all, draftOrders: drafts, confirmedOrders: confirmed });
    }
    if (can(P.PRODUCTS_READ)) {
      const rows = await this.db.$queryRaw<{day:number; total:number}[]>`
        SELECT ${bucket} AS day, count(*)::int AS total FROM "Product" WHERE ${range} GROUP BY 1`;
      const products = empty();
      for (const row of rows) products[row.day] = row.total;
      series.products = products;
    }
    return series;
  }

  @Get('overview')
  async overview(@CurrentUser() user: AuthUser) {
    const can = (code: PermissionCode) =>
      user.isActive &&
      user.accountType !== 'BUSINESS' &&
      (hasFullAdminAccess(user.role) || user.permissions.includes(code));
    const [orders, inventory, products, activity] = await Promise.all([
      can(P.ORDERS_READ)
        ? this.db
            .$transaction([
              this.db.order.count({
                where: { createdAt: { gte: new Date(Date.now() - 86400000) } },
              }),
              this.db.order.count({ where: { status: 'DRAFT' } }),
              this.db.order.count({ where: { status: 'CONFIRMED' } }),
              this.db.order.findMany({
                take: 5,
                orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
                select: {
                  id: true,
                  orderNumber: true,
                  status: true,
                  createdAt: true,
                  totalAmount: true,
                  currency: true,
                  client: {
                    select: { name: true, companyName: true, type: true },
                  },
                },
              }),
            ])
            .then(([newOrders, draftOrders, confirmedOrders, recent]) => ({
              newOrders,
              draftOrders,
              confirmedOrders,
              recent,
            }))
        : null,
      can(P.INVENTORY_READ) ? this.inventory.summary() : null,
      can(P.PRODUCTS_READ) ? this.db.product.count() : null,
      can(P.AUDIT_READ)
        ? this.audit.findAll({ limit: 5 }).then((r) => r.data)
        : null,
    ]);
    return { orders, inventory, products, activity };
  }
  @Post('orders')
  @Allow(P.ORDERS_UPDATE)
  transition(@Body() dto: Transition, @CurrentUser() user: AuthUser) {
    return applyBatch(dto.ids, (id) =>
      dto.action === 'confirm'
        ? this.orders.updateStatus(id, 'CONFIRMED', user)
        : this.orders.completeOrder(id, user),
    );
  }
  @Post('orders/delete')
  @Allow(P.ORDERS_DELETE)
  remove(@Body() dto: Batch, @CurrentUser() user: AuthUser) {
    return applyBatch(dto.ids, (id) => this.orders.remove(id, user.id));
  }
  @Post('stock')
  @Allow(P.INVENTORY_ADJUST)
  adjust(@Body() dto: Adjustments, @CurrentUser() user: AuthUser) {
    return applyBatch(
      dto.items.map((i) => i.productId),
      (id) =>
        this.inventory.adjust(
          id,
          dto.items.find((i) => i.productId === id)!,
          user.id,
        ),
    );
  }
  @Patch('minimum/:id')
  @Allow(P.INVENTORY_ADJUST)
  minimum(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: Minimum,
    @CurrentUser() user: AuthUser,
  ) {
    return this.db.$transaction(async (tx) => {
      const row = await tx.inventory.update({
        where: { productId: id },
        data: { minimum: dto.minimum },
      });
      await this.audit.log(
        {
          userId: user.id,
          entityId: id,
          entityType: 'Inventory',
          action: 'inventory.minimum',
          metadata: { minimum: dto.minimum },
        },
        tx,
      );
      return row;
    });
  }
  @Get('clients/:id/orders')
  @Allow(P.CLIENTS_READ, P.ORDERS_READ)
  async history(
    @Param('id', ParseUUIDPipe) clientId: string,
    @Query() query: HistoryQuery,
  ) {
    const where: Prisma.OrderWhereInput = {
      clientId, status: query.status,
      ...(query.search ? { orderNumber: { contains: query.search, mode: 'insensitive' } } : {}),
    };
    const [totals, frequent, orders, count, summary] = await Promise.all([
      this.db.order.groupBy({
        by: ['currency'],
        where: { clientId, status: 'COMPLETED' },
        _sum: { totalAmount: true },
        _avg: { totalAmount: true },
      }),
      this.db.orderItem.groupBy({
        by: ['sku', 'productName'],
        where: { order: { clientId, status: 'COMPLETED' } },
        _sum: { quantity: true },
        orderBy: { _sum: { quantity: 'desc' } },
        take: 5,
      }),
      this.db.order.findMany({
        where,
        take: 10,
        skip: ((query.page ?? 1) - 1) * 10,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          orderNumber: true,
          status: true,
          createdAt: true,
          totalAmount: true,
          currency: true,
        },
      }),
      this.db.order.count({ where }),
      this.db.order.aggregate({ where: { clientId }, _count: true, _max: { createdAt: true } }),
    ]);
    return { totals, frequent, orders, count, orderCount: summary._count, lastOrder: summary._max.createdAt };
  }
  @Get('clients/:id/addresses')
  @Allow(P.CLIENTS_READ)
  addresses(@Param('id', ParseUUIDPipe) clientId: string) {
    return this.db.deliveryAddress.findMany({ where: { clientId } });
  }
  @Post('clients/:id/addresses')
  @Allow(P.CLIENTS_UPDATE)
  address(@Param('id', ParseUUIDPipe) clientId: string, @Body() dto: Address) {
    const data = { clientId, address: dto.address };
    return this.db.deliveryAddress.upsert({
      where: { clientId_address: data },
      create: data,
      update: {},
    });
  }
  @Delete('clients/:id/addresses/:address')
  @Allow(P.CLIENTS_UPDATE)
  removeAddress(
    @Param('id', ParseUUIDPipe) clientId: string,
    @Param('address', ParseUUIDPipe) id: string,
  ) {
    return this.db.deliveryAddress.deleteMany({ where: { clientId, id } });
  }
  @Get('clients/:id/rates')
  @Allow(P.CLIENTS_READ, P.PRICING_READ)
  rates(@Param('id', ParseUUIDPipe) clientId: string) {
    return this.db.clientRate.findMany({
      where: { clientId },
      include: { product: { select: { sku: true, name: true } } },
    });
  }
  @Post('clients/:id/rates')
  @Allow(P.CLIENTS_UPDATE, P.PRICING_UPDATE, P.DISCOUNTS_CONFIGURE)
  async rate(
    @Param('id', ParseUUIDPipe) clientId: string,
    @Body() dto: Rate,
    @CurrentUser() user: AuthUser,
  ) {
    const product = await this.db.product.findUnique({
      where: { sku: dto.sku },
    });
    if (!product) throw new BadRequestException('Unknown SKU');
    if (
      dto.percent &&
      Number(dto.amount) >
        Math.min(100, this.config.get<number>('maxPercentDiscount', 100))
    )
      throw new BadRequestException('Discount exceeds limit');
    const key = { clientId, productId: product.id };
    const data = { percent: dto.percent, amount: dto.amount };
    return this.db.$transaction(async (tx) => {
      await this.audit.log(
        {
          action: 'client.rate',
          entityType: 'Client',
          entityId: clientId,
          userId: user.id,
          metadata: { ...data, productId: product.id },
        },
        tx,
      );
      return tx.clientRate.upsert({
        where: { clientId_productId: key },
        create: { ...key, ...data },
        update: data,
      });
    });
  }
  @Delete('clients/:id/rates/:product')
  @Allow(P.CLIENTS_UPDATE, P.PRICING_UPDATE, P.DISCOUNTS_CONFIGURE)
  removeRate(
    @Param('id', ParseUUIDPipe) clientId: string,
    @Param('product', ParseUUIDPipe) productId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.db.$transaction(async tx=>{
      const result=await tx.clientRate.deleteMany({where:{clientId,productId}});
      if(result.count) await this.audit.log({userId:user.id,entityId:clientId,entityType:'Client',action:'client.rate.remove',metadata:{productId}},tx);
      return result;
    });
  }
}
