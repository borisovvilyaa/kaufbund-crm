import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InventoryMovementType, type Prisma } from '@prisma/client';
import { readDatasetPage, type DatasetQuery } from '../common/dto/dataset-page.js';
import { AuditService } from '../audit/audit.service.js';
import {
  buildPaginatedResponse,
  type PaginationQueryDto,
} from '../common/dto/pagination.dto.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AdjustInventoryDto } from './dto/adjust-inventory.dto.js';
import type { InventoryQueryDto } from './dto/inventory-query.dto.js';

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async threshold(){
    const row=await this.prisma.systemSetting.findUnique({where:{key:'low_stock_threshold'},select:{value:true}});
    const value=Number(row?.value??5);
    return Number.isInteger(value)&&value>=0?Math.min(value,2147483647):5;
  }

  private lowWhere(threshold:number):Prisma.InventoryWhereInput {
    return {quantity:{gt:0},OR:[
      {minimum:null,quantity:{lte:threshold}},
      {quantity:{lte:this.prisma.inventory.fields.minimum}}
    ]};
  }

  async summary(){
    const threshold=await this.threshold();
    const [total,lowStock,outOfStock]=await this.prisma.$transaction([
      this.prisma.inventory.count(),
      this.prisma.inventory.count({where:this.lowWhere(threshold)}),
      this.prisma.inventory.count({where:{quantity:{lte:0}}}),
    ]);
    return {threshold,total,lowStock,outOfStock};
  }

  async findAll(query: InventoryQueryDto & { dataset?: DatasetQuery }) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.InventoryWhereInput = {};

    if (query.search) {
      where.product = {
        OR: [
          { name: { contains: query.search, mode: 'insensitive' } },
          { sku: { contains: query.search, mode: 'insensitive' } },
        ],
      };
    }
    if (query.outOfStock) {
      where.quantity = { lte: 0 };
    } else if (query.lowStock) {
      Object.assign(where,this.lowWhere(await this.threshold()));
    }

    const recordQuery = {
      where,
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      include: {
        product: {
          select: {
            id: true,
            name: true,
            sku: true,
            isActive: true,
            unit: true,
          },
        },
      },
    } satisfies Prisma.InventoryFindManyArgs;
    if (query.dataset) {
      const result = await readDatasetPage(
        this.prisma,
        query.dataset,
        ['Inventory', 'Product'],
        (tx) => tx.inventory.count({ where }),
        (tx, pagination) => tx.inventory.findMany({ ...recordQuery, ...pagination }),
      );
      return { ...result, ...buildPaginatedResponse(result.data, result.meta.total, page, query.dataset.limit) };
    }
    const [total, data] = await this.prisma.$transaction([
      this.prisma.inventory.count({ where }),
      this.prisma.inventory.findMany({ ...recordQuery, skip: (page - 1) * limit, take: limit }),
    ]);

    const result=buildPaginatedResponse(data,total,page,limit);
    if(!query.summary) return result;
    const productId={in:data.map(row=>row.productId)};
    const [summary,reserved,sold]=await Promise.all([
      this.summary(),
      this.prisma.orderItem.groupBy({by:['productId'],where:{productId,order:{status:'CONFIRMED',inventoryDeducted:true,inventoryReturned:false}},_sum:{quantity:true}}),
      this.prisma.orderItem.groupBy({by:['productId'],where:{productId,order:{status:'COMPLETED',createdAt:{gte:new Date(Date.now()-30*86400000)}}},_sum:{quantity:true}})
    ]);
    const reservedByProduct = new Map(reserved.map(r => [r.productId, r._sum.quantity]));
    const salesByProduct = new Map(sold.map(r => [r.productId, r._sum.quantity]));
    return {...result,summary,data:data.map(row=>{
      const held=reservedByProduct.get(row.productId)??0;
      const demand=salesByProduct.get(row.productId)??0;
      return {...row,daysLeft:row.quantity <= 0 ? 0 : demand > 0 ? Math.floor(row.quantity * 30 / demand) : null,reserved:held,onHand:row.quantity+held,reorder:Math.max(0,demand+(row.minimum??summary.threshold)-row.quantity)};
    })};

  }

  async findByProductId(productId: string) {
    const inventory = await this.prisma.inventory.findUnique({
      where: { productId },
      include: {
        product: {
          select: { id: true, name: true, sku: true, unit: true },
        },
      },
    });
    if (!inventory) {
      throw new NotFoundException('Inventory record not found for product');
    }
    return inventory;
  }

  async findMovements(productId: string, query: PaginationQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = { productId };

    const [total, movements] = await this.prisma.$transaction([
      this.prisma.inventoryMovement.count({ where }),
      this.prisma.inventoryMovement.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          createdBy: {
            select: { id: true, firstName: true, lastName: true },
          },
        },
      }),
    ]);

    return buildPaginatedResponse(movements, total, page, limit);
  }

  /**
   * Adjusts stock by a signed delta inside a transaction with row lock semantics
   * via conditional update. Clients cannot overwrite absolute quantity directly.
   */
  async adjust(productId: string, dto: AdjustInventoryDto, actorId: string) {
    if (dto.quantityChange === 0) {
      throw new BadRequestException('quantityChange must not be zero');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const inventory = await tx.inventory.findUnique({
        where: { productId },
      });
      if (!inventory) {
        throw new NotFoundException('Inventory record not found for product');
      }

      const quantityBefore = inventory.quantity;
      const quantityAfter = quantityBefore + dto.quantityChange;
      if (quantityAfter < 0) {
        throw new BadRequestException('Insufficient stock for this adjustment');
      }

      const updated = await tx.inventory.updateMany({
        where: { productId, quantity: quantityBefore },
        data: { quantity: quantityAfter },
      });
      if (updated.count !== 1) {
        throw new BadRequestException(
          'Concurrent stock update detected, please retry',
        );
      }

      const movementType =
        dto.quantityChange > 0
          ? InventoryMovementType.INBOUND
          : InventoryMovementType.ADJUSTMENT;

      const movement = await tx.inventoryMovement.create({
        data: {
          productId,
          type: movementType,
          quantityChange: dto.quantityChange,
          quantityBefore,
          quantityAfter,
          reason: dto.reason,
          createdById: actorId,
        },
      });

      return { quantityBefore, quantityAfter, movement };
    });

    await this.audit.log({
      userId: actorId,
      action: 'inventory.adjust',
      entityType: 'Inventory',
      entityId: productId,
      metadata: {
        quantityChange: dto.quantityChange,
        quantityBefore: result.quantityBefore,
        quantityAfter: result.quantityAfter,
        reason: dto.reason,
      },
    });

    return this.findByProductId(productId);
  }
}
