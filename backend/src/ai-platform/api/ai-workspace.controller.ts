import {
  Body,
  Controller,
  Delete,
  Get,
  Post,
  Patch,
  Param,
  ParseUUIDPipe,
  UseGuards,
  Injectable,
  Logger,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  IsIn,
  IsString,
  IsInt,
  IsOptional,
  Min,
  Max,
  Matches,
  MaxLength,
  IsBoolean,
} from 'class-validator';
import type { AuthUser } from '../../auth/types/auth-user.type.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  PERMISSIONS as P,
  type PermissionCode,
} from '../../common/constants/permissions.js';
import { AiPermissionsGuard } from '../authorization/ai-permissions.guard.js';
import { RequireAiPermissions } from '../authorization/ai-permissions.decorator.js';
import { AiAuthorizationService } from '../authorization/ai-authorization.service.js';
import { AiPlatformAvailabilityService } from '../ai-platform-availability.service.js';
import { AiFinancialControlService } from '../finance/ai-financial-control.service.js';
import { AiRuntimeSettingsService } from '../admin/ai-runtime-settings.service.js';

const required = {
  sales: [P.ORDERS_READ],
  stock: [P.INVENTORY_READ, P.ORDERS_READ, P.PRODUCTS_READ],
  customers: [P.CLIENTS_READ, P.ORDERS_READ],
  dormant: [P.PRODUCTS_READ, P.ORDERS_READ, P.INVENTORY_READ],
};
type Kind = keyof typeof required;
const kinds = Object.keys(required) as Kind[];
class Schedule {
  @IsOptional() @IsInt() @Min(0) @Max(59) minute?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1000000) threshold?: number;
  @IsIn(kinds) kind!: Kind;
  @IsInt() @Min(0) @Max(23) hour!: number;
  @IsOptional() @IsInt() @Min(0) @Max(6) weekday?: number | null;
  @IsBoolean() enabled!: boolean;
}
class Note {
  @IsString() @Matches(/\S/) @MaxLength(500) body!: string;
}
export function nextDigest(
  now: Date,
  hour: number,
  weekday?: number | null,
  minute = 0,
) {
  const next = new Date(now);
  next.setUTCHours(hour, minute, 0, 0);
  if (next <= now) next.setUTCDate(next.getUTCDate() + 1);
  if (weekday != null)
    next.setUTCDate(next.getUTCDate() + ((weekday - next.getUTCDay() + 7) % 7));
  return next;
}
export function permitted(
  kind: string,
  grants: PermissionCode[],
): kind is Kind {
  return kinds.some(
    (key) => key === kind && required[key].every((p) => grants.includes(p)),
  );
}

@Injectable()
export class DigestService {
  private timer?: ReturnType<typeof setInterval>;
  private busy = false;
  private logger = new Logger(DigestService.name);
  constructor(
    private db: PrismaService,
    private access: AiAuthorizationService,
    private availability: AiPlatformAvailabilityService,
    private finance: AiFinancialControlService,
    private settings: AiRuntimeSettingsService,
  ) {}
  onModuleInit() {
    if (!this.availability.isEnabled()) return;
    this.timer = setInterval(
      () =>
        void this.tick().catch(() =>
          this.logger.warn('Digest refresh deferred'),
        ),
      60000,
    );
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  async tick() {
    if (this.busy || !this.availability.isEnabled()) return;
    this.busy = true;
    try {
      const now = new Date();
      const due = await this.db.aiDigest.findMany({
        where: { enabled: true, nextAt: { lte: now } },
        take: 50,
        orderBy: { nextAt: 'asc' },
      });
      if (!due.length || !(await this.finance.isEnabled())) return;
      await this.settings.assertActive();
      for (const row of due) {
        const { id, ownerId, kind, nextAt, hour, minute, threshold, weekday } =
          row;
        const where = {
          id,
          ownerId,
          nextAt,
          hour,
          minute,
          threshold,
          weekday,
          enabled: true,
        };
        try {
          this.availability.assertPrivateBetaUser(ownerId);
          const grants = await this.access.assertPermissions(ownerId);
          if (!permitted(kind, grants)) throw new ForbiddenException();
          const { report, count } = await this.report(kind, now);
          const previous = Array.isArray(row.history)
            ? row.history.slice(0, 9)
            : [];
          await this.db.aiDigest.updateMany({
            where,
            data: {
              nextAt: nextDigest(now, hour, weekday, minute),
              ...(count >= threshold
                ? {
                    lastAt: now,
                    history: [{ at: now.toISOString(), report }, ...previous],
                  }
                : {}),
            },
          });
        } catch (error) {
          if (error instanceof ForbiddenException)
            await this.db.aiDigest.updateMany({
              where,
              data: { enabled: false },
            });
          else this.logger.warn('Digest calculation deferred');
        }
      }
    } finally {
      this.busy = false;
    }
  }
  async report(kind: Kind, now: Date) {
    const since = (days: number) => new Date(now.getTime() - days * 86400000);
    if (kind === 'sales') {
      const rows = await this.db.order.groupBy({
        by: ['currency'],
        where: { status: 'COMPLETED', createdAt: { gte: since(7), lt: now } },
        _count: true,
        _sum: { totalAmount: true },
      });
      return {
        count: rows.reduce((n, r) => n + r._count, 0),
        report:
          rows
            .map(
              (r) =>
                r._count +
                ' completed · ' +
                r.currency +
                ' ' +
                r._sum.totalAmount?.toFixed(2),
            )
            .join(' / ') || 'No completed orders in 7 days',
      };
    }
    if (kind === 'customers') {
      const count = await this.db.client.count({
        where: {
          isActive: true,
          orders: {
            some: { status: 'COMPLETED' },
            none: { status: 'COMPLETED', createdAt: { gte: since(30) } },
          },
        },
      });
      return {
        count,
        report:
          count + ' active customers without a repeat purchase in 30 days',
      };
    }
    if (kind === 'dormant') {
      const rows = await this.db.$queryRaw<{ count: number }[]>`
        SELECT count(*)::int AS count FROM "Inventory" i JOIN "Product" p ON p.id=i."productId"
        WHERE i.quantity>0 AND p."isActive" AND p."createdAt"<=${since(60)}
        AND NOT EXISTS (SELECT 1 FROM "OrderItem" l JOIN "Order" o ON o.id=l."orderId"
          WHERE l."productId"=p.id AND o.status='COMPLETED' AND o."createdAt">=${since(60)})`;
      return {
        count: rows[0]?.count ?? 0,
        report:
          (rows[0]?.count ?? 0) + ' stocked products without sales in 60 days',
      };
    }
    const rows = await this.db.$queryRaw<{ risk: number; empty: number }[]>`
      SELECT count(*) FILTER(WHERE i.quantity>0 AND i.quantity::bigint*30 < d.units*7)::int AS risk,
      count(*) FILTER(WHERE i.quantity<=0)::int AS empty FROM "Inventory" i
      JOIN "Product" p ON p.id=i."productId" LEFT JOIN (
        SELECT l."productId",sum(l.quantity) AS units FROM "OrderItem" l JOIN "Order" o ON o.id=l."orderId"
        WHERE o.status='COMPLETED' AND o."createdAt">=${since(30)} AND o."createdAt"<${now} GROUP BY l."productId"
      ) d ON d."productId"=i."productId" WHERE p."isActive"`;
    return {
      count: (rows[0]?.risk ?? 0) + (rows[0]?.empty ?? 0),
      report:
        (rows[0]?.risk ?? 0) +
        ' below 7 days of stock · ' +
        (rows[0]?.empty ?? 0) +
        ' out of stock',
    };
  }
}

@Controller('ai/v2/workspace')
@UseGuards(AiPermissionsGuard)
@RequireAiPermissions()
export class AiWorkspaceController {
  constructor(
    private db: PrismaService,
    private access: AiAuthorizationService,
    private reports: DigestService,
  ) {}
  @Get()
  async list(@CurrentUser() user: AuthUser) {
    const ownerId = user.id;
    const grants = await this.access.assertPermissions(ownerId);
    const allowed = kinds.filter((k) => permitted(k, grants));
    const [notes, digests] = await Promise.all([
      this.db.aiWorkspaceNote.findMany({
        where: { OR: [{ ownerId }, { shared: true }] },
        select: { id: true, shared: true, body: true },
        orderBy: { updatedAt: 'desc' },
        take: 100,
      }),
      this.db.aiDigest.findMany({
        where: { ownerId, kind: { in: allowed } },
        select: {
          kind: true,
          weekday: true,
          hour: true,
          minute: true,
          threshold: true,
          enabled: true,
          nextAt: true,
          lastAt: true,
          history: true,
        },
      }),
    ]);
    return { notes, digests, allowed };
  }
  @Post('notes')
  create(@CurrentUser() user: AuthUser, @Body() dto: Note) {
    return this.db.aiWorkspaceNote.create({
      data: { ownerId: user.id, body: dto.body.trim() },
      select: { id: true },
    });
  }
  @Post('business')
  @RequireAiPermissions(P.AI_ADMIN)
  share(@CurrentUser() user: AuthUser, @Body() dto: Note) {
    return this.db.aiWorkspaceNote.create({
      data: { ownerId: user.id, shared: true, body: dto.body.trim() },
      select: { id: true },
    });
  }
  @Patch('notes/:id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: Note,
  ) {
    return this.db.aiWorkspaceNote.updateMany({
      where: { id, ownerId: user.id, shared: false },
      data: { body: dto.body.trim() },
    });
  }
  @Delete('notes/:id')
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.db.aiWorkspaceNote.deleteMany({
      where: { id, ownerId: user.id, shared: false },
    });
  }
  @Patch('business/:id')
  @RequireAiPermissions(P.AI_ADMIN)
  updateShared(@Param('id', ParseUUIDPipe) id: string, @Body() dto: Note) {
    return this.db.aiWorkspaceNote.updateMany({
      where: { id, shared: true },
      data: { body: dto.body.trim() },
    });
  }
  @Delete('business/:id')
  @RequireAiPermissions(P.AI_ADMIN)
  removeShared(@Param('id', ParseUUIDPipe) id: string) {
    return this.db.aiWorkspaceNote.deleteMany({ where: { id, shared: true } });
  }
  @Delete('schedule/:kind')
  async removeSchedule(@CurrentUser() user:AuthUser,@Param('kind') kind:string){
    if(!permitted(kind,await this.access.assertPermissions(user.id)))throw new NotFoundException();
    return this.db.aiDigest.deleteMany({where:{ownerId:user.id,kind}});
  }
  @Post('schedule')
  async save(@CurrentUser() user: AuthUser, @Body() dto: Schedule) {
    const { hour, kind, enabled } = dto;
    const ownerId = user.id;
    await this.access.assertPermissions(ownerId, required[kind]);
    const data = {
      hour,
      minute: dto.minute ?? 0,
      threshold: dto.threshold ?? 0,
      enabled,
      weekday: dto.weekday ?? null,
      nextAt: nextDigest(new Date(), hour, dto.weekday, dto.minute ?? 0),
    };
    return this.db.aiDigest.upsert({
      where: { ownerId_kind: { ownerId, kind } },
      create: { ownerId, kind, ...data },
      update: data,
      select: { nextAt: true },
    });
  }
  @Get('report/:kind')
  async report(@CurrentUser() user: AuthUser, @Param('kind') kind: string) {
    if (!permitted(kind, await this.access.assertPermissions(user.id)))
      throw new NotFoundException();
    return this.reports.report(kind, new Date());
  }
}
