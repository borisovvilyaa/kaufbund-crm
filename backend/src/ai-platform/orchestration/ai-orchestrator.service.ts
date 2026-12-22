import { aiTerminationCode } from './ai-termination.js';
import {
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AiRunEventService } from '../observability/ai-run-event.service.js';
import { type DatasetCheckpoint, updateDatasetCheckpoints } from './ai-dataset-checkpoints.js';
import { AiAgentRuntimeService } from './ai-agent-runtime.service.js';
import { canRetryAiRun, isAiCancellation } from './ai-run-retry.js';

@Injectable()
export class AiOrchestratorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly agent: AiAgentRuntimeService,
    private readonly events: AiRunEventService,
  ) {}

  async processTask(taskId: string, leaseOwner: string, leaseVersion: number) {
    const task = await this.prisma.aiV2Task.findFirst({
      where: { id: taskId, status: 'RUNNING', leaseOwner, version: leaseVersion },
      include: { run: { include: { conversation: true, triggerMessage: true } } },
    });
    if (!task) throw new ConflictException('Task lease is no longer valid');
    await this.events.append(task.runId, 'task.updated', {
      taskId,
      status: 'RUNNING',
      stage: 'UNDERSTAND',
    });
    const { datasetCheckpoints, ...finalContent } = await this.agent.run({
      taskId,
      runId: task.runId,
      conversationId: task.run.conversationId,
      triggerMessageId: task.run.triggerMessageId,
      ownerUserId: task.run.actorUserId,
      attempt: task.attempt,
      lease: { owner: leaseOwner, version: leaseVersion },
    });
    await this.complete(
      taskId,
      task.runId,
      task.run.conversationId,
      task.run.actorUserId,
      leaseOwner,
      leaseVersion,
      finalContent,
      datasetCheckpoints,
    );
    return finalContent;
  }

  async failOrRetry(args: {
    taskId: string;
    runId: string;
    conversationId: string;
    leaseOwner: string;
    leaseVersion: number;
    error: unknown;
    attempt: number;
  }) {
    const cancelled = isAiCancellation(args.error);
    const unknown = args.error instanceof Error && args.error.message === 'AI_PROVIDER_OUTCOME_UNKNOWN';
    const retry = !unknown && canRetryAiRun(args.error, args.attempt);
    const nextStatus = cancelled ? 'CANCELLED' : retry ? 'RETRY_WAIT' : 'FAILED';
    const nextAt = new Date(
      Date.now() + Math.min(30000, 1000 * 2 ** Math.max(0, args.attempt - 1)),
    );
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.aiV2Task.updateMany({
        where: {
          id: args.taskId,
          status: 'RUNNING',
          leaseOwner: args.leaseOwner,
          version: args.leaseVersion,
        },
        data: {
          status: nextStatus,
          leaseOwner: null,
          leaseUntil: null,
          heartbeatAt: null,
          availableAt: retry ? nextAt : undefined,
          finishedAt: retry ? null : new Date(),
          version: { increment: 1 },
        },
      });
      if (!changed.count) return;
      const code = cancelled ? 'AI_CANCELLED' : retry ? 'DOMAIN_UNAVAILABLE' : unknown ? 'AI_PROVIDER_OUTCOME_UNKNOWN' : aiTerminationCode(args.error);
      if (!retry) {
        await tx.aiV2Run.update({
          where: { id: args.runId },
          data: {
            status: nextStatus,
            finishedAt: new Date(),
            errorCode: code,
            version: { increment: 1 },
          },
        });
        await tx.aiV2Conversation.updateMany({
          where: { id: args.conversationId, activeRunId: args.runId },
          data: { activeRunId: null, version: { increment: 1 } },
        });
        if (cancelled) {
          const run = await tx.aiV2Run.findUnique({ where: { id: args.runId }, select: { triggerMessageId: true } });
          if (run) await tx.aiV2Message.updateMany({ where: { id: run.triggerMessageId, status: 'ACCEPTED' }, data: { status: 'CANCELLED' } });
        }
      }
      const run = await tx.aiV2Run.findUnique({
        where: { id: args.runId },
        select: { nextEventSequence: true },
      });
      if (!run) return;
      const sequence = run.nextEventSequence;
      await tx.aiV2Run.update({
        where: { id: args.runId },
        data: { nextEventSequence: { increment: 1 } },
      });
      await tx.aiV2RunEvent.create({
        data: {
          runId: args.runId,
          sequence,
          eventType: cancelled ? 'agent.failed' : retry ? 'task.updated' : 'error',
          safePayload: {
            taskId: args.taskId,
            status: nextStatus,
            code,
          },
        },
      });
    });
  }

  private async complete(
    taskId: string,
    runId: string,
    conversationId: string,
    ownerUserId: string,
    leaseOwner: string,
    leaseVersion: number,
    content: Record<string, unknown>,
    datasetCheckpoints?: DatasetCheckpoint[],
  ) {
    await this.prisma.$transaction(async (tx) => {
      const locked = await tx.aiV2Task.updateMany({
        where: {
          id: taskId,
          status: 'RUNNING',
          leaseOwner,
          version: leaseVersion,
          leaseUntil: { gt: new Date() },
          cancelRequestedAt: null,
        },
        data: {
          status: 'COMPLETED',
          currentStage: 'RESPOND',
          leaseOwner: null,
          leaseUntil: null,
          heartbeatAt: null,
          finishedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (!locked.count) {
        const currentTask = await tx.aiV2Task.findUnique({
          where: { id: taskId },
          select: { cancelRequestedAt: true },
        });
        if (currentTask?.cancelRequestedAt) {
          throw new ConflictException('AI agent execution cancelled before final response persistence');
        }
        throw new ConflictException('Task lease was lost before completion');
      }

      if (datasetCheckpoints?.length) {
        const previous = await tx.aiV2ConversationContext.findUnique({
          where: { conversationId }, select: { datasetContinuations: true },
        });
        const datasetContinuations = updateDatasetCheckpoints(previous?.datasetContinuations, datasetCheckpoints) as Prisma.InputJsonValue;
        await tx.aiV2ConversationContext.upsert({
          where: { conversationId },
          create: { conversationId, datasetContinuations },
          update: { datasetContinuations, version: { increment: 1 } },
        });
      }
      const last = await tx.aiV2Message.findFirst({
        where: { conversationId },
        orderBy: { sequence: 'desc' },
        select: { sequence: true },
      });
      await tx.aiV2Message.update({
        where: {
          id: (
            await tx.aiV2Run.findUniqueOrThrow({
              where: { id: runId },
              select: { triggerMessageId: true },
            })
          ).triggerMessageId,
        },
        data: { status: 'COMPLETED' },
      });
      await tx.aiV2Message.create({
        data: {
          conversationId,
          runId,
          sequence: (last?.sequence ?? 0) + 1,
          role: 'ASSISTANT',
          content: content as Prisma.InputJsonValue,
          status: 'COMPLETED',
        },
      });
      await tx.aiV2Run.update({
        where: { id: runId },
        data: {
          status: 'COMPLETED',
          finishedAt: new Date(),
          version: { increment: 1 },
        },
      });
      const cleared = await tx.aiV2Conversation.updateMany({
        where: { id: conversationId, ownerUserId, activeRunId: runId },
        data: {
          activeRunId: null,
          lastMessageAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (!cleared.count)
        throw new ConflictException('Conversation run pointer changed');

      const run = await tx.aiV2Run.findUniqueOrThrow({
        where: { id: runId },
        select: { nextEventSequence: true },
      });
      const sequence = run.nextEventSequence;
      await tx.aiV2Run.update({
        where: { id: runId },
        data: { nextEventSequence: { increment: 2 } },
      });
      await tx.aiV2RunEvent.createMany({
        data: [
          {
            runId,
            sequence,
            eventType: 'task.updated',
            safePayload: { taskId, status: 'COMPLETED' },
          },
          {
            runId,
            sequence: sequence + 1,
            eventType: 'message.completed',
            safePayload: content as Prisma.InputJsonValue,
          },
        ],
      });
    });
  }

  private renderToolOutput(output: { kind: string; items: Record<string, unknown>[]; summary: string; completeness?: unknown }) {
    return { text: output.summary.trim(), kind: output.kind, items: output.items, ...(output.completeness ? { pagination: output.completeness } : {}) };
  }

  private compareCompletedOrders(clientName: string, ordersInput: Record<string, unknown>[], locale: 'en' | 'ru', completeness: string) {
    const orders = ordersInput.filter((order) => order.status === 'COMPLETED').sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')));
    if (completeness !== 'COMPLETE') return { orders: orders.slice(-2), summary: `${clientName}: completed order history is incomplete (${completeness}).` };
    if (orders.length < 2) return { orders, summary: `${clientName}: found ${orders.length} completed orders; at least two are required for comparison.` };
    const [older, newer] = [orders.at(-2)!, orders.at(-1)!];
    const cents = (value: unknown) => Number.isFinite(Number(value)) ? Math.round(Number(value) * 100) : 0;
    const lines = (order: Record<string, unknown>) => new Map((Array.isArray(order.items) ? order.items : []).map((raw) => { const line = raw as Record<string, unknown>; return [String(line.productId || line.sku || line.productName || 'unknown').toUpperCase(), line] as const; }));
    const before = lines(older); const after = lines(newer); const changes: string[] = [];
    for (const key of new Set([...before.keys(), ...after.keys()])) {
      const a = before.get(key); const b = after.get(key); const label = String(b?.productName ?? a?.productName ?? key); const sku = String(b?.sku ?? a?.sku ?? '');
      if (!a) changes.push(`Added: ${label} (${sku}) × ${Number(b?.quantity ?? 0)}.`);
      else if (!b) changes.push(`Removed: ${label} (${sku}), previously × ${Number(a.quantity ?? 0)}.`);
      else if (Number(a.quantity) !== Number(b.quantity)) changes.push(`Quantity changed: ${label} (${sku}), ${Number(a.quantity)} → ${Number(b.quantity)}.`);
      if (a && b && older.currency === newer.currency && cents(a.unitPrice) !== cents(b.unitPrice)) changes.push(`Unit price changed: ${label} (${sku}), ${String(a.unitPrice)} → ${String(b.unitPrice)} ${String(newer.currency)}.`);
    }
    const delta = older.currency === newer.currency ? cents(newer.totalAmount) - cents(older.totalAmount) : null;
    const details = changes.length ? changes.map((item) => `- ${item}`).join('\n') : '- Line items, quantities, and prices are unchanged.';
    return { orders: [older, newer], summary: locale === 'ru' ? `${clientName}: сравнение двух завершённых заказов. ${details}` : `**${clientName} — comparison of the two latest completed orders**\n\n- Stored order total change: ${delta === null ? 'not calculated because currencies differ' : `${delta > 0 ? '+' : ''}${(delta / 100).toFixed(2)} ${String(newer.currency)}`}\n\n${details}` };
  }

  private usualCompletedOrderItems(orders: Record<string, unknown>[]) {
    const map = new Map<string, { count: number; quantities: number[]; sku: string }>();
    for (const order of orders) if (order.status === 'COMPLETED' && Array.isArray(order.items)) {
      const seen = new Set<string>();
      for (const raw of order.items) { const line = raw as Record<string, unknown>; if (typeof line.productId !== 'string' || !Number.isInteger(line.quantity)) continue; const row = map.get(line.productId) ?? { count: 0, quantities: [], sku: String(line.sku ?? '') }; row.quantities.push(Number(line.quantity)); if (!seen.has(line.productId)) row.count += 1; seen.add(line.productId); map.set(line.productId, row); }
    }
    return [...map.entries()].sort((a, b) => b[1].count - a[1].count || a[1].sku.localeCompare(b[1].sku)).slice(0, 10).map(([productId, row]) => ({ productId, quantity: row.quantities.sort((a, b) => a - b)[Math.floor((row.quantities.length - 1) / 2)] ?? 1 }));
  }

  private completedPurchaseAnalysis(clientName: string, completed: Record<string, unknown>[], allOrders: Record<string, unknown>[], completedTotal: number, historyTotal: number, locale: 'en' | 'ru', completedStatus = 'COMPLETE', historyStatus = 'COMPLETE', period: { from?: string; to?: string } = {}) {
    const cents = (value: unknown) => Number.isFinite(Number(value)) ? Math.round(Number(value) * 100) : 0;
    type Purchase = { productId: string; productName: string; sku: string; quantity: number; cents: number; currency: string; orders: Set<string>; dates: string[] };
    const products = new Map<string, Purchase>();
    for (const order of completed) if (order.status === 'COMPLETED' && Array.isArray(order.items)) for (const raw of order.items) {
      const line = raw as Record<string, unknown>; const id = String(line.productId ?? line.sku ?? line.productName ?? 'unknown'); const qty = Number(line.quantity ?? 0);
      const row = products.get(id) ?? { productId: String(line.productId ?? ''), productName: String(line.productName ?? 'Product'), sku: String(line.sku ?? ''), quantity: 0, cents: 0, currency: String(order.currency ?? 'USD'), orders: new Set<string>(), dates: [] };
      row.quantity += qty; row.cents += cents(line.lineTotal ?? Number(line.unitPrice ?? 0) * qty); row.orders.add(String(order.id ?? order.orderNumber ?? '')); if (order.createdAt) row.dates.push(new Date(String(order.createdAt)).toISOString()); products.set(id, row);
    }
    const purchases = [...products.values()].map((row) => ({ productId: row.productId, productName: row.productName, sku: row.sku, quantity: row.quantity, currency: row.currency, unitPrice: row.quantity ? row.cents / 100 / row.quantity : 0, lineTotal: row.cents / 100, completedOrderCount: row.orders.size, averageQuantityPerCompletedOrder: row.orders.size ? row.quantity / row.orders.size : 0, observedOrderFrequency: completed.length ? row.orders.size / completed.length : 0, recurringInObservedHistory: row.orders.size >= 2, lastPurchaseAt: row.dates.sort().at(-1) ?? null }));
    const partialCompletedHistory = completedStatus !== 'COMPLETE' || completed.length < completedTotal;
    const limitations: string[] = [];
    if (!completed.length) limitations.push('There are no completed orders; no purchases can be confirmed.');
    else if (completed.length === 1) limitations.push('Only one completed order is available; recurring preferences, a usual assortment, and reliable demand cannot be established.');
    if (allOrders.some((order) => order.status === 'DRAFT' || order.status === 'CANCELLED')) limitations.push('Drafts are not confirmed purchases; a cancelled order proves neither a purchase nor that the client rejected the product itself.');
    if (partialCompletedHistory) limitations.push(`Only ${completed.length} of ${completedTotal} completed orders were loaded; the analysis is partial.`);
    const sharedProducts = purchases.flatMap((purchase) => {
      let requestedOutsideCompleted = 0; const statuses = new Set<string>();
      for (const order of allOrders) if (order.status !== 'COMPLETED' && Array.isArray(order.items)) for (const raw of order.items) { const line = raw as Record<string, unknown>; if (String(line.productId ?? line.sku ?? line.productName ?? '') === purchase.productId || String(line.productId ?? '') === purchase.productId) { requestedOutsideCompleted += Number(line.quantity ?? 0); statuses.add(String(order.status)); } }
      return requestedOutsideCompleted ? [{ productId: purchase.productId, productName: purchase.productName, sku: purchase.sku, completedQuantity: purchase.quantity, nonCompletedStatuses: [...statuses], requestedOutsideCompleted }] : [];
    });
    const otherOrdersByStatus = [...new Set(allOrders.filter((order) => order.status !== 'COMPLETED').map((order) => String(order.status)))].map((status) => ({ status, orderCount: allOrders.filter((order) => order.status === status).length, products: [...new Map(allOrders.filter((order) => order.status === status).flatMap((order) => Array.isArray(order.items) ? order.items as Record<string, unknown>[] : []).filter((line) => !products.has(String(line.productId ?? line.sku ?? line.productName ?? 'unknown'))).map((line) => { const key = String(line.productId ?? line.sku ?? line.productName ?? 'unknown'); return [key, { productId: String(line.productId ?? ''), productName: String(line.productName ?? ''), sku: String(line.sku ?? ''), orderCount: 1, requestedQuantity: Number(line.quantity ?? 0) }] as const; })).values()] }));
    const totals = (source: Array<{ currency: string; amount: number }>) => [...source.reduce((map, row) => map.set(row.currency, (map.get(row.currency) ?? 0) + cents(row.amount)), new Map<string, number>())].map(([currency, value]) => ({ currency, amount: value / 100 }));
    return { clientName, summary: `${clientName}: ${purchases.length} purchased products across ${completed.length} loaded completed orders.`, completedOrderCount: completedTotal, loadedCompletedOrderCount: completed.length, partialCompletedHistory, completedOrders: completed.map((order) => ({ id: String(order.id ?? ''), orderNumber: String(order.orderNumber ?? ''), status: String(order.status ?? ''), totalAmount: Number(order.totalAmount ?? 0), currency: String(order.currency ?? 'USD') })), completedTotals: totals(completed.map((order) => ({ currency: String(order.currency ?? 'USD'), amount: Number(order.totalAmount ?? 0) }))), purchasedLineTotals: totals(purchases.map((row) => ({ currency: row.currency, amount: row.lineTotal }))), purchases, otherOrdersByStatus, additionalUniqueSkuCount: otherOrdersByStatus.reduce((n, group) => n + group.products.length, 0), sharedProducts, historyOrderCount: historyTotal, loadedHistoryOrderCount: allOrders.length, limitations, evidenceAssessment: completed.length ? 'High confidence for completed purchase facts; insufficient data for sustained preferences.' : 'No completed purchase evidence.', conclusion: locale === 'ru' ? `${clientName}: учитываются только завершённые заказы.` : `${clientName}: only completed orders count as confirmed purchases.`, period: { from: period.from ?? null, to: period.to ?? null, basis: 'order createdAt' }, retrieval: { completed: completedStatus, allOrders: historyStatus }, recurrenceDefinition: 'A product is a repeat purchase when it occurs in at least two completed orders.' };
  }

}
