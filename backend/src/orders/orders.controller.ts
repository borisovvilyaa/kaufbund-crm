import type { Request } from 'express';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Req,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  StreamableFile,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../auth/types/auth-user.type.js';
import { PERMISSIONS } from '../common/constants/permissions.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../common/decorators/permissions.decorator.js';
import { CreateOrderDto } from './dto/create-order.dto.js';
import { BusinessCheckoutDto } from './dto/business-checkout.dto.js';
import { InvoiceService } from './invoice.service.js';
import { OrderQueryDto } from './dto/order-query.dto.js';
import { UpdateOrderDto } from './dto/update-order.dto.js';
import { UpdateOrderOperationsDto } from './dto/update-order-operations.dto.js';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto.js';
import { OrderPageDto, OrderResponseDto } from './dto/order-response.dto.js';
import { OrdersService } from './orders.service.js';

@ApiTags('orders')
@ApiBearerAuth()
@Controller('orders')
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly invoiceService: InvoiceService,
  ) {}

  @Post()
  @RequirePermissions(PERMISSIONS.ORDERS_CREATE)
  @ApiOperation({ summary: 'Create draft order (prices calculated server-side)' })
  @ApiHeader({ name: 'Idempotency-Key', required: false, description: 'UUID v4. Retry an unchanged request with the same key. A different payload may return 409.' })
  @ApiCreatedResponse({ type: OrderResponseDto })
  create(
    @Body() dto: CreateOrderDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ) {
    const key = request.get('Idempotency-Key');
    if (key !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)) {
      throw new BadRequestException('Idempotency-Key must be a UUID v4');
    }
    return this.ordersService.create(dto, user, key?.toLowerCase());
  }

  @Post('business-checkout')
  @ApiOperation({ summary: 'Place a storefront order for the authenticated business account' })
  @ApiCreatedResponse({ type: OrderResponseDto })
  businessCheckout(@Body() dto: BusinessCheckoutDto, @CurrentUser() user: AuthUser) {
    if (user.accountType !== 'BUSINESS') throw new UnauthorizedException('Business account required');
    return this.ordersService.createBusinessCheckout(user.id, dto);
  }

  @Get()
  @RequirePermissions(PERMISSIONS.ORDERS_READ)
  @ApiOperation({ summary: 'List orders' })
  @ApiOkResponse({ type: OrderPageDto })
  findAll(@Query() query: OrderQueryDto) {
    return this.ordersService.findAll(query);
  }

  @Get(':id/invoice')
  @RequirePermissions(PERMISSIONS.ORDERS_READ)
  @ApiOperation({ summary: 'Download wholesale-style invoice PDF for an order' })
  @ApiProduces('application/pdf')
  @Header('Content-Type', 'application/pdf')
  async invoice(@Param('id', ParseUUIDPipe) id: string): Promise<StreamableFile> {
    const { buffer, filename } = await this.invoiceService.buildPdf(id);
    return new StreamableFile(buffer, {
      type: 'application/pdf',
      disposition: `attachment; filename="${filename}"`,
    });
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.ORDERS_READ)
  @ApiOperation({ summary: 'Get order by id' })
  @ApiOkResponse({ type: OrderResponseDto })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.ordersService.findOne(id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.ORDERS_UPDATE)
  @ApiOperation({ summary: 'Update a draft or confirmed order (locked after completed)' })
  @ApiOkResponse({ type: OrderResponseDto })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ordersService.update(id, dto, user);
  }

  @Patch(':id/operations')
  @RequirePermissions(PERMISSIONS.ORDERS_UPDATE)
  @ApiOperation({ summary: 'Update internal B2B order details' })
  @ApiOkResponse({ type: OrderResponseDto })
  updateOperations(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderOperationsDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ordersService.updateOperations(id, dto, user);
  }

  @Post(':id/complete')
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.ORDERS_UPDATE)
  @ApiOperation({ summary: 'Complete an order, including atomic confirmation of drafts' })
  @ApiOkResponse({ type: OrderResponseDto })
  complete(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.ordersService.completeOrder(id, user);
  }

  @Patch(':id/status')
  @RequirePermissions(PERMISSIONS.ORDERS_UPDATE)
  @ApiOperation({ summary: 'Change order status (confirm / cancel / complete)' })
  @ApiOkResponse({ type: OrderResponseDto })
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderStatusDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ordersService.updateStatus(id, dto.status, user);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions(PERMISSIONS.ORDERS_DELETE)
  @ApiOperation({ summary: 'Delete a draft, confirmed, or cancelled order' })
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    await this.ordersService.remove(id, user.id);
  }
}
