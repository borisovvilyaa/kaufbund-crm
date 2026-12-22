import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DiscountType } from '@prisma/client';
import { Decimal, money, toDecimal } from '../common/utils/money.js';

export interface LineCalcInput {
  quantity: number;
  unitPrice: Decimal;
  discountType?: DiscountType | null;
  discountValue?: string | number | null;
}

export interface LineCalcResult {
  discountAmount: Decimal;
  lineTotal: Decimal;
}

export interface OrderTotals {
  subtotal: Decimal;
  orderDiscountAmount: Decimal;
  totalAmount: Decimal;
}

@Injectable()
export class OrderCalculationService {
  constructor(private readonly config: ConfigService) {}

  calculateLine(input: LineCalcInput): LineCalcResult {
    if (input.quantity < 1) {
      throw new BadRequestException('Quantity must be at least 1');
    }

    const gross = money(input.unitPrice.mul(input.quantity));
    const discountAmount = this.calculateDiscount(
      gross,
      input.discountType,
      input.discountValue,
    );
    const lineTotal = money(gross.minus(discountAmount));
    if (lineTotal.isNegative()) {
      throw new BadRequestException('Line total cannot be negative');
    }
    return { discountAmount, lineTotal };
  }

  calculateOrderTotals(
    lineTotals: Decimal[],
    orderDiscountType?: DiscountType | null,
    orderDiscountValue?: string | number | null,
  ): OrderTotals {
    const subtotal = money(
      lineTotals.reduce((acc, t) => acc.plus(t), new Decimal(0)),
    );
    const orderDiscountAmount = this.calculateDiscount(
      subtotal,
      orderDiscountType,
      orderDiscountValue,
    );
    const totalAmount = money(subtotal.minus(orderDiscountAmount));
    if (totalAmount.isNegative()) {
      throw new BadRequestException('Order total cannot be negative');
    }
    return { subtotal, orderDiscountAmount, totalAmount };
  }

  private calculateDiscount(
    base: Decimal,
    type?: DiscountType | null,
    value?: string | number | null,
  ): Decimal {
    if (!type) {
      return money(0);
    }
    if (value === null || value === undefined || value === '') {
      throw new BadRequestException('discountValue is required when discountType is set');
    }

    const raw = toDecimal(value);
    if (raw.isNegative()) {
      throw new BadRequestException('Discount value cannot be negative');
    }

    const maxPercent = this.config.get<number>('maxPercentDiscount', 100);
    const maxFixed = toDecimal(this.config.get<number>('maxFixedDiscount', 10000));

    if (type === DiscountType.PERCENT) {
      if (raw.greaterThan(maxPercent)) {
        throw new BadRequestException(
          `Percent discount cannot exceed ${maxPercent}%`,
        );
      }
      if (raw.greaterThan(100)) {
        throw new BadRequestException('Percent discount cannot exceed 100%');
      }
      return money(base.mul(raw).div(100));
    }

    // FIXED
    if (raw.greaterThan(maxFixed)) {
      throw new BadRequestException(
        `Fixed discount cannot exceed ${maxFixed.toFixed(2)}`,
      );
    }
    if (raw.greaterThan(base)) {
      throw new BadRequestException(
        'Fixed discount cannot exceed the base amount',
      );
    }
    return money(raw);
  }
}
