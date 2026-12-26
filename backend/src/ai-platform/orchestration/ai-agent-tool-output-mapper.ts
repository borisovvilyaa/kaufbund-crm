import type { Prisma } from '@prisma/client';
import { compactUniformRows } from './ai-execution-efficiency.js';
import type { AiToolOutput } from '../tools/ai-tool.types.js';
import { CRM_REFERENCE_FIELDS } from './ai-agent-tool-metadata.js';

export class AiAgentToolOutputMapper {
  outbound(
    name: string, output: AiToolOutput, resultItems: Array<{ id: string; entityId: string; safeSnapshot: Prisma.JsonValue }>,
    grants: readonly string[], input?: { modelInput: Record<string, unknown>; resolved: Record<string, unknown> },
  ) {
    if (name === 'read_attachment' || name === 'commercial_proposal' || name === 'working_objects' || name.startsWith('crm_')) {
      const refs = new Map(resultItems.map((item) => [item.entityId, item.id]));
      const bindings = name.startsWith('crm_') && input ? Object.keys(CRM_REFERENCE_FIELDS).flatMap((key) => {
        const refKey = key.replace(/Id$/, 'Ref');
        const reference = input.modelInput[refKey];
        const id = input.resolved[key];
        return typeof reference === 'string' && typeof id === 'string' ? [{ key, refKey, reference, id }] : [];
      }) : [];
      const items = output.items.map((row) => {
        const safe = { ...row };
        if (typeof safe.id === 'string' && refs.has(safe.id)) {
          safe.entityRef = refs.get(safe.id);
          delete safe.id;
        }
        for (const { key, refKey, reference, id } of bindings) {
          if (safe[key] === id) {
            safe[refKey] = reference;
            delete safe[key];
          }
        }
        return safe;
      });
      return {
        ...(bindings.length ? { scope: Object.fromEntries(bindings.map(({ refKey, reference }) => [refKey, reference])) } : {}),
        ...(name.startsWith('crm_') && output.completeness && !output.approval ? compactUniformRows(items) : { items }),
        summary: output.summary,
        ...(output.completeness ? { completeness: output.completeness } : {}),
        ...(output.analysis ? { analysis: output.analysis } : {}),
        ...(output.approval ? { requiresUserApproval: true, expiresAt: output.approval.expiresAt } : {}),
      };
    }
    return this.toModelOutput(output, resultItems, grants);
  }

  private toModelOutput(output: AiToolOutput, resultItems: Array<{ id: string; entityId: string; safeSnapshot: Prisma.JsonValue }>, grants: readonly string[]) {
    const refs = new Map(resultItems.map((item) => [item.entityId, item.id]));
    if (output.kind === 'products' && output.analysis?.inventorySummary && grants.includes('inventory.read')) {
      return { kind: 'products', inventorySummary: output.analysis.inventorySummary };
    }
    if (output.kind === 'products' && typeof output.completeness?.appliedFilters.requestedSkus === 'string') {
      const requested = output.completeness.appliedFilters.requestedSkus.split(',');
      const found = new Set(output.items.map((item) => String(item.sku).toLowerCase()));
      const missingSkuCoverageComplete = output.completeness.isComplete && output.items.length === output.totalCount;
      return {
        kind: output.kind,
        columns: ['entityRef', 'sku', 'name', 'currency', 'price', 'priceType', 'stockQuantity'],
        rows: output.items.map((item) => [
          typeof item.id === 'string' ? refs.get(item.id) ?? null : null,
          item.sku, item.name, item.currency,
          grants.includes('pricing.read') ? item.price ?? null : null,
          grants.includes('pricing.read') ? item.priceType ?? null : null,
          grants.includes('inventory.read') ? item.quantity ?? null : null,
        ]),
        matchedSkuCount: found.size,
        requestedSkuCount: requested.length,
        missingSkuCoverageComplete,
        ...(missingSkuCoverageComplete ? { missingSkus: requested.filter((sku) => !found.has(sku.toLowerCase())) } : {}),
        isComplete: output.completeness.isComplete,
        observedAt: output.completeness.observedAt,
        completeness: output.completeness,
      };
    }
    if (output.analysis?.draftProposal) {
      return {
        kind: output.kind,
        draftProposal: output.analysis.draftProposal,
        items: output.items.map((item) => this.pick(item, ['name', 'sku', 'requestedQuantity', 'unitPrice', 'currency', 'availableQuantity', 'insufficientStock'])),
        ...(output.approval ? { requiresUserApproval: true, expiresAt: output.approval.expiresAt } : {}),
      };
    }
    if (output.kind === 'orders' && output.analysis && grants.includes('orders.read')) {
      const shown = output.completeness?.nextCursor !== undefined ? output.items : output.items.slice(0, 20);
      return {
        kind: 'orders',
        columns: ['entityRef', 'orderNumber', 'status', 'createdAt', 'currency', 'totalAmount'],
        rows: shown.map((item) => [
          typeof item.id === 'string' ? refs.get(item.id) ?? null : null,
          item.orderNumber, item.status, item.createdAt, item.currency, item.totalAmount,
        ]),
        listedCount: shown.length,
        loadedCount: output.items.length,
        matchedCount: output.totalCount,
        sourceComplete: output.completeness?.isComplete === true,
        statusFilter: output.completeness?.appliedFilters.status ?? null,
        completeness: output.completeness,
        analysis: this.compactOrderAnalysis(output.analysis),
      };
    }
    const preview = output.completeness?.nextCursor !== undefined ? output.items : output.items.slice(0, output.analysis ? 2 : 8);
    const items = preview.map((source) => {
      if (output.kind === 'products' || output.kind === 'product') {
        return {
          ...(typeof source.id === 'string' && refs.has(source.id) ? { entityRef: refs.get(source.id) } : {}),
          ...this.pick(source, ['name', 'sku', 'brand', 'category', 'currency', 'isActive', ...(grants.includes('pricing.read') ? ['price', 'priceType'] : []), ...(grants.includes('inventory.read') ? ['quantity', 'stockObservedAt'] : [])]),
        };
      }
      if (output.kind === 'clients') {
        return {
          ...(typeof source.id === 'string' && refs.has(source.id) ? { entityRef: refs.get(source.id) } : {}),
          ...this.pick(source, ['name', 'companyName', 'type', 'isActive']),
        };
      }
      if (output.kind === 'orders') {
        return {
          ...(typeof source.id === 'string' && refs.has(source.id) ? { entityRef: refs.get(source.id) } : {}),
          ...this.pick(source, ['orderNumber', 'status', 'createdAt', 'currency', ...(grants.includes('orders.read') ? ['subtotal', 'discountAmount', 'totalAmount', 'invoiceAvailable'] : [])]),
          ...(!output.completeness && 'internalNotes' in source ? { hasInternalNotes: typeof source.internalNotes === 'string' && Boolean(source.internalNotes.trim()) } : {}),
          items: !output.completeness && !output.analysis && Array.isArray(source.items) ? source.items.map(line => {
            if (!line || typeof line !== 'object') return {};
            const fields = line as Record<string, unknown>;
            const productRef = typeof fields.productId === 'string' ? refs.get(fields.productId) : undefined;
            return {
              ...(productRef ? { productRef } : {}),
              ...this.pick(fields, ['productName', 'sku', 'quantity', ...(grants.includes('orders.read') ? ['unitPrice', 'lineTotal'] : [])]),
            };
          }) : [],
        };
      }
      return { ...(grants.includes('inventory.read') ? this.pick(source, ['quantity', 'observedAt']) : {}), ...(grants.includes('products.read') && source.product && typeof source.product === 'object' ? { product: this.pick(source.product as Record<string, unknown>, ['name', 'sku', 'isActive']) } : {}) };
    });
    const completeness = output.completeness;
    const appliedFilters = completeness?.appliedFilters;
    const safeFilters = appliedFilters && Object.fromEntries(
      Object.entries(appliedFilters).filter(([field]) => !field.endsWith('Id')),
    );
    const columns = items.length > 20 ? [...new Set(items.flatMap(Object.keys))] : [];
    return {
      kind: output.kind,
      ...(columns.length ? { columns, rows: items.map((item) => columns.map((field) => (item as Record<string, unknown>)[field] ?? null)) } : { items }),
      ...(output.analysis && grants.includes('orders.read') ? { analysis: this.compactOrderAnalysis(output.analysis) } : {}),
      ...(preview.length < output.items.length ? { itemPreviewCount: preview.length, loadedItemCount: output.items.length } : {}),
      ...(output.totalCount !== undefined ? { totalCount: output.totalCount } : {}),
      ...(completeness ? { completeness: { ...completeness, appliedFilters: safeFilters } } : {}),
    };
  }

  pick(source: Record<string, unknown>, fields: string[]) {
    return Object.fromEntries(fields.flatMap((field) => {
      if (!(field in source)) return [];
      const value = source[field];
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const record = value as Record<string, unknown>;
        return [[field, Object.fromEntries(['name', 'sku'].flatMap((key) => key in record ? [[key, record[key]]] : []))]];
      }
      if (typeof value === 'string') return [[field, value.slice(0, 500)]];
      return [[field, value]];
    }));
  }

  private compactOrderAnalysis(analysis: Record<string, unknown>) {
    const products = Array.isArray(analysis.products) ? analysis.products : [];
    return {
      ...this.pick(analysis, ['basis', 'isComplete', 'completedOrderCount', 'lastCompletedOrderAt', 'lastOrderAt', 'completedTotals', 'orderTotals', 'orderCount', 'ordersByStatus', 'limitation']),
      period: analysis.period,
      productCount: analysis.productCount ?? products.length,
      productPreviewComplete: analysis.productPreviewComplete !== false && products.length <= 12,
      productPreview: products.slice(0, 12).map((product) => this.pick(product as Record<string, unknown>, [
        'productName', 'sku', 'quantity', 'completedOrderCount', 'lastPurchaseAt', 'totalsByCurrency', 'repeatedPurchase',
      ])),
      ...(analysis.comparison ? { comparison: analysis.comparison } : {}),
    };
  }

}
