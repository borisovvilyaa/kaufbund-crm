import { BadRequestException } from '@nestjs/common';
import { AiContextService } from '../context/ai-context.service.js';
import { CRM_REFERENCE_FIELDS, REFERENCE_INPUTS } from './ai-agent-tool-metadata.js';

export class AiAgentCrmReferenceResolver {
  constructor(
    private readonly context: AiContextService,
  ) {}

  private async resolveCrmReferences(value: unknown, ownerUserId: string, conversationId: string): Promise<unknown> {
    if (Array.isArray(value)) return Promise.all(value.map((item) => this.resolveCrmReferences(item, ownerUserId, conversationId)));
    if (!value || typeof value !== 'object') return value;
    const entries = await Promise.all(Object.entries(value).map(async ([field, payload]) => {
      const idField = field.replace(/Ref$/, 'Id');
      const entityType = CRM_REFERENCE_FIELDS[idField];
      if (!field.endsWith('Ref') || !entityType) {
        if (Object.hasOwn(CRM_REFERENCE_FIELDS, field) && payload !== null) throw new BadRequestException('Use an opaque entity reference');
        return [field, await this.resolveCrmReferences(payload, ownerUserId, conversationId)] as const;
      }
      if (payload === null) return [idField, null] as const;
      if (typeof payload !== 'string') throw new BadRequestException('Entity reference must be a string');
      const id = await this.context.resolveAgentReference({ ownerUserId, conversationId, entityType, reference: payload });
      if (!id) throw new BadRequestException('Entity reference is stale or unavailable; search again or clarify');
      return [idField, id] as const;
    }));
    return Object.fromEntries(entries);
  }

  async resolve(name: string, value: Record<string, unknown>, ownerUserId: string, conversationId: string) {
    const result = name.startsWith('crm_') ? await this.resolveCrmReferences(value, ownerUserId, conversationId) as Record<string, unknown> : { ...value };
    for (const [key, entry] of Object.entries(result)) if (entry === null) delete result[key];
    if (name === 'prepare_draft_order') {
      const resolve = async (field: string, entityType: 'Client' | 'Product') => {
        const reference = result[field];
        if (typeof reference !== 'string') throw new BadRequestException('Entity reference must be a string');
        const entityId = await this.context.resolveAgentReference({ ownerUserId, conversationId, entityType, reference });
        if (!entityId) throw new BadRequestException('Entity reference is stale or unavailable; search again or clarify');
        return entityId;
      };
      result.clientId = await resolve('clientRef', 'Client');
      delete result.clientRef;
      if (!Array.isArray(result.items)) throw new BadRequestException('Draft-order items must be an array');
      result.items = await Promise.all(result.items.map(async (value) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException('Draft-order line must be an object');
        const line = { ...(value as Record<string, unknown>) };
        if (typeof line.productRef !== 'string') throw new BadRequestException('Product reference must be a string');
        const entityId = await this.context.resolveAgentReference({ ownerUserId, conversationId, entityType: 'Product', reference: line.productRef });
        if (!entityId) throw new BadRequestException('Product reference is stale or unavailable; search again or clarify');
        delete line.productRef;
        line.productId = entityId;
        return line;
      }));
      return result;
    }
    const referenceInputs: Record<string, 'Product' | 'Client' | 'Order'> = REFERENCE_INPUTS[name] ?? {};
    for (const [refField, entityType] of Object.entries(referenceInputs)) {
      const reference = result[refField];
      if (reference === undefined) continue;
      if (typeof reference !== 'string') throw new BadRequestException('Entity reference must be a string');
      const entityId = await this.context.resolveAgentReference({ ownerUserId, conversationId, entityType, reference });
      if (!entityId) throw new BadRequestException('Entity reference is stale or unavailable; search again or clarify');
      const idField = entityType === 'Product' ? 'productId' : entityType === 'Client' ? 'clientId' : 'orderId';
      delete result[refField];
      result[idField] = entityId;
    }
    return result;
  }

}
