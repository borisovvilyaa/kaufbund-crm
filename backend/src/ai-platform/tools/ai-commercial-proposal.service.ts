import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PERMISSIONS } from '../../common/constants/permissions.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AiContextService } from '../context/ai-context.service.js';
import { AiBusinessToolsService } from './ai-business-tools.service.js';
import { AiWorkingObjectsService } from './ai-working-objects.service.js';
import type { AiToolHandler } from './ai-tool.types.js';

type Line = { productRef: string; quantity: number };

@Injectable()
export class AiCommercialProposalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: AiContextService,
    private readonly business: AiBusinessToolsService,
    private readonly workingObjects: AiWorkingObjectsService,
  ) {}

  handler(): AiToolHandler {
    const calculator = this.business.prepareDraftOrder();
    const store = this.workingObjects.handler();
    return {
      key: 'commercial_proposal',
      description: 'Calculate and save or revise a commercial proposal without creating a CRM order or requesting approval. Use conversation-scoped customer and product references, current version (0 for a new key), quantities, any budget and distinct-product constraint, and business rationale. Use working_objects to find proposals, read prior versions and recover constraints. For a requested real CRM order, use prepare_draft_order separately.',
      executionMode: 'CONVERSATION_STATE',
      requiredPermissions: [PERMISSIONS.CLIENTS_READ, PERMISSIONS.PRODUCTS_READ, PERMISSIONS.PRICING_READ, PERMISSIONS.INVENTORY_READ],
      inputSchema: {
        type: 'object', additionalProperties: false, required: ['key', 'expectedVersion', 'clientRef', 'items', 'rationale'],
        properties: {
          key: { type: 'string', minLength: 1, maxLength: 64 },
          expectedVersion: { type: 'integer', minimum: 0 },
          clientRef: { type: 'string', minLength: 1, maxLength: 80 },
          items: { type: 'array', minItems: 1, maxItems: 20, items: {
            type: 'object', additionalProperties: false, required: ['productRef', 'quantity'],
            properties: { productRef: { type: 'string', minLength: 1, maxLength: 80 }, quantity: { type: 'integer', minimum: 1, maximum: 10000 } },
          } },
          rationale: { type: 'string', minLength: 1, maxLength: 700 },
          budgetAmount: { type: 'number', minimum: 0.01, maximum: 10000000 },
          budgetCurrency: { type: 'string', minLength: 3, maxLength: 3 },
          minimumDistinct: { type: 'integer', minimum: 1, maximum: 20 },
        },
      },
      validate: value => value as Record<string, unknown>,
      execute: async (input, ownerUserId, grants, execution) => {
        if (!execution) throw new NotFoundException('Proposal scope unavailable');
        const run = await this.prisma.aiV2Run.findFirst({
          where: { id: execution.runId, actorUserId: ownerUserId, conversation: { ownerUserId, deletedAt: null } },
          select: { conversationId: true },
        });
        if (!run) throw new NotFoundException('Proposal scope unavailable');
        const resolve = async (entityType: 'Client' | 'Product', reference: string) => {
          const id = await this.context.resolveAgentReference({ ownerUserId, conversationId: run.conversationId, entityType, reference, rememberSelection: false });
          if (!id) throw new BadRequestException('Proposal reference is unavailable');
          return id;
        };
        const items = input.items as Line[];
        const clientId = await resolve('Client', String(input.clientRef));
        const lines = await Promise.all(items.map(async line => ({ productId: await resolve('Product', line.productRef), quantity: line.quantity })));
        if (new Set(lines.map(line => line.productId)).size !== lines.length) throw new BadRequestException('Combine duplicate product quantities into one line');
        if (typeof input.minimumDistinct === 'number' && lines.length < input.minimumDistinct) {
          throw new BadRequestException('The selection does not meet the minimum distinct product count');
        }
        const calculated = await calculator.execute(calculator.validate({
          clientId, items: lines, ...(input.budgetAmount === undefined ? {} : { budgetAmount: input.budgetAmount }),
          ...(input.budgetCurrency === undefined ? {} : { budgetCurrency: input.budgetCurrency }),
        }), ownerUserId, grants);
        const details = calculated.analysis?.draftProposal as Record<string, unknown>;
        const facts = { ...details, ...(details.blockedReason === 'MIXED_CURRENCIES' ? { total: null } : {}) };
        const stored = store.validate({ action: 'write', key: input.key, expectedVersion: input.expectedVersion,
          valueJson: JSON.stringify({ type: 'commercial_proposal', schemaVersion: 1, title: details.customer, status: 'prepared', clientRef: input.clientRef,
            items, rationale: input.rationale, minimumDistinct: input.minimumDistinct, verified: facts }),
        });
        const saved = await store.execute(stored, ownerUserId, grants, execution);
        if (!saved.items[0]?.version) return saved;
        const proposal = {
          ...facts, key: input.key, version: saved.items[0].version, rationale: input.rationale,
          minimumDistinct: input.minimumDistinct ?? null, stockVerified: calculated.items.every(line => !line.insufficientStock),
          lines: calculated.items.map((row, i) => ({
            productRef: items[i]?.productRef, name: row.name, sku: row.sku, quantity: row.requestedQuantity,
            price: row.unitPrice, currency: row.currency, available: row.availableQuantity,
            total: new Prisma.Decimal(String(row.unitPrice)).times(Number(row.requestedQuantity)).toFixed(2),
          })),
        };
        return { kind: 'help', items: saved.items, analysis: { commercialProposal: proposal }, summary: 'Commercial proposal calculated and saved.' };
      },
    };
  }
}
