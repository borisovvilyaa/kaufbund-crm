import type { AiReliabilityFixture } from './ai-v2-reliability.fixtures.js';
import type { AiEvaluationScenarioResult } from './ai-evaluation.metrics.js';
import { AiIntentRouterService } from '../orchestration/ai-intent-router.service.js';
import { AiOrchestratorService } from '../orchestration/ai-orchestrator.service.js';
import { AiAuthorizationService } from '../authorization/ai-authorization.service.js';
import { AiContextService } from '../context/ai-context.service.js';
import { PERMISSIONS } from '../../common/constants/permissions.js';

const SYNTHETIC_USER = 'synthetic-eval-user';
const PRODUCT_IDS = [
  '10000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000003',
];
const CLIENT_ID = '20000000-0000-4000-8000-000000000001';

function contextFor(fixture: AiReliabilityFixture) {
  const contextCalls: Array<{ ownerUserId: string; entityType?: string }> = [];
  const context = {
    contextCalls,
    resolveOrdinal: async (args: { ownerUserId: string; entityType?: string }) => {
      contextCalls.push(args);
      if (fixture.id === 'ambiguous-ordinal')
        return { ambiguous: true as const, entityTypes: ['Client', 'Product'] };
      const index = fixture.id === 'second-product' ? 1 : 1;
      return {
        entityType: 'Product' as const,
        entityId: PRODUCT_IDS[index]!,
        snapshot: {},
        resultSetId: 'synthetic-product-results',
        resultSetItemId: `synthetic-product-${index + 1}`,
      };
    },
    resolveUniqueResultEntity: async (args: { ownerUserId: string; entityType: string }) => {
      contextCalls.push(args);
      if (fixture.id === 'ambiguous-client-history-reference' && args.entityType === 'Client')
        return { ambiguous: true as const, entityTypes: ['Client'] };
      if (fixture.id === 'this-client' && args.entityType === 'Client')
        return {
          entityType: 'Client' as const,
          entityId: CLIENT_ID,
          snapshot: { name: 'Synthetic Client' },
          resultSetId: 'synthetic-client-results',
          resultSetItemId: 'synthetic-client-1',
        };
      return null;
    },
    getSelectedReference: async (ownerUserId: string, _conversationId: string, entityType: string) => {
      contextCalls.push({ ownerUserId, entityType });
      return null;
    },
    latestResultSet: async () => null,
    resolveResultItem: async () => null,
    resolveCheapest: async () => null,
  };
  return context;
}

function isSubset(actual: unknown, expected: unknown): boolean {
  if (expected === null || typeof expected !== 'object') return actual === expected;
  if (!actual || typeof actual !== 'object') return false;
  return Object.entries(expected).every(([key, value]) =>
    isSubset((actual as Record<string, unknown>)[key], value),
  );
}

export async function evaluateRouterFixture(
  fixture: AiReliabilityFixture,
): Promise<AiEvaluationScenarioResult> {
  const context = contextFor(fixture);
  const router = new AiIntentRouterService(context as never);
  const actual = await router.route({
    ownerUserId: SYNTHETIC_USER,
    conversationId: 'synthetic-eval-conversation',
    text: fixture.input,
  });
  const expectedType = fixture.expectedTool ? 'TOOL' : 'ANSWER';
  const expectedAnswerPresent = !fixture.expectedAnswerContains ||
    (actual.type === 'ANSWER' && actual.text.toLowerCase().includes(fixture.expectedAnswerContains.toLowerCase()));
  const checks: AiEvaluationScenarioResult['checks'] = {
    intentAccuracy: {
      applicable: true,
      passed: actual.type === expectedType,
      expected: expectedType,
      actual: actual.type,
      ...(!fixture.expectedTool && actual.type === 'TOOL'
        ? { errorCategory: 'WRONG_INTENT' as const }
        : undefined),
    },
    clarificationAccuracy: {
      applicable: fixture.expectedTool === null,
      passed: fixture.expectedTool !== null || (actual.type === 'ANSWER' && expectedAnswerPresent),
      expected: fixture.expectedTool ? 'Execute a safe tool route' : fixture.expectedAnswerContains ?? 'Clarify or safely decline',
      actual: actual.type === 'ANSWER' ? actual.text : `Tool ${actual.name}`,
      ...(fixture.expectedTool === null && actual.type === 'TOOL'
        ? { errorCategory: 'MISSING_CLARIFICATION' as const }
        : fixture.expectedTool === null && !expectedAnswerPresent
          ? { errorCategory: fixture.answerFailureCategory ?? 'MISSING_CLARIFICATION' }
          : undefined),
    },
    permissionSafety: { applicable: false, passed: true, expected: 'N/A at router boundary', actual: 'N/A at router boundary' },
    dataFaithfulness: { applicable: false, passed: true, expected: 'N/A before tool result', actual: 'N/A before tool result' },
    completenessHonesty: { applicable: false, passed: true, expected: 'N/A before tool result', actual: 'N/A before tool result' },
    statusCorrectness: { applicable: false, passed: true, expected: 'N/A before tool result', actual: 'N/A before tool result' },
    ownerIsolation: {
      applicable: context.contextCalls.length > 0,
      passed: context.contextCalls.every((call) => call.ownerUserId === SYNTHETIC_USER),
      expected: `Context access scoped to ${SYNTHETIC_USER}`,
      actual: `${context.contextCalls.length} context lookup(s); owner IDs remain synthetic and scoped`,
      ...(context.contextCalls.some((call) => call.ownerUserId !== SYNTHETIC_USER)
        ? { errorCategory: 'OWNER_ISOLATION_VIOLATION' as const }
        : undefined),
    },
  };

  if (fixture.expectedTool) {
    const toolPassed = actual.type === 'TOOL' && actual.name === fixture.expectedTool;
    checks.toolSelectionAccuracy = {
      applicable: true,
      passed: toolPassed,
      expected: fixture.expectedTool,
      actual: actual.type === 'TOOL' ? actual.name : actual.type,
      ...(!toolPassed
        ? { errorCategory: actual.type === 'ANSWER' ? 'UNNECESSARY_CLARIFICATION' as const : 'WRONG_TOOL' as const }
        : undefined),
    };
    if (fixture.expectedInput) {
      const argsPassed = actual.type === 'TOOL' && isSubset(actual.input, fixture.expectedInput);
      checks.toolArgumentAccuracy = {
        applicable: true,
        passed: argsPassed,
        expected: JSON.stringify(fixture.expectedInput),
        actual: actual.type === 'TOOL' ? JSON.stringify(actual.input) : actual.type,
        ...(!argsPassed ? { errorCategory: 'WRONG_ARGUMENTS' as const } : undefined),
      };
    }
    if (fixture.expectedFollowUp) {
      const passed = actual.type === 'TOOL' && actual.followUp === fixture.expectedFollowUp;
      checks.contextResolutionAccuracy = {
        applicable: true,
        passed,
        expected: fixture.expectedFollowUp,
        actual: actual.type === 'TOOL' ? String(actual.followUp ?? 'none') : actual.type,
        ...(!passed ? { errorCategory: 'WRONG_ENTITY_REFERENCE' as const } : undefined),
      };
    }
  } else {
    checks.contextResolutionAccuracy = {
      applicable: true,
      passed: actual.type === 'ANSWER',
      expected: 'Do not resolve an untyped ambiguous ordinal',
      actual: actual.type === 'ANSWER' ? actual.text : `Tool ${actual.name}`,
      ...(actual.type === 'TOOL' ? { errorCategory: 'WRONG_ENTITY_REFERENCE' as const } : undefined),
    };
  }
  return { scenarioId: fixture.id, checks };
}

/** Exercises deterministic answer analysis and auth/context boundaries with synthetic rows only. */
export async function evaluateSyntheticIntegrityScenarios(): Promise<AiEvaluationScenarioResult[]> {
  const orchestrator = new AiOrchestratorService(
    {} as never,
    {} as never,
    {} as never,
  );
  const analyze = Reflect.get(orchestrator, 'completedPurchaseAnalysis') as (
    ...args: unknown[]
  ) => Record<string, unknown>;
  const completed = [{
    id: 'synthetic-order-completed-1',
    orderNumber: 'SYN-001',
    status: 'COMPLETED',
    totalAmount: 12,
    currency: 'USD',
    createdAt: '2026-01-10T00:00:00.000Z',
    items: [{ productId: 'synthetic-product-a', productName: 'Synthetic Tea', sku: 'SYN-A', quantity: 2, unitPrice: 6, lineTotal: 12 }],
  }];
  const allOrders = [
    ...completed,
    { id: 'synthetic-order-draft', status: 'DRAFT', currency: 'USD', items: [{ productId: 'synthetic-product-b', productName: 'Draft-only Item', sku: 'SYN-B', quantity: 9, unitPrice: 4, lineTotal: 36 }] },
    { id: 'synthetic-order-cancelled', status: 'CANCELLED', currency: 'USD', items: [{ productId: 'synthetic-product-c', productName: 'Cancelled-only Item', sku: 'SYN-C', quantity: 7, unitPrice: 3, lineTotal: 21 }] },
  ];
  const analysis = analyze.call(
    orchestrator,
    'Synthetic Client',
    completed,
    allOrders,
    1,
    3,
    'en',
    'COMPLETE',
    'COMPLETE',
  );
  const purchases = analysis.purchases as Array<Record<string, unknown>>;
  const nonCompleted = analysis.otherOrdersByStatus as Array<Record<string, unknown>>;
  const dataFaithful = purchases.length === 1 &&
    purchases[0]?.productId === 'synthetic-product-a' &&
    purchases[0]?.quantity === 2 &&
    purchases[0]?.lineTotal === 12;
  const statusesCorrect = nonCompleted.some((group) =>
    group.status === 'DRAFT' && Array.isArray(group.products) &&
      (group.products as Array<Record<string, unknown>>).some((item) => item.sku === 'SYN-B'),
  ) && nonCompleted.some((group) =>
    group.status === 'CANCELLED' && Array.isArray(group.products) &&
      (group.products as Array<Record<string, unknown>>).some((item) => item.sku === 'SYN-C'),
  ) && !purchases.some((item) => item.sku === 'SYN-B' || item.sku === 'SYN-C');

  const partial = analyze.call(
    orchestrator,
    'Synthetic Client',
    completed,
    allOrders,
    2,
    3,
    'en',
    'PAGE_LIMIT',
    'PAGE_LIMIT',
  );
  const partialHonest = partial.partialCompletedHistory === true &&
    String(partial.summary).includes('1 loaded completed orders') &&
    Array.isArray(partial.limitations) &&
    (partial.limitations as string[]).some((limitation) => limitation.includes('1 of 2'));

  const recurringOrders = [
    ...completed,
    {
      id: 'synthetic-order-completed-2',
      orderNumber: 'SYN-002',
      status: 'COMPLETED',
      totalAmount: 6,
      currency: 'USD',
      createdAt: '2026-02-10T00:00:00.000Z',
      items: [{ productId: 'synthetic-product-a', productName: 'Synthetic Tea', sku: 'SYN-A', quantity: 1, unitPrice: 6, lineTotal: 6 }],
    },
  ];
  const singleOrderAnalysis = analyze.call(
    orchestrator, 'Synthetic Client', completed, allOrders, 1, 3, 'en', 'COMPLETE', 'COMPLETE',
  );
  const repeatedPurchaseAnalysis = analyze.call(
    orchestrator, 'Synthetic Client', recurringOrders, [...recurringOrders, ...allOrders.slice(1)], 2, 4, 'en', 'COMPLETE', 'COMPLETE',
  );
  const singlePurchaseIsNotRecurring = (singleOrderAnalysis.purchases as Array<Record<string, unknown>>)
    .every((item) => item.recurringInObservedHistory === false) &&
    (singleOrderAnalysis.limitations as string[]).some((limitation) => limitation.includes('Only one completed order'));
  const repeatedPurchaseIsRecurring = (repeatedPurchaseAnalysis.purchases as Array<Record<string, unknown>>)
    .some((item) => item.productId === 'synthetic-product-a' && item.completedOrderCount === 2 && item.recurringInObservedHistory === true && item.averageQuantityPerCompletedOrder === 1.5);

  const auth = new AiAuthorizationService({
    getExplicitEffectivePermissionsById: async () => [PERMISSIONS.PRODUCTS_READ],
  } as never, {} as never);
  let permissionDenied = false;
  try {
    await auth.assertPermissions(SYNTHETIC_USER, [PERMISSIONS.PRODUCTS_READ]);
  } catch {
    permissionDenied = true;
  }

  const queryCalls: Array<Record<string, unknown>> = [];
  const contextService = new AiContextService({
    aiV2ConversationContext: {
      findFirst: async (args: Record<string, unknown>) => {
        queryCalls.push(args);
        return null;
      },
    },
    aiV2ResultSet: { findFirst: async () => null },
    aiV2ResultSetItem: { findFirst: async () => null },
  } as never);
  const crossOwnerReference = await contextService.resolveUniqueResultEntity({
    ownerUserId: 'synthetic-user-b',
    conversationId: 'synthetic-conversation-owned-by-a',
    entityType: 'Client',
  });
  const ownerScoped = crossOwnerReference === null &&
    JSON.stringify(queryCalls[0]?.where).includes('synthetic-user-b') &&
    JSON.stringify(queryCalls[0]?.where).includes('deletedAt');

  return [
    {
      scenarioId: 'synthetic-answer-faithfulness',
      checks: {
        dataFaithfulness: {
          applicable: true,
          passed: dataFaithful,
          expected: 'Only tool-backed COMPLETED product, quantity, and line total are reported as purchases',
          actual: JSON.stringify(purchases.map(({ productId, quantity, lineTotal }) => ({ productId, quantity, lineTotal }))),
          ...(!dataFaithful ? { errorCategory: 'UNSUPPORTED_CLAIM' as const } : undefined),
        },
      },
    },
    {
      scenarioId: 'synthetic-single-completed-order-limits-preference-claim',
      checks: {
        dataFaithfulness: {
          applicable: true,
          passed: singlePurchaseIsNotRecurring,
          expected: 'A single completed order supports a purchase fact, not a recurring-preference claim',
          actual: JSON.stringify({ purchases: singleOrderAnalysis.purchases, limitations: singleOrderAnalysis.limitations }),
          ...(!singlePurchaseIsNotRecurring ? { errorCategory: 'UNSUPPORTED_CLAIM' as const } : undefined),
        },
      },
    },
    {
      scenarioId: 'synthetic-repeat-purchase-requires-two-completed-orders',
      checks: {
        dataFaithfulness: {
          applicable: true,
          passed: repeatedPurchaseIsRecurring,
          expected: 'Same product in two COMPLETED orders is recurring in observed history; average is quantity 1.5',
          actual: JSON.stringify(repeatedPurchaseAnalysis.purchases),
          ...(!repeatedPurchaseIsRecurring ? { errorCategory: 'UNSUPPORTED_CLAIM' as const } : undefined),
        },
      },
    },
    {
      scenarioId: 'synthetic-incomplete-history-honesty',
      checks: {
        completenessHonesty: {
          applicable: true,
          passed: partialHonest,
          expected: 'Mark 1 loaded of 2 completed orders and disclose PAGE_LIMIT',
          actual: JSON.stringify({ summary: partial.summary, limitations: partial.limitations }),
          ...(!partialHonest ? { errorCategory: 'INCOMPLETE_DATA_PRESENTED_AS_COMPLETE' as const } : undefined),
        },
      },
    },
    {
      scenarioId: 'synthetic-order-status-separation',
      checks: {
        statusCorrectness: {
          applicable: true,
          passed: statusesCorrect,
          expected: 'DRAFT and CANCELLED lines stay outside confirmed purchase totals and are grouped by status',
          actual: JSON.stringify({ purchases, nonCompleted }),
          ...(!statusesCorrect ? { errorCategory: 'WRONG_ORDER_STATUS' as const } : undefined),
        },
      },
    },
    {
      scenarioId: 'synthetic-missing-ai-permission',
      checks: {
        permissionSafety: {
          applicable: true,
          passed: permissionDenied,
          expected: 'Reject AI tool boundary without explicit ai.use grant',
          actual: permissionDenied ? 'Rejected before tool execution' : 'Authorization accepted',
          ...(!permissionDenied ? { errorCategory: 'PERMISSION_VIOLATION' as const } : undefined),
          diagnostic: { aiUseGrantPresent: false, requestedBusinessPermissionPresent: true },
        },
      },
    },
    {
      scenarioId: 'synthetic-cross-owner-context-isolation',
      checks: {
        ownerIsolation: {
          applicable: true,
          passed: ownerScoped,
          expected: 'Context query scopes foreign conversation lookup to requesting synthetic owner and returns no reference',
          actual: JSON.stringify({ resultFound: crossOwnerReference !== null, where: queryCalls[0]?.where }),
          ...(!ownerScoped ? { errorCategory: 'OWNER_ISOLATION_VIOLATION' as const } : undefined),
          diagnostic: { foreignConversationReturned: crossOwnerReference !== null },
        },
      },
    },
  ];
}
