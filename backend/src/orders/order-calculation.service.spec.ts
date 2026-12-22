import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DiscountType } from '@prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import { Decimal } from '../common/utils/money.js';
import { OrderCalculationService } from './order-calculation.service.js';

describe('OrderCalculationService', () => {
  let service: OrderCalculationService;

  beforeEach(() => {
    const config = {
      get: (_key: string, def?: number) => def,
    } as unknown as ConfigService;
    service = new OrderCalculationService(config);
  });

  it('applies percent discount on a line', () => {
    const result = service.calculateLine({
      quantity: 2,
      unitPrice: new Decimal('100.00'),
      discountType: DiscountType.PERCENT,
      discountValue: '10',
    });
    expect(result.discountAmount.toFixed(2)).toBe('20.00');
    expect(result.lineTotal.toFixed(2)).toBe('180.00');
  });

  it('applies fixed discount on a line', () => {
    const result = service.calculateLine({
      quantity: 1,
      unitPrice: new Decimal('50.00'),
      discountType: DiscountType.FIXED,
      discountValue: '5.00',
    });
    expect(result.discountAmount.toFixed(2)).toBe('5.00');
    expect(result.lineTotal.toFixed(2)).toBe('45.00');
  });

  it('rejects percent discount over 100%', () => {
    expect(() =>
      service.calculateLine({
        quantity: 1,
        unitPrice: new Decimal('10'),
        discountType: DiscountType.PERCENT,
        discountValue: '101',
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects fixed discount exceeding base', () => {
    expect(() =>
      service.calculateLine({
        quantity: 1,
        unitPrice: new Decimal('10'),
        discountType: DiscountType.FIXED,
        discountValue: '11',
      }),
    ).toThrow(BadRequestException);
  });

  it('calculates order totals with order-level discount', () => {
    const totals = service.calculateOrderTotals(
      [new Decimal('100.00'), new Decimal('50.00')],
      DiscountType.PERCENT,
      '10',
    );
    expect(totals.subtotal.toFixed(2)).toBe('150.00');
    expect(totals.orderDiscountAmount.toFixed(2)).toBe('15.00');
    expect(totals.totalAmount.toFixed(2)).toBe('135.00');
  });
});
