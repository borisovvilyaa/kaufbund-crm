export const PRODUCT_SKU_PROVIDER = Symbol('PRODUCT_SKU_PROVIDER');

export interface ProductSkuProvider {
  getSkuByProductId(productId: string): Promise<string | null>;
}
