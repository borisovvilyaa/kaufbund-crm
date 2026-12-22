import { Module } from '@nestjs/common';
import { PricingModule } from '../pricing/pricing.module.js';
import { InvoiceService } from './invoice.service.js';
import { OrderCalculationService } from './order-calculation.service.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';

@Module({
  imports: [PricingModule],
  controllers: [OrdersController],
  providers: [OrdersService, OrderCalculationService, InvoiceService],
  exports: [OrdersService, OrderCalculationService, InvoiceService],
})
export class OrdersModule {}
