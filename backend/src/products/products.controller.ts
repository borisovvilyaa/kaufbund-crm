import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsUUID } from 'class-validator';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../auth/types/auth-user.type.js';
import { UpdateStatusDto } from '../clients/dto/update-status.dto.js';
import { hasFullAdminAccess, PERMISSIONS } from '../common/constants/permissions.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../common/decorators/permissions.decorator.js';
import { CreateProductDto } from './dto/create-product.dto.js';
import { ProductQueryDto } from './dto/product-query.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';
import { ProductsService } from './products.service.js';

class ProductLookup {
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  ids!: string[];
}

function canReadCost(user: AuthUser) {
  return hasFullAdminAccess(user.role) || user.permissions.includes(PERMISSIONS.PRICING_READ);
}

@ApiTags('products')
@ApiBearerAuth()
@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Post()
  @RequirePermissions(PERMISSIONS.PRODUCTS_CREATE)
  @ApiOperation({ summary: 'Create product with retail and business prices' })
  create(@Body() dto: CreateProductDto, @CurrentUser() user: AuthUser) {
    if (dto.purchasePrice != null && !hasFullAdminAccess(user.role) && !user.permissions.includes(PERMISSIONS.PRICING_UPDATE)) {
      throw new ForbiddenException('Insufficient permissions to set purchase price');
    }
    return this.productsService.create(dto, user.id, canReadCost(user));
  }

  @Get()
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: 'List products' })
  findAll(@Query() query: ProductQueryDto, @CurrentUser() user: AuthUser) {
    return this.productsService.findAll(query, canReadCost(user));
  }

  @Post('lookup')
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  lookup(@Body() body: ProductLookup) {
    return this.productsService.lookup(body.ids);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: 'Get product by id' })
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.productsService.findOne(id, canReadCost(user));
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.PRODUCTS_UPDATE)
  @ApiOperation({ summary: 'Update product (pricing requires pricing.update)' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
    @CurrentUser() user: AuthUser,
  ) {
    if (dto.retailPrice !== undefined || dto.businessPrice !== undefined || dto.purchasePrice !== undefined) {
      const canPrice =
        hasFullAdminAccess(user.role) ||
        user.permissions.includes(PERMISSIONS.PRICING_UPDATE);
      if (!canPrice) {
        throw new ForbiddenException('Insufficient permissions to update prices');
      }
    }
    return this.productsService.update(id, dto, user.id, canReadCost(user));
  }

  @Patch(':id/status')
  @RequirePermissions(PERMISSIONS.PRODUCTS_DEACTIVATE)
  @ApiOperation({ summary: 'Activate or deactivate product' })
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStatusDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.productsService.updateStatus(id, dto.isActive, user.id);
  }

  @Delete(':id')
  @RequirePermissions(PERMISSIONS.PRODUCTS_DEACTIVATE)
  @ApiOperation({
    summary: 'Permanently delete product while preserving historical order items',
  })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.productsService.remove(id, user.id);
  }
}
