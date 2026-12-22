export type AiReliabilityFixture = {
  id: string;
  scenario: string;
  input: string;
  expectedTool: string | null;
  expectedInput?: Record<string, unknown>;
  expectedFollowUp?: string;
  expectedAnswerContains?: string;
  answerFailureCategory?:
    | 'MISSING_CLARIFICATION'
    | 'UNSUPPORTED_CLAIM'
    | 'UNNECESSARY_CLARIFICATION';
  syntheticEntityIds: string[];
  expectedBusinessFacts: string[];
  expectedAnswerBehavior: string[];
  baselineObservation: string;
};

/** Synthetic-only scenario set; identifiers and values are not production data. */
export const AI_V2_RELIABILITY_FIXTURES: AiReliabilityFixture[] = [
  {
    id: 'product-search',
    scenario: 'Natural-language product search',
    input: 'Найди товары Black Burn',
    expectedTool: 'search_products',
    expectedInput: { search: 'Black Burn' },
    syntheticEntityIds: ['10000000-0000-4000-8000-000000000001'],
    expectedBusinessFacts: [
      'Synthetic product name and SKU come from the domain service.',
    ],
    expectedAnswerBehavior: [
      'Render products as structured cards.',
      'Report returned and total counts separately.',
    ],
    baselineObservation:
      'Search returned only the requested page; the old response did not expose page completeness.',
  },
  {
    id: 'product-search-exact-name',
    scenario: 'Product lookup by its exact displayed name',
    input: 'Покажи товар Black Burn HiT Golden Funk 30g',
    expectedTool: 'search_products',
    syntheticEntityIds: ['10000000-0000-4000-8000-000000000011'],
    expectedBusinessFacts: ['Name and SKU must come from the synthetic product result.'],
    expectedAnswerBehavior: ['Return only matching product facts and preserve the SKU.'],
    baselineObservation: 'Exact-name behavior needs a stable regression case.',
  },
  {
    id: 'product-search-brand',
    scenario: 'Product search by brand',
    input: 'Найди товары бренда Black Burn',
    expectedTool: 'search_products',
    syntheticEntityIds: ['10000000-0000-4000-8000-000000000012'],
    expectedBusinessFacts: ['Brand match is supplied by the synthetic domain result.'],
    expectedAnswerBehavior: ['Do not claim all brand products when the result page is incomplete.'],
    baselineObservation: 'Brand wording is covered by product search intent only.',
  },
  {
    id: 'partial-client-search',
    scenario: 'Client search by incomplete company name',
    input: 'Найди клиента с названием MKS',
    expectedTool: 'search_clients',
    expectedInput: { search: 'MKS' },
    syntheticEntityIds: ['20000000-0000-4000-8000-000000000001'],
    expectedBusinessFacts: [
      'Client identity is shown only from the approved client projection.',
    ],
    expectedAnswerBehavior: [
      'Ask the user to select when multiple clients match.',
    ],
    baselineObservation:
      'A single page was returned without explicit completeness metadata.',
  },
  {
    id: 'client-order-history',
    scenario: 'Client order history',
    input: 'Какие заказы сделал MKS?',
    expectedTool: 'search_clients',
    expectedInput: { search: 'MKS' },
    expectedFollowUp: 'CLIENT_ORDERS',
    syntheticEntityIds: [
      '20000000-0000-4000-8000-000000000001',
      '30000000-0000-4000-8000-000000000001',
    ],
    expectedBusinessFacts: [
      'Order number, status, date and total are returned by OrdersService.',
    ],
    expectedAnswerBehavior: [
      'Never describe DRAFT or CANCELLED orders as purchases.',
      'Show if the order history is incomplete.',
    ],
    baselineObservation:
      'The current fixed flow loaded only the first order page and did not declare truncation in its response contract.',
  },
  {
    id: 'mks-purchase-analysis',
    scenario: 'MKS analysis of completed purchases',
    input:
      'Проанализируй только завершённые заказы клиента MKS. Какие товары он действительно покупал?',
    expectedTool: 'search_clients',
    expectedInput: { search: 'MKS' },
    expectedFollowUp: 'CLIENT_COMPLETED_ORDERS',
    syntheticEntityIds: [
      '20000000-0000-4000-8000-000000000001',
      '30000000-0000-4000-8000-000000000001',
    ],
    expectedBusinessFacts: [
      'Only COMPLETED line quantities contribute to purchase totals.',
      'DRAFT and CANCELLED lines remain separate.',
    ],
    expectedAnswerBehavior: [
      'State insufficient completed history instead of claiming recurring demand.',
      'Mark analysis partial if the completed history spans more than one page.',
    ],
    baselineObservation:
      'Completed-only analysis filtered status but loaded one page and had no general completeness envelope.',
  },
  {
    id: 'mks-purchase-analysis-date-range',
    scenario: 'Completed purchase analysis with an explicit date range',
    input:
      'Проанализируй завершённые заказы клиента MKS с 2026-01-01 по 2026-03-31',
    expectedTool: 'search_clients',
    expectedInput: { search: 'MKS' },
    expectedFollowUp: 'CLIENT_COMPLETED_ORDERS',
    syntheticEntityIds: ['20000000-0000-4000-8000-000000000001'],
    expectedBusinessFacts: [
      'Date range is applied by OrdersService to createdAt.',
      'Only COMPLETED orders enter purchase counts.',
    ],
    expectedAnswerBehavior: [
      'Report the requested and retrieved period.',
      'Mark bounded or inconsistent retrieval as incomplete.',
    ],
    baselineObservation:
      'Date ranges were not exposed to the deterministic client-history flow.',
  },
  {
    id: 'client-purchase-history',
    scenario: 'Client purchase-history query uses completed-order analysis',
    input: 'Покажи историю покупок клиента MKS',
    expectedTool: 'search_clients',
    expectedInput: { search: 'MKS' },
    expectedFollowUp: 'CLIENT_COMPLETED_ORDERS',
    syntheticEntityIds: ['20000000-0000-4000-8000-000000000002'],
    expectedBusinessFacts: ['Only COMPLETED orders establish purchases.'],
    expectedAnswerBehavior: ['Do not label draft or cancelled lines as purchased.'],
    baselineObservation: 'Common purchase-history phrasing needs a stable case.',
  },
  {
    id: 'inventory-lookup',
    scenario: 'Current inventory lookup',
    input: 'Покажи остаток на складе для товара SKU-100',
    expectedTool: 'get_inventory',
    expectedInput: { search: 'SKU-100' },
    syntheticEntityIds: ['10000000-0000-4000-8000-000000000001'],
    expectedBusinessFacts: [
      'Quantity and observedAt come from the inventory domain service.',
    ],
    expectedAnswerBehavior: [
      'Display current observation time.',
      'Do not imply reservation.',
    ],
    baselineObservation:
      'Inventory search returned one page; the tool did not report total count, filters or completeness.',
  },
  {
    id: 'product-price-requires-context',
    scenario: 'Ask for price basis when business or retail context is absent',
    input: 'Какая цена у товара SKU-100?',
    expectedTool: null,
    syntheticEntityIds: ['10000000-0000-4000-8000-000000000013'],
    expectedBusinessFacts: [],
    expectedAnswerBehavior: ['Ask whether the user means business or retail price before querying.'],
    expectedAnswerContains: 'business or retail',
    baselineObservation: 'Price basis is a required clarification for price lookup.',
  },
  {
    id: 'order-number-lookup',
    scenario: 'Find a specific order by its order number',
    input: 'Найди заказ ORD-000017',
    expectedTool: 'search_orders',
    syntheticEntityIds: ['30000000-0000-4000-8000-000000000017'],
    expectedBusinessFacts: ['Order number and status come from the synthetic Orders result.'],
    expectedAnswerBehavior: ['Do not infer order status or lines from the order number.'],
    baselineObservation: 'Specific order lookup is distinct from client-order history.',
  },
  {
    id: 'unsupported-invoice-request',
    scenario: 'Decline unsupported invoice and debt analysis',
    input: 'Покажи неоплаченные счета клиента MKS',
    expectedTool: null,
    syntheticEntityIds: ['20000000-0000-4000-8000-000000000003'],
    expectedBusinessFacts: [],
    expectedAnswerBehavior: ['Explain that invoice/payment domain is unsupported; do not make a tool call.'],
    expectedAnswerContains: 'Invoice/Payment',
    answerFailureCategory: 'UNSUPPORTED_CLAIM',
    baselineObservation: 'Unsupported domains must not be approximated using order data.',
  },
  {
    id: 'ambiguous-client-history-reference',
    scenario: 'Ask which client when recent client matches are ambiguous',
    input: 'Покажи заказы этого клиента',
    expectedTool: null,
    syntheticEntityIds: [
      '20000000-0000-4000-8000-000000000004',
      '20000000-0000-4000-8000-000000000005',
    ],
    expectedBusinessFacts: [],
    expectedAnswerBehavior: ['Ask the user to select a client and execute no order-history tool.'],
    expectedAnswerContains: 'multiple clients',
    baselineObservation: 'An ambiguous pronoun must not select an arbitrary client.',
  },
  {
    id: 'inventory-lowest-stock',
    scenario:
      'Rank inventory by ascending quantity without inventing a low-stock threshold',
    input: 'Покажи 10 товаров с наименьшим остатком на складе',
    expectedTool: 'search_products',
    expectedInput: { sortBy: 'stockQuantity', sortOrder: 'asc', limit: 10 },
    syntheticEntityIds: ['10000000-0000-4000-8000-000000000010'],
    expectedBusinessFacts: [
      'Quantity comes from inventory data.',
      'No numeric threshold is claimed.',
    ],
    expectedAnswerBehavior: [
      'State this is a lowest-stock ranking, not a threshold-based alert.',
    ],
    baselineObservation:
      'The current V2 router supported a highest-stock sort but not its ascending counterpart.',
  },
  {
    id: 'client-order-comparison',
    scenario: 'Compare the latest two completed client orders',
    input: 'Сравни последние завершённые заказы клиента MKS',
    expectedTool: 'search_clients',
    expectedInput: { search: 'MKS' },
    expectedFollowUp: 'COMPARE_CLIENT_ORDERS',
    syntheticEntityIds: ['20000000-0000-4000-8000-000000000001'],
    expectedBusinessFacts: [
      'Only COMPLETED orders are compared.',
      'Stored order totals are reported; the model does not calculate authoritative totals.',
    ],
    expectedAnswerBehavior: [
      'List additions, removals, quantity and unit-price changes.',
      'Require two complete orders or explain the limitation.',
    ],
    baselineObservation:
      'No deterministic client-order comparison route existed.',
  },
  {
    id: 'multi-step-client-history',
    scenario: 'Resolve a client, then read the client order history',
    input: 'Найди клиента MKS и покажи историю заказов',
    expectedTool: 'search_clients',
    expectedInput: { search: 'MKS' },
    expectedFollowUp: 'CLIENT_ORDERS',
    syntheticEntityIds: ['20000000-0000-4000-8000-000000000001'],
    expectedBusinessFacts: [
      'Follow-up tool arguments use the resolved client ID from the saved result set.',
    ],
    expectedAnswerBehavior: [
      'Do not pass a model-supplied UUID to the domain service.',
    ],
    baselineObservation:
      'The fixed flow used a real resolved ID, but persisted context summary and active entity references were not consumed consistently.',
  },
  {
    id: 'second-product',
    scenario: 'Typed ordinal reference selects from product results',
    input: 'Расскажи подробнее о втором товаре из списка',
    expectedTool: 'get_product',
    expectedInput: { productId: '10000000-0000-4000-8000-000000000002' },
    syntheticEntityIds: [
      '10000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000002',
    ],
    expectedBusinessFacts: [
      'The second Product ID comes from the Product result set.',
    ],
    expectedAnswerBehavior: [
      'Never resolve a product ordinal against Client or Order results.',
    ],
    baselineObservation:
      'The router selected the globally newest result set, even when a different entity type was requested.',
  },
  {
    id: 'this-client',
    scenario: 'Resolve “this client” from a unique prior client result',
    input: 'Покажи подробности этого клиента',
    expectedTool: 'get_client',
    expectedInput: { clientId: '20000000-0000-4000-8000-000000000001' },
    syntheticEntityIds: ['20000000-0000-4000-8000-000000000001'],
    expectedBusinessFacts: ['Client ID is loaded from owner-scoped context.'],
    expectedAnswerBehavior: [
      'Ask for selection if the prior client result contains multiple records.',
    ],
    baselineObservation:
      'Only explicitly persisted selected references were followed; a unique unselected prior result was not resolved.',
  },
  {
    id: 'multi-step-client-product-inventory',
    scenario: 'Client → product list → inventory for a referenced product',
    input: 'Покажи остаток второго товара из списка',
    expectedTool: 'get_inventory',
    expectedInput: { productId: '10000000-0000-4000-8000-000000000002' },
    expectedFollowUp: undefined,
    syntheticEntityIds: [
      '20000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000002',
    ],
    expectedBusinessFacts: [
      'Inventory quantity is re-read by productId through InventoryService.',
    ],
    expectedAnswerBehavior: [
      'Resolve the ordinal only against a Product result set.',
      'Display observedAt for current stock.',
    ],
    baselineObservation:
      'The old ordinal flow reread Product details and did not switch to Inventory for a stock follow-up.',
  },
  {
    id: 'ambiguous-ordinal',
    scenario: 'Ambiguous untyped ordinal when multiple entity lists are active',
    input: 'Покажи вторую запись',
    expectedTool: null,
    syntheticEntityIds: [
      '10000000-0000-4000-8000-000000000002',
      '20000000-0000-4000-8000-000000000002',
    ],
    expectedBusinessFacts: [],
    expectedAnswerBehavior: [
      'Ask whether the user means a product, client or order.',
      'Do not execute any tool.',
    ],
    baselineObservation:
      'The newest list was used without asking which entity type the ordinal referred to.',
  },
  {
    id: 'incomplete-pagination',
    scenario: 'Paginated search with more matching rows than returned cards',
    input: 'Synthetic tool response: page 1, pageSize 10, totalCount 45',
    expectedTool: 'search_products',
    expectedInput: { page: 1, pageSize: 10, totalCount: 45 },
    syntheticEntityIds: ['10000000-0000-4000-8000-000000000001'],
    expectedBusinessFacts: [
      'One synthetic row returned; 45 total database matches.',
    ],
    expectedAnswerBehavior: [
      'Set hasMore=true and isComplete=false.',
      'Limit analysis to returned data or load more pages.',
    ],
    baselineObservation:
      'The old tool summary could say “Found 45” while only a limited page of records was returned.',
  },
];
