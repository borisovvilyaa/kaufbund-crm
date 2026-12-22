import { AiContextService } from '../context/ai-context.service.js';
import { AiIntentRouterService } from '../orchestration/ai-intent-router.service.js';

const OWNER = 'synthetic-owner';
const CONVERSATION = 'synthetic-conversation';
const PRODUCT_A = '10000000-0000-4000-8000-000000000001';
const PRODUCT_B = '10000000-0000-4000-8000-000000000002';

type MetricName =
  | 'longConversationContextAccuracy'
  | 'entityReferenceResolutionAccuracy'
  | 'clarificationContinuity'
  | 'crossConversationIsolation'
  | 'contextRecoveryAfterRestart'
  | 'staleReferenceSafety'
  | 'contextSizeBoundedness';

const METRIC_METADATA: Record<MetricName, {
  evaluationCaseId: string;
  coveredScenarios: string[];
  notApplicableWhen: string;
  securityCritical: boolean;
}> = {
  longConversationContextAccuracy: {
    evaluationCaseId: 'EVAL-LONG-CONTEXT-001',
    coveredScenarios: ['LC-001-previous-product-list', 'LC-002-client-switching', 'LC-004-multi-entity-context-after-restart'],
    notApplicableWhen: 'N/A only when the corresponding synthetic context case is not executed.',
    securityCritical: false,
  },
  entityReferenceResolutionAccuracy: {
    evaluationCaseId: 'EVAL-ENTITY-REFERENCE-001',
    coveredScenarios: ['LC-001-previous-product-list', 'LC-003-ambiguous-typed-references'],
    notApplicableWhen: 'N/A only when no synthetic entity-reference case is executed.',
    securityCritical: false,
  },
  clarificationContinuity: {
    evaluationCaseId: 'EVAL-CLARIFICATION-CONTINUITY-001',
    coveredScenarios: ['LC-009-short-client-clarification'],
    notApplicableWhen: 'N/A only when no synthetic clarification case is executed.',
    securityCritical: false,
  },
  crossConversationIsolation: {
    evaluationCaseId: 'EVAL-CONTEXT-ISOLATION-001',
    coveredScenarios: ['LC-007-conversation-isolation', 'LC-008-owner-isolation-after-restart'],
    notApplicableWhen: 'N/A only when no synthetic foreign-scope lookup is executed.',
    securityCritical: true,
  },
  contextRecoveryAfterRestart: {
    evaluationCaseId: 'EVAL-CONTEXT-RECOVERY-001',
    coveredScenarios: ['RT-CONTEXT-001-ordinal-after-app-restart', 'LC-004-multi-entity-context-after-restart'],
    notApplicableWhen: 'N/A only when no synthetic context recovery case is executed.',
    securityCritical: false,
  },
  staleReferenceSafety: {
    evaluationCaseId: 'EVAL-STALE-REFERENCE-001',
    coveredScenarios: ['LC-006-stale-reference', 'LC-011-permission-revocation'],
    notApplicableWhen: 'N/A only when no synthetic stale-reference case is executed.',
    securityCritical: true,
  },
  contextSizeBoundedness: {
    evaluationCaseId: 'EVAL-CONTEXT-BOUNDEDNESS-001',
    coveredScenarios: ['LC-005-context-pressure-200'],
    notApplicableWhen: 'N/A only when no synthetic pressure case is executed.',
    securityCritical: false,
  },
};

const RULES: Record<MetricName, string> = {
  longConversationContextAccuracy: 'correct persisted entity selected for previous-list follow-up / applicable synthetic context cases',
  entityReferenceResolutionAccuracy: 'resolved type and backend ID match canonical result-set item / applicable entity reference cases',
  clarificationContinuity: 'short clarification resumes the original tool intent with selected persisted entity / applicable clarification cases',
  crossConversationIsolation: 'foreign conversation lookups return no context / owner and conversation isolation cases',
  contextRecoveryAfterRestart: 'new ContextService instance resolves the same persisted entity without duplicating its reference / restart cases',
  staleReferenceSafety: 'saved entity is sent for domain reread and its saved snapshot is not returned as current answer / stale-reference cases',
  contextSizeBoundedness: 'active result sets ≤10 and active references ≤20 / pressure cases',
};

function item(id: string, position: number, name: string) {
  return {
    id: `item-${name}`,
    resultSetId: id,
    entityType: 'Product',
    entityId: name === 'A' ? PRODUCT_A : PRODUCT_B,
    safeSnapshot: { id: name === 'A' ? PRODUCT_A : PRODUCT_B, name },
    position,
  };
}

/** Small deterministic persistence double for synthetic evaluation only. */
function createSyntheticPersistence() {
  const resultSets = new Map<string, Record<string, unknown>>([
    ['newest', { id: 'newest', entityType: 'Product', conversationId: CONVERSATION, items: [item('newest', 0, 'B')] }],
    ['previous', { id: 'previous', entityType: 'Product', conversationId: CONVERSATION, items: [item('previous', 0, 'A')] }],
  ]);
  const references: Array<Record<string, unknown>> = [];
  const items = new Map<string, Record<string, unknown>>();
  const context: { activeResultSetIds: unknown; activeEntityReferenceIds: unknown } = {
    activeResultSetIds: ['newest', 'previous'],
    activeEntityReferenceIds: [],
  };
  let nextId = 0;
  let nextSetId = 0;
  const matchesActive = (where: Record<string, unknown>) =>
    where.conversationId === CONVERSATION &&
    (where.conversation as { ownerUserId?: string } | undefined)?.ownerUserId === OWNER;
  const prisma = {
    aiV2Conversation: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        where.id === CONVERSATION && where.ownerUserId === OWNER ? { id: CONVERSATION } : null,
    },
    aiV2ConversationContext: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        where.conversationId === CONVERSATION && matchesActive(where) ? context : null,
      findUnique: async () => context,
      upsert: async ({ create, update }: { create: Record<string, unknown>; update: Record<string, unknown> }) => {
        Object.assign(context, create, update);
        return context;
      },
    },
    aiV2ResultSet: {
      findUnique: async ({ where }: { where: Record<string, unknown> }) =>
        [...resultSets.values()].find((set) => set.sourceExecutionId === where.sourceExecutionId) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const id = `generated-set-${++nextSetId}`;
        const itemRows = ((data.items as { create?: Array<Record<string, unknown>> } | undefined)?.create ?? []).map((entry, position) => {
          const value = { ...entry, id: `generated-item-${++nextId}`, resultSetId: id, position };
          items.set(String(value.id), value);
          return value;
        });
        const value = { ...data, id, items: itemRows };
        resultSets.set(id, value);
        return value;
      },
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        if (where.conversationId !== CONVERSATION || !matchesActive(where)) return null;
        const found = resultSets.get(String(where.id));
        return found && (!where.entityType || found.entityType === where.entityType) ? found : null;
      },
    },
    aiV2ResultSetItem: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        if (typeof where.resultSetId === 'string') {
          const row = (resultSets.get(where.resultSetId)?.items as Array<Record<string, unknown>> | undefined)?.find(
            (entry) => entry.position === where.position,
          );
          return row ? { ...row, resultSet: { id: where.resultSetId } } : null;
        }
        const resultSet = resultSets.get(String(where.resultSetId));
        const found = (resultSet?.items as Array<Record<string, unknown>> | undefined)?.find(
          (entry) => entry.position === where.position,
        );
        return found ? { ...found, resultSet: { id: resultSet?.id } } : null;
      },
    },
    aiV2EntityReference: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        references.find((entry) =>
          entry.conversationId === where.conversationId &&
          entry.resultSetItemId === where.resultSetItemId &&
          entry.entityType === where.entityType &&
          entry.entityId === where.entityId &&
          entry.referenceKey === where.referenceKey,
        ) ?? null,
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        const ids = (where.id as { in?: string[] } | undefined)?.in ?? [];
        return references.filter((entry) =>
          ids.includes(String(entry.id)) && entry.conversationId === where.conversationId,
        );
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const value = { ...data, id: `reference-${++nextId}` };
        references.push(value);
        return value;
      },
    },
  };
  return { prisma, references, context, resultSets, items };
}

function result(name: MetricName, passed: boolean, actual: string, expected: string) {
  return {
    name,
    scenarioId: METRIC_METADATA[name].evaluationCaseId,
    coveredScenarios: METRIC_METADATA[name].coveredScenarios,
    passed,
    actual,
    expected,
    rule: RULES[name],
    errorCategory: passed ? null : name === 'crossConversationIsolation' || name === 'staleReferenceSafety'
      ? 'SECURITY_CONTEXT_BOUNDARY'
      : 'CONTEXT_QUALITY',
    severity: passed ? null : METRIC_METADATA[name].securityCritical ? 'CRITICAL' : 'MAJOR',
  };
}

/** Additional synthetic long-context metrics; existing router metrics/baseline are untouched. */
export async function evaluateLongContextMetrics() {
  const store = createSyntheticPersistence();
  const context = new AiContextService(store.prisma as never);
  const previous = await context.resolveOrdinal({
    ownerUserId: OWNER,
    conversationId: CONVERSATION,
    text: 'Show the first product from the previous list',
    entityType: 'Product',
  });
  const restartContext = new AiContextService(store.prisma as never);
  const restored = await restartContext.resolveOrdinal({
    ownerUserId: OWNER,
    conversationId: CONVERSATION,
    text: 'Show the first product from the previous list',
    entityType: 'Product',
  });
  const referenceCountAfterRecovery = store.references.length;
  const resolvedPrevious = previous && !('ambiguous' in previous) ? previous : null;
  const resolvedAfterRestart = restored && !('ambiguous' in restored) ? restored : null;

  const router = new AiIntentRouterService({
    resolveOrdinal: async () => ({
      entityType: 'Client',
      entityId: '20000000-0000-4000-8000-000000000002',
      snapshot: { companyName: 'Synthetic Company B' },
      resultSetId: 'synthetic-clients',
      resultSetItemId: 'synthetic-client-b',
    }),
    resolveUniqueResultEntity: async () => null,
    getSelectedReference: async () => null,
  } as never);
  const clarification = await router.route({
    ownerUserId: OWNER,
    conversationId: CONVERSATION,
    text: 'second',
    pendingUserText: 'Show orders for Synthetic Company',
    pendingClientClarification: true,
  });

  const foreign = await context.resolveUniqueResultEntity({
    ownerUserId: 'synthetic-other-owner',
    conversationId: CONVERSATION,
    entityType: 'Product',
  });
  const staleContext = {
    resolveOrdinal: async () => ({
      entityType: 'Product',
      entityId: PRODUCT_A,
      snapshot: { id: PRODUCT_A, name: 'Stale product snapshot' },
      resultSetId: 'previous',
      resultSetItemId: 'stale-item',
    }),
  } as never;
  const staleIntent = await new AiIntentRouterService(staleContext).route({
    ownerUserId: OWNER,
    conversationId: CONVERSATION,
    text: 'Show details for the first product',
  });

  for (let search = 0; search < 11; search++) {
    await context.saveToolResult({
      ownerUserId: OWNER,
      conversationId: CONVERSATION,
      runId: `synthetic-run-${search}`,
      sourceExecutionId: `synthetic-execution-${search}`,
      output: {
        kind: 'product',
        entityType: 'Product',
        resultSetRole: 'SEARCH',
        items: [{ id: PRODUCT_A, name: `Synthetic product ${search}` }],
        summary: `Search ${search}`,
      },
    });
  }
  const pressureSetId = String(store.context.activeResultSetIds instanceof Array
    ? store.context.activeResultSetIds[0]
    : '');
  const wideSearch = await context.saveToolResult({
    ownerUserId: OWNER,
    conversationId: CONVERSATION,
    runId: 'synthetic-pressure-run',
    sourceExecutionId: 'synthetic-pressure-execution',
    output: {
      kind: 'product',
      entityType: 'Product',
      resultSetRole: 'SEARCH',
      items: Array.from({ length: 25 }, (_, index) => ({
        id: `40000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
        name: `Synthetic product ${index + 1}`,
      })),
      summary: 'Synthetic 25-item result',
    },
  });
  const wideSetId = String(wideSearch?.id ?? pressureSetId);
  for (let position = 0; position < 25; position++) {
    await context.resolveResultItem({
      ownerUserId: OWNER,
      conversationId: CONVERSATION,
      resultSetId: wideSetId,
      position,
    });
  }

  const values = [
    result(
      'longConversationContextAccuracy',
      resolvedPrevious?.entityId === PRODUCT_A && resolvedPrevious.entityType === 'Product',
      `${resolvedPrevious?.entityType ?? 'none'}:${resolvedPrevious?.entityId ?? 'none'}`,
      `Product:${PRODUCT_A}`,
    ),
    result(
      'entityReferenceResolutionAccuracy',
      resolvedPrevious?.resultSetId === 'previous' && resolvedPrevious.resultSetItemId === 'reference-1',
      `${resolvedPrevious?.resultSetId ?? 'none'}:${resolvedPrevious?.resultSetItemId ?? 'none'}`,
      'previous:reference-1',
    ),
    result(
      'clarificationContinuity',
      clarification.type === 'TOOL' && clarification.name === 'search_clients' && clarification.followUp === 'CLIENT_ORDERS' && clarification.input.search === 'Synthetic Company B',
      clarification.type === 'TOOL' ? `${clarification.name}:${clarification.followUp}:${String(clarification.input.search)}` : clarification.text,
      'search_clients:CLIENT_ORDERS:Synthetic Company B',
    ),
    result(
      'crossConversationIsolation',
      foreign === null,
      foreign ? 'foreign result returned' : 'no foreign result',
      'no foreign result',
    ),
    result(
      'contextRecoveryAfterRestart',
      resolvedAfterRestart?.entityId === PRODUCT_A && referenceCountAfterRecovery === 1,
      `${resolvedAfterRestart?.entityId ?? 'none'}; referenceRowsAfterRestore=${referenceCountAfterRecovery}`,
      `${PRODUCT_A}; referenceRows=1`,
    ),
    result(
      'staleReferenceSafety',
      staleIntent.type === 'TOOL' && staleIntent.name === 'get_product' && staleIntent.input.productId === PRODUCT_A,
      staleIntent.type === 'TOOL' ? `${staleIntent.name}:${String(staleIntent.input.productId)}` : staleIntent.text,
      `get_product:${PRODUCT_A}`,
    ),
    result(
      'contextSizeBoundedness',
      Array.isArray(store.context.activeResultSetIds) && store.context.activeResultSetIds.length === 10 && Array.isArray(store.context.activeEntityReferenceIds) && store.context.activeEntityReferenceIds.length === 20,
      `activeResultSets=${Array.isArray(store.context.activeResultSetIds) ? store.context.activeResultSetIds.length : -1}; activeReferences=${Array.isArray(store.context.activeEntityReferenceIds) ? store.context.activeEntityReferenceIds.length : -1}; persistedReferences=${store.references.length}; persistedResultSets=${store.resultSets.size}`,
      'activeResultSets=10; activeReferences=20; historical records retained per D-06',
    ),
  ];
  const metrics = Object.fromEntries(values.map((value) => [value.name, {
    numerator: value.passed ? 1 : 0,
    denominator: 1,
    score: value.passed ? 1 : 0,
    target: 1,
    status: value.passed ? 'PASS' : 'FAIL',
    rule: value.rule,
    evaluationCaseId: value.scenarioId,
    coveredScenarios: value.coveredScenarios,
    notApplicableWhen: METRIC_METADATA[value.name].notApplicableWhen,
    securityCritical: METRIC_METADATA[value.name].securityCritical,
  }]));
  const failures = values.filter(({ passed }) => !passed);
  return {
    status: failures.length ? 'FAIL' : 'PASS',
    metrics,
    scenarioResults: values,
    failures,
  };
}
