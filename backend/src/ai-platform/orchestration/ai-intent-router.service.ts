import { Injectable } from '@nestjs/common';
import { ClientType } from '@prisma/client';
import {
  AiContextService,
  type ResolvedEntity,
} from '../context/ai-context.service.js';

export type AiIntent =
  | {
      type: 'TOOL';
      name: string;
      input: Record<string, unknown>;
      followUp?:
        | 'CLIENT_ORDERS'
        | 'CLIENT_COMPLETED_ORDERS'
        | 'COMPARE_CLIENT_ORDERS'
        | 'COMPARE_PRODUCTS'
        | 'DRAFT_FROM_HISTORY';
      followUpInput?: Record<string, unknown>;
    }
  | { type: 'ANSWER'; text: string; entity?: Record<string, unknown> };

@Injectable()
export class AiIntentRouterService {
  constructor(private readonly context: AiContextService) {}

  async route(args: {
    ownerUserId: string;
    conversationId: string;
    text: string;
    pendingUserText?: string;
    pendingClientClarification?: boolean;
  }): Promise<AiIntent> {
    const answer = args.text.trim();
    if (
      args.pendingClientClarification &&
      args.pendingUserText &&
      answer.length <= 100
    ) {
      let search = answer;
      if (/\b(second|2nd|first|1st)\b|перв|втор/iu.test(answer)) {
        const selected = await this.context.resolveOrdinal({
            ownerUserId: args.ownerUserId,
            conversationId: args.conversationId,
            text: answer,
            entityType: 'Client',
          });
        if (!selected || 'ambiguous' in selected)
          return {
            type: 'ANSWER',
            text: 'I could not resolve that client choice from the saved list. Please provide the company name again.',
          };
        const name = selected.snapshot.companyName ?? selected.snapshot.name;
        if (typeof name !== 'string' || !name.trim())
          return {
            type: 'ANSWER',
            text: 'The saved client entry has no searchable name. Please provide the company name again.',
          };
        search = name.trim();
      }
      const clientLabel = /[а-яё]/iu.test(args.pendingUserText)
        ? `клиента ${search}`
        : `client ${search}`;
      const requestText = args.pendingUserText.replace(
        /\b(?:this|that|their|same)\s+(?:client|customer)\b|эт(?:от|ого|ому|им|а)\s+клиент(?:а|у|е)?/iu,
        clientLabel,
      );
      const original = await this.route({
        ownerUserId: args.ownerUserId,
        conversationId: args.conversationId,
        text: requestText,
      });
      if (original.type === 'TOOL' && original.name === 'search_clients') {
        return { ...original, input: { ...original.input, search } };
      }
    }
    const isPriceAnswer =
      /^(business|wholesale|оптов(?:ый|ая|ое|ые)?|бизнес|retail|рознич(?:ный|ная|ное|ные)?)\.?$/i.test(
        answer,
      );
    const text =
      isPriceAnswer && args.pendingUserText
        ? `${args.pendingUserText.trim()} ${answer}`
        : answer;
    const normalized = text.toLocaleLowerCase();

    if (this.isOrderWrite(normalized)) {
      const asksForHistoryBasedDraft =
        /usual|usually|based on|на базе|обычно|как .*заказ/.test(normalized);
      const draftClient = asksForHistoryBasedDraft
        ? this.extractDraftClient(text)
        : '';
      if (draftClient) {
        return {
          type: 'TOOL',
          name: 'search_clients',
          input: { search: draftClient },
          followUp: 'DRAFT_FROM_HISTORY',
          followUpInput: { completeHistory: true },
        };
      }
      return {
        type: 'ANSWER',
        text: 'Чтобы подготовить заказ, укажите клиента. Сейчас доступно предложение DRAFT-заказа по завершённой истории заказов клиента с обязательным подтверждением точного состава.',
      };
    }
    if (
      /unpaid invoice|overdue invoice|неоплаченн|долг|задолженн/.test(
        normalized,
      )
    ) {
      return {
        type: 'ANSWER',
        text: 'В системе нет утверждённого домена Invoice/Payment для определения задолженности. Могу показать историю заказов клиента.',
      };
    }

    if (
      /\b(?:his|her|its)\b|его|её|ее/.test(normalized) &&
      /inventory|stock|warehouse|склад|остат(ок|ки|ка)|наличи[ея]/.test(
        normalized,
      )
    ) {
      const selectedProduct = await this.context.getSelectedReference(
        args.ownerUserId,
        args.conversationId,
        'Product',
      );
      const uniqueProduct = selectedProduct
        ? null
        : await this.context.resolveUniqueResultEntity({
            ownerUserId: args.ownerUserId,
            conversationId: args.conversationId,
            entityType: 'Product',
          });
      const selectedClient = await this.context.getSelectedReference(
        args.ownerUserId,
        args.conversationId,
        'Client',
      );
      const uniqueClient = selectedClient
        ? null
        : await this.context.resolveUniqueResultEntity({
            ownerUserId: args.ownerUserId,
            conversationId: args.conversationId,
            entityType: 'Client',
          });
      const product =
        selectedProduct ??
        (uniqueProduct && !('ambiguous' in uniqueProduct)
          ? uniqueProduct
          : null);
      const client =
        selectedClient ??
        (uniqueClient && !('ambiguous' in uniqueClient) ? uniqueClient : null);
      if (
        (uniqueProduct && 'ambiguous' in uniqueProduct) ||
        (uniqueClient && 'ambiguous' in uniqueClient) ||
        (product && client)
      ) {
        return {
          type: 'ANSWER',
          text: 'Уточните, остаток какого товара нужно проверить. В текущем контексте найдено несколько подходящих ссылок.',
        };
      }
      if (product) {
        return {
          type: 'TOOL',
          name: 'get_inventory',
          input: { productId: product.entityId },
        };
      }
      return {
        type: 'ANSWER',
        text: client
          ? 'В сохранённом контексте есть клиент, но складской остаток можно проверить только для конкретного товара. Укажите товар.'
          : 'Уточните товар: в текущем контексте нет однозначной ссылки на продукт для проверки остатка.',
      };
    }

    const usualClientQuery = this.extractClientUsualProductsQuery(text);
    if (usualClientQuery) {
      return {
        type: 'TOOL',
        name: 'search_clients',
        input: { search: usualClientQuery },
        followUp: 'CLIENT_COMPLETED_ORDERS',
        followUpInput: {
          completeHistory: true,
          ...this.extractDateRange(text),
        },
      };
    }

    if (
      /\bcompare\b|сравни|сравнить/i.test(normalized) &&
      /orders?|заказ/i.test(normalized)
    ) {
      const clientQuery = this.extractClientQuery(text);
      if (!clientQuery) {
        return {
          type: 'ANSWER',
          text: 'Укажите клиента, чтобы сравнить его последние завершённые заказы.',
        };
      }
      return {
        type: 'TOOL',
        name: 'search_clients',
        input: { search: clientQuery },
        followUp: 'COMPARE_CLIENT_ORDERS',
      };
    }

    const asksForClientHistory =
      /order|history|заказ|истори[яюи]/.test(normalized) &&
      /client|customer|клиент|покупател/.test(normalized);
    if (asksForClientHistory) {
      const contextualClient =
        /\b(?:this|that|their|same)\s+(?:client|customer)\b|эт(?:от|ого|ому|им|а)\s+клиент/u.test(
          normalized,
        );
      const query = contextualClient ? '' : this.extractClientQuery(text);
      if (!query) {
        const selectedClient = await this.context.getSelectedReference(
          args.ownerUserId,
          args.conversationId,
          'Client',
        );
        const uniqueClient = selectedClient
          ? null
          : await this.context.resolveUniqueResultEntity({
              ownerUserId: args.ownerUserId,
              conversationId: args.conversationId,
              entityType: 'Client',
            });
        const client =
          selectedClient ??
          (uniqueClient && !('ambiguous' in uniqueClient)
            ? uniqueClient
            : null);
        if (client) {
          const completedOnly =
            /completed|complete|заверш[её]н|действительно покупал|actually bought|покуп|купил|приобр[её]л/.test(
              normalized,
            );
          return {
            type: 'TOOL',
            name: 'get_client_orders',
            input: { clientId: client.entityId },
            ...(completedOnly
              ? {
                  followUp: 'CLIENT_COMPLETED_ORDERS' as const,
                  followUpInput: {
                    completeHistory: true,
                    ...this.extractDateRange(text),
                  },
                }
              : {}),
          };
        }
        if (uniqueClient && 'ambiguous' in uniqueClient) {
          return {
            type: 'ANSWER',
            text: 'I found multiple clients in recent results. Please specify the client name before viewing order history.',
          };
        }
        return {
          type: 'ANSWER',
          text: 'Уточните имя или название компании клиента, чтобы проверить доступную историю заказов.',
        };
      }
      return {
        type: 'TOOL',
        name: 'search_clients',
        input: { search: query },
        followUp:
          /completed|complete|заверш[её]н|действительно покупал|actually bought|покуп|купил|приобр[её]л/.test(
            normalized,
          )
            ? 'CLIENT_COMPLETED_ORDERS'
            : 'CLIENT_ORDERS',
        followUpInput:
          /completed|complete|заверш[её]н|действительно покупал|actually bought|покуп|купил|приобр[её]л/.test(
            normalized,
          )
            ? { completeHistory: true, ...this.extractDateRange(text) }
            : undefined,
      };
    }

    const explicitOrderNumber = text.match(
      /(?:order|заказ)\s*(?:number|no\.?|номер)?\s*[:#-]?\s*([A-Z]{2,}-\d{3,})/iu,
    )?.[1];
    if (explicitOrderNumber) {
      return {
        type: 'TOOL',
        name: 'search_orders',
        input: { search: explicitOrderNumber },
      };
    }

    const clientOrderQuery = this.extractClientOrderQuery(text);
    if (clientOrderQuery) {
      return {
        type: 'TOOL',
        name: 'search_clients',
        input: { search: clientOrderQuery },
        followUp: 'CLIENT_ORDERS',
      };
    }

    if (/\bcompare\b|сравни|сравнить/i.test(normalized)) {
      const resultSet = await this.context.latestResultSet(
        args.ownerUserId,
        args.conversationId,
        'Product',
      );
      if (!resultSet || resultSet.entityType !== 'Product') {
        return {
          type: 'ANSWER',
          text: 'I do not have a saved product list in this conversation to compare. Search for products first.',
        };
      }
      const first = await this.context.resolveResultItem({
        ownerUserId: args.ownerUserId,
        conversationId: args.conversationId,
        resultSetId: resultSet.id,
        position: 0,
      });
      const second = await this.context.resolveResultItem({
        ownerUserId: args.ownerUserId,
        conversationId: args.conversationId,
        resultSetId: resultSet.id,
        position: 1,
      });
      if (!first || !second) {
        return {
          type: 'ANSWER',
          text: 'The saved product list does not contain both items to compare. Please search again.',
        };
      }
      const inputFor = (productId: string, priceType: unknown) => ({
        productId,
        ...(priceType === 'BUSINESS' || priceType === 'RETAIL'
          ? { clientType: priceType }
          : {}),
      });
      return {
        type: 'TOOL',
        name: 'get_product',
        input: inputFor(first.entityId, first.snapshot.priceType),
        followUp: 'COMPARE_PRODUCTS',
        followUpInput: inputFor(second.entityId, second.snapshot.priceType),
      };
    }

    if (
      /cheapest|lowest price|сам(ый|ого) деш|наименьш(ая|ую) цен/.test(
        normalized,
      )
    ) {
      const selected = await this.context.resolveCheapest({
        ownerUserId: args.ownerUserId,
        conversationId: args.conversationId,
        entityType: 'Product',
      });
      if (selected && 'ambiguous' in selected) {
        return {
          type: 'ANSWER',
          text: `There is a price tie at ${selected.price}. Which product should I use?`,
        };
      }
      if (selected) {
        return {
          type: 'TOOL',
          name: 'get_product',
          input: {
            productId: selected.entityId,
            ...(selected.snapshot.priceType
              ? { clientType: selected.snapshot.priceType }
              : {}),
          },
        };
      }
      return {
        type: 'ANSWER',
        text: 'I do not have a previous product result set with comparable prices. Ask for a product search with a retail or business price context first.',
      };
    }

    if (
      /\b(third|3rd|second|2nd|first|1st|last|final)\b|перв(ый|ую|ое|ого|ому|ым|ом)|втор(ой|ую|ое|ого|ому|ым|ом)|трет(ий|ью|ьего|ьему|ьим|ьем)|последн(ий|юю|ее|его|ему|им|ем)/.test(
        normalized,
      )
    ) {
      const entityType = this.explicitReferenceType(normalized);
      const selected = await this.context.resolveOrdinal({
        ownerUserId: args.ownerUserId,
        conversationId: args.conversationId,
        text,
        ...(entityType ? { entityType } : {}),
      });
      if (selected && 'ambiguous' in selected)
        return {
          type: 'ANSWER',
          text: 'I found recent lists of different record types. Please specify whether you mean a product, client, or order.',
        };
      if (!selected)
        return {
          type: 'ANSWER',
          text: 'There is no matching item in the saved list for that record type. Please search again or clarify.',
        };
      if (
        selected.entityType === 'Product' &&
        /inventory|stock|warehouse|склад|остат(ок|ки|ка)|наличи[ея]/.test(
          normalized,
        )
      ) {
        return {
          type: 'TOOL',
          name: 'get_inventory',
          input: { productId: selected.entityId },
        };
      }
      return this.rereadSelected(selected);
    }

    const stockRanking =
      /(?:most|highest|largest)\s+(?:available\s+)?(?:stock|inventory)|(?:stock|inventory)\s+(?:quantity|level).*(?:descending|highest)|in\s+descending\s+order\s+of\s+(?:stock|inventory)|наибольш.{0,18}остат|наибольшим остат|по убыванию остат|максимальн.{0,18}остат/.test(
        normalized,
      );
    const explicitInventoryLookup =
      /(?:inventory|stock|warehouse)\s+(?:for|of)\b|\bproduct\s+(?:inventory|stock)\b|остат(?:ок|ка|ки)\s+(?:на\s+складе|товара)|склад\w*\s+для\s+товар/u.test(
        normalized,
      );
    if (
      !stockRanking &&
      (!/product|item|товар|продукт/.test(normalized) ||
        explicitInventoryLookup) &&
      /inventory|stock|warehouse|склад|остат(ок|ки|ка)|наличи[ея]/.test(
        normalized,
      )
    ) {
      return {
        type: 'TOOL',
        name: 'get_inventory',
        input: {
          search: this.cleanInventorySearch(text),
          ...(/\ball\b|\bcomplete\b|entire|весь|все|всю|полный|полную|сводк/u.test(
            normalized,
          )
            ? { completeResults: true }
            : {}),
        },
      };
    }

    if (
      /order|заказ/.test(normalized) &&
      /this|that|these|those|этот|этого|этом|этим|этой|этими/.test(normalized)
    ) {
      const selectedOrder = await this.context.getSelectedReference(
        args.ownerUserId,
        args.conversationId,
        'Order',
      );
      const uniqueOrder = selectedOrder
        ? null
        : await this.context.resolveUniqueResultEntity({
            ownerUserId: args.ownerUserId,
            conversationId: args.conversationId,
            entityType: 'Order',
          });
      const orderId =
        selectedOrder?.entityId ??
        (uniqueOrder && !('ambiguous' in uniqueOrder)
          ? uniqueOrder.entityId
          : null);
      if (orderId) {
        return {
          type: 'TOOL',
          name: 'get_order',
          input: { orderId },
        };
      }
      if (uniqueOrder && 'ambiguous' in uniqueOrder)
        return {
          type: 'ANSWER',
          text: 'I found more than one recent order. Please identify the order number or choose one from the list.',
        };
    }

    if (/order|orders|history|заказ|истори[яюи]/.test(normalized)) {
      const selectedClient = await this.context.getSelectedReference(
        args.ownerUserId,
        args.conversationId,
        'Client',
      );
      const uniqueClient = selectedClient
        ? null
        : await this.context.resolveUniqueResultEntity({
            ownerUserId: args.ownerUserId,
            conversationId: args.conversationId,
            entityType: 'Client',
          });
      const client =
        selectedClient ??
        (uniqueClient && !('ambiguous' in uniqueClient) ? uniqueClient : null);
      if (
        client &&
        /\b(that|this|their|same)\b|эт(от|ого|ому|им|а)|его|её|их/.test(
          normalized,
        )
      ) {
        return {
          type: 'TOOL',
          name: 'get_client_orders',
          input: { clientId: client.entityId },
        };
      }
      if (
        uniqueClient &&
        'ambiguous' in uniqueClient &&
        /\b(that|this|their|same)\b|эт(от|ого|ому|им|а)|его|её|их/.test(
          normalized,
        )
      ) {
        return {
          type: 'ANSWER',
          text: 'I found multiple clients in the recent results. Please specify which client’s order history you mean.',
        };
      }
      const explicitClient = this.extractClientQuery(text);
      if (explicitClient) {
        return {
          type: 'TOOL',
          name: 'search_clients',
          input: { search: explicitClient },
          followUp: 'CLIENT_ORDERS',
        };
      }
      return {
        type: 'TOOL',
        name: 'search_orders',
        input: { search: this.cleanQuery(text) },
      };
    }

    if (/product|item|товар|продукт/.test(normalized)) {
      const stockSort =
        /(?:most|highest|largest)\s+(?:available\s+)?(?:stock|inventory)|(?:stock|inventory)\s+(?:quantity|level).*(?:descending|highest)|in\s+descending\s+order\s+of\s+(?:stock|inventory)|наибольш.{0,18}остат|наибольшим остат|по убыванию остат|максимальн.{0,18}остат/.test(
          normalized,
        );
      const lowestStockSort =
        /(?:lowest|least|fewest)\s+(?:available\s+)?(?:stock|inventory)|low\s+stock|(?:stock|inventory)\s+(?:quantity|level).*(?:ascending|lowest)|наименьш.{0,18}остат|минимальн.{0,18}остат|низк.{0,12}остат|мало\s+на\s+складе/.test(
          normalized,
        );
      const priceSort =
        /most expensive|highest price|дорог(ие|их|ой|ую|ие)|сам(ые|ых) дорог/.test(
          normalized,
        )
          ? 'desc'
          : /cheapest|lowest price|деш(ёв|ев)ле|сам(ые|ых) деш|минимальн(ая|ую) цен/.test(
                normalized,
              )
            ? 'asc'
            : undefined;
      const wantsPrice =
        Boolean(priceSort) || /price|cost|цен[ауы]|стоимост/.test(normalized);
      const clientType = this.clientType(normalized);
      if (wantsPrice && !clientType) {
        return {
          type: 'ANSWER',
          text: 'Which price context should I use: business or retail?',
        };
      }
      const sortBy =
        stockSort || lowestStockSort
          ? 'stockQuantity'
          : clientType === ClientType.BUSINESS
            ? 'businessPrice'
            : 'retailPrice';
      const count = this.requestedCount(normalized);
      const productSearch = stockSort
        ? this.cleanProductSearch(text)
        : this.cleanQuery(text);
      return {
        type: 'TOOL',
        name: 'search_products',
        input: {
          search: productSearch,
          ...(clientType ? { clientType } : {}),
          ...(/in stock|available|в наличии|есть на складе/.test(normalized)
            ? { inStock: true }
            : {}),
          ...(stockSort || lowestStockSort
            ? { sortBy, sortOrder: lowestStockSort ? 'asc' : 'desc' }
            : priceSort && clientType
              ? { sortBy, sortOrder: priceSort }
              : {}),
          ...(count ? { limit: count } : {}),
        },
      };
    }

    if (/client|customer|клиент|покупател/.test(normalized)) {
      if (/this|that|этот|этого|этому|этим|этой/.test(normalized)) {
        const selectedClient = await this.context.getSelectedReference(
          args.ownerUserId,
          args.conversationId,
          'Client',
        );
        const uniqueClient = selectedClient
          ? null
          : await this.context.resolveUniqueResultEntity({
              ownerUserId: args.ownerUserId,
              conversationId: args.conversationId,
              entityType: 'Client',
            });
        const clientId =
          selectedClient?.entityId ??
          (uniqueClient && !('ambiguous' in uniqueClient)
            ? uniqueClient.entityId
            : null);
        if (clientId) {
          return {
            type: 'TOOL',
            name: 'get_client',
            input: { clientId },
          };
        }
        if (uniqueClient && 'ambiguous' in uniqueClient)
          return {
            type: 'ANSWER',
            text: 'I found multiple clients in the recent results. Please specify which client you mean.',
          };
      }
      const query = this.extractClientQuery(text);
      if (!query)
        return {
          type: 'ANSWER',
          text: 'Please give me a client name or company name to search.',
        };
      return { type: 'TOOL', name: 'search_clients', input: { search: query } };
    }

    if (
      /inventory|stock|warehouse|склад|остат(ок|ки|ка)|наличи[ея]/.test(
        normalized,
      )
    ) {
      return {
        type: 'TOOL',
        name: 'get_inventory',
        input: { search: this.cleanQuery(text) },
      };
    }

    if (/help|помощь|что умеешь|what can you/.test(normalized)) {
      return {
        type: 'ANSWER',
        text: 'I can search products, prices by retail/business context, clients, order history, and current inventory. Draft-order creation is currently disabled.',
      };
    }
    return {
      type: 'ANSWER',
      text: 'I can help with products, clients, order history, or current inventory. What would you like to find?',
    };
  }

  private rereadSelected(selected: ResolvedEntity): AiIntent {
    if (selected.entityType === 'Product') {
      const priceType = selected.snapshot.priceType;
      return {
        type: 'TOOL',
        name: 'get_product',
        input: {
          productId: selected.entityId,
          ...(priceType ? { clientType: priceType } : {}),
        },
      };
    }
    if (selected.entityType === 'Client') {
      return {
        type: 'TOOL',
        name: 'get_client',
        input: { clientId: selected.entityId },
      };
    }
    if (selected.entityType === 'Order') {
      return {
        type: 'TOOL',
        name: 'get_order',
        input: { orderId: selected.entityId },
      };
    }
    return {
      type: 'ANSWER',
      text: 'I resolved the item from the previous list.',
      entity: selected.snapshot,
    };
  }

  private explicitReferenceType(text: string): string | undefined {
    if (/\b(products?|items?)\b|товар|продукт/.test(text)) return 'Product';
    if (/\b(clients?|customers?)\b|клиент|покупател/.test(text))
      return 'Client';
    if (/\borders?\b|заказ/.test(text)) return 'Order';
    return undefined;
  }

  private isOrderWrite(text: string) {
    return /create|place|make|prepare|add .*order|draft order|создай|создать|оформи|оформить|добавь .*заказ|заказ.*(создать|оформить)/.test(
      text,
    );
  }

  private extractDraftClient(text: string) {
    const match = text.match(
      /(?:заказывает|заказывал[аи]?|orders?\s+(?:from|for|by))\s+([\p{L}\p{N}][\p{L}\p{N}\s&'.-]{0,60})/iu,
    );
    return match?.[1]?.replace(/\s+(?:и|and)\s+.*$/iu, '').trim() || '';
  }

  private clientType(text: string): ClientType | undefined {
    if (/business|wholesale|оптов|бизнес/.test(text))
      return ClientType.BUSINESS;
    if (/retail|рознич/.test(text)) return ClientType.RETAIL;
    return undefined;
  }

  private extractClientQuery(text: string) {
    const normalized = text.replace(/[?!.]+$/g, '').trim();
    const patterns = [
      /(?:client|customer)\s+(?:named|called|with\s+(?:the\s+)?name)\s+([\p{L}\p{N}][\p{L}\p{N}\s&'-]{0,60})/iu,
      /клиент(?:а|у|е)?\s+(?:с\s+названи(?:ем|ем\s+компании)|по\s+имени|по\s+названию)\s+[«"']?([\p{L}\p{N}][\p{L}\p{N}\s&'-]{0,60})/iu,
      /(?:for|of|by)\s+(?:the\s+)?(?:client|customer)?\s*([\p{L}\p{N}][\p{L}\p{N}\s&'-]{0,80})/iu,
      /клиент(?:а|у|е)?\s+([\p{L}\p{N}][\p{L}\p{N}\s&'-]{0,80})/iu,
    ];
    for (const pattern of patterns) {
      const match = normalized.match(pattern);
      if (match?.[1]) {
        return match[1]
          .replace(
            /\s+(?:from|since|between|с|за период|между)\s+\d{4}-\d{2}-\d{2}.*$/iu,
            '',
          )
          .replace(
            /\s+(?:и|and)\s+(?:покажи|show|list|display|истори[яюи]).*$/iu,
            '',
          )
          .replace(/\b(orders?|history|Заказ(?:ы|ов)?|истори[яюи])\b.*$/iu, '')
          .trim()
          .slice(0, 100);
      }
    }
    return '';
  }

  private extractClientOrderQuery(text: string) {
    const patterns = [
      /(?:what|which)\s+(?:orders?|order\s+history)\s+(?:did\s+)?([\p{L}\p{N}][\p{L}\p{N}\s&'.-]{0,60}?)\s+(?:make|place|order)/iu,
      /(?:orders?|order\s+history)\s+(?:made|placed|ordered|from|for|by)\s+(?:the\s+)?(?:client\s+)?([\p{L}\p{N}][\p{L}\p{N}\s&'.-]{0,60})/iu,
      /(?:заказ(?:ы|ов)?|истори[яюи])\s+(?:клиент(?:а|ом)?\s+)?(?:(?:сделал[аи]?|разместил[аи]?|оформил[аи]?|у|от|для)\s+)?([\p{L}\p{N}][\p{L}\p{N}\s&'.-]{0,60})/iu,
    ];
    for (const pattern of patterns) {
      const match = text.trim().match(pattern);
      if (match?.[1]) {
        return match[1]
          .replace(/\s+(?:and|и)\s+(?:show|list|покажи|выведи).*$/iu, '')
          .replace(/\s+(?:please|пожалуйста).*$/iu, '')
          .trim()
          .replace(/[?!.]+$/u, '');
      }
    }
    return '';
  }

  private extractClientUsualProductsQuery(text: string) {
    const patterns = [
      /(?:what|which)\s+(?:items?|products?)\s+(?:does|do)\s+(.+?)\s+(?:(?:usually|most frequently|most often)\s+)?(?:order|buy|purchase)/iu,
      /(?:какие|что)\s+(?:позиции|товары)\s+(?:чаще всего|наиболее часто)\s+(?:заказывает|покупает)\s+(?:клиент\s+)?([\p{L}\p{N}][\p{L}\p{N}\s&'.-]{0,60})/iu,
      /(?:какие|что)\s+(?:позиции|товары)\s+(?:обычно\s+)?(?:заказывает|покупает)\s+(?:клиент\s+)?([\p{L}\p{N}][\p{L}\p{N}\s&'.-]{0,60})/iu,
      /(?:какие|что)\s+(?:позиции|товары)\s+([\p{L}\p{N}][\p{L}\p{N}\s&'.-]{0,60}?)\s+(?:обычно\s+)?(?:заказывает|покупает)/iu,
      /что\s+обычно\s+(?:заказывает|покупает)\s+(?:клиент\s+)?([\p{L}\p{N}][\p{L}\p{N}\s&'.-]{0,60})/iu,
    ];
    for (const pattern of patterns) {
      const match = text.trim().match(pattern);
      if (match?.[1]) {
        return match[1]
          .replace(
            /\s+(?:from|since|between|с|за период|между)\s+\d{4}-\d{2}-\d{2}.*$/iu,
            '',
          )
          .replace(/[?!.]+$/u, '')
          .replace(/\s+(?:please|пожалуйста)$/iu, '')
          .trim();
      }
    }
    return '';
  }

  private extractDateRange(text: string): Record<string, string> {
    const dates = text.match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? [];
    if (dates.length >= 2 && dates[0]! <= dates[1]!) {
      return {
        dateFrom: `${dates[0]}T00:00:00.000Z`,
        dateTo: `${dates[1]}T23:59:59.999Z`,
      };
    }
    if (dates.length === 1 && /since|from|после|с\s+\d{4}/i.test(text)) {
      return { dateFrom: `${dates[0]}T00:00:00.000Z` };
    }
    return {};
  }

  private requestedCount(text: string) {
    const match = text.match(
      /(?:top\s*)?(\d{1,2})\s*(?:products?|items?|товар(?:а|ов)?)/i,
    );
    if (!match) {
      if (/\b(five|пять)\b/.test(text)) return 5;
      return undefined;
    }
    const count = Number(match[1]);
    return count >= 1 && count <= 20 ? count : undefined;
  }

  private cleanQuery(text: string) {
    return text
      .replace(
        /\b(show|find|search|list|give me|what are|what is|please|product|products|item|items|client|customer|order|orders|history|stock|inventory|warehouse|in stock|available)\b/gi,
        ' ',
      )
      .replace(
        /(покажи|найди|поиск|список|товары?|продукты?|клиенты?|заказы?|истори[яюи]|склад|остатки|наличие|самых|самые|дорогие|дорогих|оптовый|оптовые|оптовых|для)/gi,
        ' ',
      )
      .replace(/[?!.]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 100);
  }

  private cleanProductSearch(text: string) {
    return this.cleanQuery(
      text
        .replace(
          /\b(?:top|most|highest|largest|greatest|available|stock|inventory|quantity|descending|order|each|name|sku|price|show|find|list|products?|with|and|in|for|business|retail|wholesale)\b/gi,
          ' ',
        )
        .replace(/\b\d+\b/g, ' ')
        .replace(
          /(покажи|найди|список|товар(?:а|ов)?|с|и|в|наибольш(?:им|ий|его|ую)|максимальн(?:ым|ый|ого)|остат(?:ком|ок|ка|ки|ков)|складе|для|каждого|укажи|название|артикул|цену|цена|количество|наличии|отсортируй|убыванию|по|товаров)/giu,
          ' ',
        )
        .replace(
          /(?:in\s+)?descending\s+order\s+of\s+(?:stock|inventory)/gi,
          ' ',
        )
        .replace(/[.,!?;:()[\]{}]+/g, ' '),
    );
  }

  private cleanInventorySearch(text: string) {
    return text
      .replace(
        /\b(show|find|search|list|current|inventory|stock|warehouse|quantity|available|for|the|product|item)\b/giu,
        ' ',
      )
      .replace(
        /(покажи|найди|поиск|список|остат(?:ок|ка|ки|ков)?|склад(?:е|а)?|наличи[ея]|товар(?:а|ы|ов)?|продукт(?:а|ы|ов)?|для|на|в)/giu,
        ' ',
      )
      .replace(/[?!.]+$/u, '')
      .replace(/\s+/gu, ' ')
      .trim()
      .slice(0, 100);
  }
}
