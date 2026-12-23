import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { ClientType, Prisma, type Product } from '@prisma/client';
import { PERMISSIONS } from '../../common/constants/permissions.js';
import { ClientsService } from '../../clients/clients.service.js';
import { InventoryService } from '../../inventory/inventory.service.js';
import { OrdersService } from '../../orders/orders.service.js';
import { ProductsService } from '../../products/products.service.js';
import { PricingService } from '../../pricing/pricing.service.js';
import type { AiToolHandler, AiToolInput } from './ai-tool.types.js';
import { AiRuntimeSettingsService } from '../admin/ai-runtime-settings.service.js';

import { inputSchemas, isUuid, objectSchema, uuidSchema } from './ai-business-tool-schema.js';
import { AiBusinessReadTools } from './ai-business-read-tools.service.js';

@Injectable()
export class AiBusinessToolsService {
  private readonly reader: AiBusinessReadTools;

  constructor(
    private readonly products: ProductsService,
    private readonly clients: ClientsService,
    private readonly orders: OrdersService,
    private readonly inventory: InventoryService,
    private readonly pricing: PricingService,
    @Optional() private readonly runtimeSettings?: AiRuntimeSettingsService,
  ) {
    this.reader = new AiBusinessReadTools(products, clients, orders, inventory, pricing, runtimeSettings);
  }

  createHandlers(): AiToolHandler[] {
    return [
      ...this.reader.createHandlers(),
      this.prepareDraftOrder(),
      this.appendDraftOrderNote(),
    ];
  }

  private appendDraftOrderNote(): AiToolHandler {
    return {
      key: 'append_draft_order_note',
      description: 'Append an internal note to a draft order only when explicitly requested. First resolve the order with search_orders or get_client_orders. Use the exact note text supplied by the user. The requester must confirm before the note is appended.',
      executionMode: 'CONFIRMED_WRITE',
      requiredPermissions: [PERMISSIONS.ORDERS_READ, PERMISSIONS.ORDERS_UPDATE],
      inputSchema: objectSchema({
        orderId: uuidSchema,
        note: { type: 'string', minLength: 1, maxLength: 500 },
      }, ['orderId', 'note']),
      validate: (value) => {
        const input = this.objectInput(value);
        if (!isUuid(input.orderId) || typeof input.note !== 'string' || !input.note.trim()) {
          throw new BadRequestException('A resolved order and a non-empty note are required');
        }
        return { orderId: input.orderId, note: input.note.trim() };
      },
      execute: async () => { throw new Error('Appending an order note requires requester confirmation'); },
      executeConfirmed: async (input, actor, executionId) => {
        const result = await this.orders.appendDraftNote(String(input.orderId), String(input.note), actor.id, executionId);
        return { kind: 'orders', items: [result], summary: 'Internal note appended to the draft order.' };
      },
    };
  }

  prepareDraftOrder(): AiToolHandler {
    return {
      key: 'prepare_draft_order',
      executionMode: 'APPROVAL_PROPOSAL',
      inputSchema: inputSchemas.prepare_draft_order!,
      requiredPermissions: [
        PERMISSIONS.ORDERS_CREATE,
        PERMISSIONS.CLIENTS_READ,
        PERMISSIONS.ORDERS_READ,
        PERMISSIONS.PRODUCTS_READ,
        PERMISSIONS.PRICING_READ,
        PERMISSIONS.INVENTORY_READ,
      ],
      validate: (value) => {
        const input = this.objectInput(value);
        if (!isUuid(input.clientId) || !Array.isArray(input.items)) {
          throw new BadRequestException('Invalid draft-order proposal');
        }
        const items = input.items.map((value) => {
          if (!value || typeof value !== 'object' || Array.isArray(value)) {
            throw new BadRequestException('Invalid proposal line');
          }
          const line = value as Record<string, unknown>;
          if (
            !isUuid(line.productId) ||
            !Number.isInteger(line.quantity) ||
            Number(line.quantity) < 1 ||
            Number(line.quantity) > 10000
          ) {
            throw new BadRequestException('Invalid proposal quantity');
          }
          return { productId: line.productId, quantity: Number(line.quantity) };
        });
        if (!items.length || items.length > 20) {
          throw new BadRequestException('Proposal must have 1–20 lines');
        }
        const budgetAmount = input.budgetAmount as number | undefined;
        const budgetCurrency = typeof input.budgetCurrency === 'string' ? input.budgetCurrency.toUpperCase() : undefined;
        if ((budgetAmount !== undefined || budgetCurrency !== undefined) &&
            (budgetAmount === undefined || !budgetCurrency || !/^[A-Z]{3}$/.test(budgetCurrency))) {
          throw new BadRequestException('Specify both the budget amount and currency');
        }
        return {
          clientId: input.clientId,
          items,
          ...(typeof input.internalNotes === 'string' && input.internalNotes.trim() ? { internalNotes: input.internalNotes.trim() } : {}),
          ...(budgetAmount !== undefined ? { budgetAmount, budgetCurrency: budgetCurrency! } : {}),
        };
      },
      execute: async (input) => {
        const client = await this.clients.findOneAiReadable(
          input.clientId as string,
        );
        if (client.type !== ClientType.BUSINESS || !client.isActive) {
          throw new BadRequestException(
            'Draft AI orders require an active business client',
          );
        }
        const items = await Promise.all(
          (input.items as Array<{ productId: string; quantity: number }>).map(
            async (line) => {
              const product = await this.products.findAiReadableOne(
                line.productId,
              );
              if (!product.isActive) {
                throw new BadRequestException(
                  `Product ${product.sku} is no longer active`,
                );
              }
              if (!product.inventory) {
                throw new BadRequestException(
                  `Inventory could not be verified for ${product.sku}; draft creation is blocked`,
                );
              }
              const unitPrice = this.pricing.resolveUnitPrice(
                product as Pick<Product, 'retailPrice' | 'businessPrice'>,
                ClientType.BUSINESS,
              );
              return {
                id: product.id,
                name: product.name,
                sku: product.sku,
                requestedQuantity: line.quantity,
                unitPrice: unitPrice.toFixed(2),
                currency: product.currency,
                availableQuantity: product.inventory.quantity,
                stockObservedAt: new Date().toISOString(),
                insufficientStock: product.inventory.quantity < line.quantity,
              };
            },
          ),
        );
        const total = items.reduce(
          (sum, item) => sum.plus(new Prisma.Decimal(item.unitPrice).times(item.requestedQuantity)),
          new Prisma.Decimal(0),
        );
        const currency = items[0]!.currency;
        const budgetCurrency = input.budgetCurrency;
        const budgetAmount = input.budgetAmount as number | undefined;
        const blockedReason = items.some((item) => item.currency !== currency)
          ? 'MIXED_CURRENCIES'
          : budgetCurrency && budgetCurrency !== currency
            ? 'BUDGET_CURRENCY_MISMATCH'
            : budgetAmount !== undefined && total.gt(budgetAmount)
              ? 'BUDGET_EXCEEDED'
              : null;
        return {
          kind: 'orders',
          items,
          analysis: { draftProposal: {
            currency, total: total.toFixed(2), blockedReason, customer: client.companyName || client.name,
            ...(budgetAmount !== undefined ? { budgetAmount, budgetCurrency } : {}),
          } },
          summary:
            `Draft proposal for ${client.companyName || client.name}. Estimated total ${total.toFixed(2)} ${items[0]?.currency ?? ''}. Stock is not reserved. ${items.some((item) => item.insufficientStock) ? 'Some quantities exceed current stock; approval is still required.' : ''}`.trim(),
        };
      },
    };
  }

  private objectInput(value: unknown): AiToolInput {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new BadRequestException('Tool input must be an object');
    }
    return value as AiToolInput;
  }
}
