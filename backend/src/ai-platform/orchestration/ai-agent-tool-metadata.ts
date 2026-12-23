export const TOOL_DESCRIPTIONS: Record<string, string> = {
  search_products: 'Search catalog or submit up to 20 exact SKUs in one batch. recordStatus defaults to active and also accepts inactive or all. Leave search and inStock null for an unfiltered SKU check. Use cursor to continue through matching results.',
  get_product: 'Read one product by opaque productRef from a search.',
  search_clients: 'Search customers by partial name. recordStatus defaults to active and also accepts inactive or all. Use cursor to continue through matching results.',
  get_client: 'Read one customer using an opaque clientRef from a search.',
  search_orders: 'Search by numeric invoice number or exact order number, by a resolved client, or list orders. For periods omit search and filter createdAt with inclusive dateFrom/dateTo (YYYY-MM-DD or UTC ISO timestamp). Use aggregate=true for server-calculated totals or cursor to continue through rows.',
  get_order: 'Read one order by numeric invoice number, exact order number or an existing opaque orderRef.',
  get_client_orders: 'Read customer orders by opaque clientRef. Set status null for all statuses and completeHistory=true for server-calculated aggregates. Use cursor for the next order page.',
  get_inventory: 'Read live stock by opaque productRef or search terms. For zero-stock catalog products use search_products with inStock=false.',
  prepare_draft_order: 'Save a draft proposal for a business client using backend-issued client and product references. Include any explicit budget and requested internal note. User approval is required to create the order.',
};

export const CRM_REFERENCE_FIELDS: Record<string, 'Product' | 'Client' | 'Order'> = { productId: 'Product', clientId: 'Client', orderId: 'Order' };

export const REFERENCE_INPUTS: Record<string, Record<string, 'Product' | 'Client' | 'Order'>> = {
  get_product: { productRef: 'Product' },
  get_client: { clientRef: 'Client' },
  search_orders: { clientRef: 'Client' },
  get_order: { orderRef: 'Order' },
  append_draft_order_note: { orderRef: 'Order' },
  get_client_orders: { clientRef: 'Client' },
  get_inventory: { productRef: 'Product' },
};
