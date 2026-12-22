import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../auth/types/auth-user.type.js';
import { PERMISSIONS } from '../common/constants/permissions.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../common/decorators/permissions.decorator.js';
import { PaginationQueryDto } from '../common/dto/pagination.dto.js';
import { AdjustInventoryDto } from './dto/adjust-inventory.dto.js';
import { InventoryQueryDto } from './dto/inventory-query.dto.js';
import { InventoryMovementPageDto, InventoryPageDto, InventoryResponseDto } from './dto/inventory-response.dto.js';
import { InventoryService } from './inventory.service.js';

@ApiTags('inventory')
@ApiBearerAuth()
@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  @ApiOperation({ summary: 'List inventory levels' })
  @ApiOkResponse({ type: InventoryPageDto })
  findAll(@Query() query: InventoryQueryDto) {
    return this.inventoryService.findAll(query);
  }

  @Get(':productId/movements')
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  @ApiOperation({ summary: 'List stock movements for a product' })
  @ApiOkResponse({ type: InventoryMovementPageDto })
  findMovements(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.inventoryService.findMovements(productId, query);
  }

  @Get(':productId')
  @RequirePermissions(PERMISSIONS.INVENTORY_READ)
  @ApiOperation({ summary: 'Get inventory for a product' })
  @ApiOkResponse({ type: InventoryResponseDto })
  findOne(@Param('productId', ParseUUIDPipe) productId: string) {
    return this.inventoryService.findByProductId(productId);
  }

  @Patch(':productId')
  @RequirePermissions(PERMISSIONS.INVENTORY_ADJUST)
  @ApiOperation({
    summary: 'Adjust stock by delta (does not allow absolute overwrite)',
  })
  @ApiOkResponse({ type: InventoryResponseDto })
  adjust(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: AdjustInventoryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.inventoryService.adjust(productId, dto, user.id);
  }
}
