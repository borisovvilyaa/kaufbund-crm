import { BadRequestException, Injectable } from '@nestjs/common';
import { ClientType, type Product } from '@prisma/client';
import { Decimal, money, toDecimal } from '../common/utils/money.js';

@Injectable()
export class PricingService {
  /**
   * Selects the base unit price strictly from the product and client type.
   * Never falls back silently to the other price tier.
   */
  resolveUnitPrice(
    product: Pick<Product, 'retailPrice' | 'businessPrice'>,
    clientType: ClientType,
  ): Decimal {
    const raw =
      clientType === ClientType.RETAIL
        ? product.retailPrice
        : product.businessPrice;

    if (raw === null || raw === undefined) {
      throw new BadRequestException(
        `Missing ${clientType === ClientType.RETAIL ? 'retail' : 'business'} price for product`,
      );
    }

    const price = money(toDecimal(raw.toString()));
    if (price.isNegative()) {
      throw new BadRequestException('Product price cannot be negative');
    }
    return price;
  }

  contractPrice(base:Decimal,rate:{amount:{toString():string};percent:boolean}){
    const value=toDecimal(rate.amount.toString());
    return rate.percent?money(base.times(new Decimal(100).minus(value)).div(100)):money(value);
  }

  validatePrices(retailPrice: string | number, businessPrice: string | number) {
    const retail = money(toDecimal(retailPrice));
    const business = money(toDecimal(businessPrice));
    if (retail.isNegative() || business.isNegative()) {
      throw new BadRequestException('Prices cannot be negative');
    }
    return { retail, business };
  }
}
