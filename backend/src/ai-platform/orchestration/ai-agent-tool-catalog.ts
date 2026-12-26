import type { AiAgentTool } from '../providers/ai-agent-provider.interface.js';
import { AiPlatformAvailabilityService } from '../ai-platform-availability.service.js';
import { AiToolRegistryService } from '../tools/ai-tool-registry.service.js';
import type { AiJsonSchema } from '../tools/ai-tool.types.js';
import { AiRuntimeSettingsService } from '../admin/ai-runtime-settings.service.js';
import { CRM_REFERENCE_FIELDS, REFERENCE_INPUTS, TOOL_DESCRIPTIONS } from './ai-agent-tool-metadata.js';

type RuntimeSettings = Awaited<ReturnType<AiRuntimeSettingsService['get']>>;

export class AiAgentToolCatalog {
  constructor(
    private readonly registry: AiToolRegistryService,
    private readonly availability: AiPlatformAvailabilityService,
  ) {}

  async build(grants: string[], settings?: RuntimeSettings) {
    const handlers = await this.registry.enabledHandlers();
    const result: Array<{ tool: AiAgentTool; risk: string; childSafe: boolean }> = [];
    for (const { definition, handler } of handlers) {
      if (settings?.confirmationPolicy === 'writes_disabled' && (definition.risk === 'WRITE' || definition.name === 'prepare_draft_order')) continue;
      const description = handler.description ?? TOOL_DESCRIPTIONS[definition.name];
      if (!description) continue;
      if (
        definition.risk !== 'READ' &&
        !(definition.risk === 'STATE' && handler.executionMode === 'CONVERSATION_STATE') &&
        ((definition.name !== 'prepare_draft_order' && !(definition.risk === 'WRITE' && ['DIRECT_WRITE', 'CONFIRMED_WRITE'].includes(handler.executionMode ?? ''))) || !this.availability.gateBEnabled())
      ) continue;
      const required = new Set<string>([
        ...definition.permissions.map(({ permission }) => permission.code),
        ...handler.requiredPermissions,
      ]);
      if ([...required].some((permission) => !grants.includes(permission))) continue;
      const schema = AiAgentToolCatalog.modelSchema(definition.name, handler.inputSchema, new Set(grants));
      result.push({
        tool: { type: 'function', name: definition.name, description, parameters: schema, strict: true },
        risk: definition.risk,
        childSafe: (definition.name !== 'read_attachment' && definition.risk === 'READ') || (definition.name === 'working_objects' && handler.executionMode === 'CONVERSATION_STATE'),
      });
    }
    return result;
  }

  static modelSchema(name: string, source: AiJsonSchema, grants: Set<string>) {
    const schema = JSON.parse(JSON.stringify(source)) as Record<string, unknown>;
    if (name.startsWith('crm_')) AiAgentToolCatalog.mapCrmSchemaReferences(schema);
    const properties = schema.properties as Record<string, Record<string, unknown>> | undefined;
    if (properties) {
      const conditional: Record<string, string[]> = {
        search_products: ['clientType', 'retailPrice', 'businessPrice', 'inStock', 'stockQuantity'],
        get_product: ['clientType'],
      };
      for (const [field, permission] of Object.entries({
        clientType: 'pricing.read', retailPrice: 'pricing.read', businessPrice: 'pricing.read',
        inStock: 'inventory.read', stockQuantity: 'inventory.read',
      })) {
        if (conditional[name]?.includes(field) && !grants.has(permission)) delete properties[field];
      }
      if (name === 'search_products') {
        if (!grants.has('inventory.read')) delete properties.aggregateStockAtMost;
        const sort = properties.sortBy;
        if (sort && Array.isArray(sort.enum)) {
          sort.enum = sort.enum.filter((value) => {
            if (value === 'retailPrice' || value === 'businessPrice') return grants.has('pricing.read');
            if (value === 'stockQuantity') return grants.has('inventory.read');
            return true;
          });
        }
      }
      if (name === 'search_orders' && !grants.has('clients.read')) delete properties.clientId;
      if (name === 'get_inventory' && !grants.has('products.read')) delete properties.productId;
      // Draft proposals may only refer to entities already resolved in this
      // owner's conversation. Never ask the model to supply business UUIDs.
      if (name === 'prepare_draft_order') {
        const clientId = properties.clientId;
        if (clientId) {
          delete properties.clientId;
          properties.clientRef = {
            type: 'string', minLength: 1, maxLength: 80,
            description: 'Opaque Client reference from an earlier client search; do not invent.',
          };
          const required = Array.isArray(schema.required) ? schema.required as string[] : [];
          schema.required = required.map((field) => field === 'clientId' ? 'clientRef' : field);
        }
        const itemSchema = properties.items?.items as Record<string, unknown> | undefined;
        const itemProperties = itemSchema?.properties as Record<string, Record<string, unknown>> | undefined;
        if (itemSchema && itemProperties?.productId) {
          delete itemProperties.productId;
          itemProperties.productRef = {
            type: 'string', minLength: 1, maxLength: 80,
            description: 'Opaque Product reference from an earlier product search; do not invent.',
          };
          const required = Array.isArray(itemSchema.required) ? itemSchema.required as string[] : [];
          itemSchema.required = required.map((field) => field === 'productId' ? 'productRef' : field);
        }
      }
      const referenceFields = REFERENCE_INPUTS[name] ?? {};
      for (const [key, entityType] of Object.entries(referenceFields)) {
        const original = ({ Product: 'productId', Client: name === 'search_orders' || name === 'get_client_orders' ? 'clientId' : 'clientId', Order: 'orderId' } as const)[entityType];
        if (!(original in properties)) continue;
        const originalSchema = properties[original];
        delete properties[original];
        properties[key] = { type: 'string', minLength: 1, maxLength: 80, description: `Opaque ${entityType} reference returned by an earlier tool; do not invent.` };
        const required = Array.isArray(schema.required) ? schema.required as string[] : [];
        if (required.includes(original)) schema.required = required.map((field) => field === original ? key : field);
        void originalSchema;
      }
      const transform = (node: Record<string, unknown>) => {
        const props = node.properties as Record<string, Record<string, unknown>> | undefined;
        if (props) {
          const required = Array.isArray(node.required) ? node.required as string[] : [];
          for (const [key, value] of Object.entries(props)) {
            transform(value);
            if (!required.includes(key) && typeof value.type === 'string') {
              value.type = [value.type, 'null'];
              if (Array.isArray(value.enum) && !value.enum.includes(null)) value.enum = [...value.enum, null];
            }
          }
          node.required = Object.keys(props);
          node.additionalProperties = false;
        }
        const items = node.items as Record<string, unknown> | undefined;
        if (items) transform(items);
      };
      transform(schema);
    }
    return schema;
  }

  private static mapCrmSchemaReferences(node: Record<string, unknown>) {
    const properties = node.properties as Record<string, Record<string, unknown>> | undefined;
    if (properties) {
      for (const [field, entityType] of Object.entries(CRM_REFERENCE_FIELDS)) {
        const original = properties[field];
        if (!original) continue;
        const reference = field.replace(/Id$/, 'Ref');
        properties[reference] = {
          type: 'string', minLength: 1, maxLength: 80,
          description: `Opaque ${entityType} reference returned by an earlier tool.`,
        };
        delete properties[field];
        if (Array.isArray(node.required)) node.required = node.required.map((entry) => entry === field ? reference : entry);
      }
      for (const value of Object.values(properties)) AiAgentToolCatalog.mapCrmSchemaReferences(value);
    }
    if (node.items && typeof node.items === 'object') AiAgentToolCatalog.mapCrmSchemaReferences(node.items as Record<string, unknown>);
  }

}
