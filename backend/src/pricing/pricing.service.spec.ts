import { BadRequestException } from '@nestjs/common';
import { ClientType } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { PricingService } from './pricing.service.js';

describe('PricingService', () => {
  const service = new PricingService();

  const product = {
    retailPrice: { toString: () => '100.00' } as unknown as import('@prisma/client').Prisma.Decimal,
    businessPrice: { toString: () => '75.00' } as unknown as import('@prisma/client').Prisma.Decimal,
  };

  it('selects retail price for RETAIL client', () => {
    const price = service.resolveUnitPrice(product, ClientType.RETAIL);
    expect(price.toFixed(2)).toBe('100.00');
  });

  it('selects business price for BUSINESS client', () => {
    const price = service.resolveUnitPrice(product, ClientType.BUSINESS);
    expect(price.toFixed(2)).toBe('75.00');
  });

  it('rejects negative prices', () => {
    expect(() => service.validatePrices('-1', '10')).toThrow(BadRequestException);
  });
});

describe('Customer prices',()=>{
  const service=new PricingService();
  it('uses the product currency precision and rounds half up',()=>{
    const price=service.resolveUnitPrice({retailPrice:null,businessPrice:'10.01'} as unknown as Pick<import('@prisma/client').Product,'retailPrice'|'businessPrice'>, ClientType.BUSINESS);
    expect(service.contractPrice(price,{amount:'50',percent:true}).toFixed(2)).toBe('5.01');
    expect(service.contractPrice(price,{amount:'7.25',percent:false}).toFixed(2)).toBe('7.25');
  });
});
