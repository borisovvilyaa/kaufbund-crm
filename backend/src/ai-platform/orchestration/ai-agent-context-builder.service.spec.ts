import { describe, expect, it, vi } from 'vitest';
import { AiAgentContextBuilderService, bindPrivateContacts } from './ai-agent-context-builder.service.js';

function makeService(summary: string | null) {
  const prisma = {
    aiV2Conversation: {
      findFirst: vi.fn().mockResolvedValue({
        id: 'conversation-1',
        context: { activeResultSetIds: [], summary },
      }),
    },
    aiV2Message: {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue({ content: { text: 'continue' } }),
    },
    aiV2ResultSet: { findMany: vi.fn().mockResolvedValue([]) },
    aiV2Approval: { findMany: vi.fn().mockResolvedValue([]) },
  };
  return { service: new AiAgentContextBuilderService(prisma as never), prisma };
}

describe('AiAgentContextBuilderService provider memory', () => {
  it('serializes only the entity-type hint and never the persisted result-set UUID', async () => {
    const internalId = '51000000-0000-4000-8000-000000000001';
    const { service } = makeService(JSON.stringify({ latestResultSetId: internalId, latestEntityType: 'Product' }));
    const context = await service.build('owner-1', 'conversation-1', 'message-1', ['products.read']);
    expect(context.memory).toEqual([
      { entityType: 'ConversationSummary', querySummary: 'Most recent result set contains Product entities.', items: [] },
    ]);
    expect(JSON.stringify(context.memory)).not.toContain(internalId);
  });

  it('discards stored context after a read grant is revoked or memory is turned off', async () => {
    const { service, prisma } = makeService(JSON.stringify({ latestEntityType: 'Product' }));
    expect((await service.build('owner-1', 'conversation-1', 'message-1', [])).memory).toEqual([]);
    prisma.aiV2Message.findMany.mockClear();
    const context = await service.build('owner-1', 'conversation-1', 'message-1', ['products.read'], {
      historyMessages: 0, memoryResultSets: 0, memoryItems: 8,
    });
    expect(context).toEqual({ currentText: 'continue', messages: [], memory: [] });
    expect(prisma.aiV2Message.findMany).not.toHaveBeenCalled();
  });

  it('binds only exact current-turn references to matching contact fields without exposing contact text', async () => {
    const { service, prisma } = makeService(null);
    const email = 'contact@example.invalid';
    const phone = '+1 (415) 555-0101';
    prisma.aiV2Message.findFirst.mockResolvedValue({ content: { text: `Add customer with ${email}, phone ${phone}` } });
    const context = await service.build('owner-1', 'conversation-1', 'message-1', []);
    expect(context.currentText).not.toContain(email);
    expect(context.currentText).not.toContain(phone);
    const emailRef = context.currentText.match(/private_email_[a-f0-9]{24}/)?.[0];
    const phoneRef = context.currentText.match(/private_phone_[a-f0-9]{24}/)?.[0];
    const input = { items: [{ email: emailRef, phone: phoneRef }] };
    expect(bindPrivateContacts('crm_create_clients', input, context.privateContacts)).toEqual({ items: [{ email, phone }] });
    expect(() => bindPrivateContacts('crm_update_staff', input)).toThrow('current message');
    expect(() => bindPrivateContacts('crm_create_clients', { items: [{ email: phoneRef }] }, context.privateContacts)).toThrow('current message');
    expect(bindPrivateContacts('crm_update_orders', input, context.privateContacts)).toEqual(input);
  });

  it('omits unsupported or malformed summaries from provider memory', async () => {
    for (const summary of [
      JSON.stringify({ latestResultSetId: 'internal-id', latestEntityType: 'Unknown' }),
      'legacy free-form summary with internal ids',
    ]) {
      const { service } = makeService(summary);
      const context = await service.build('owner-1', 'conversation-1', 'message-1', []);
      expect(context.memory).toEqual([]);
    }
  });

  it('sends only allowlisted product facts and a server-issued reference from persisted context', async () => {
    const resultSetId = '51000000-0000-4000-8000-000000000001';
    const sourceProductId = '52000000-0000-4000-8000-000000000001';
    const entityReferenceId = '53000000-0000-4000-8000-000000000001';
    const prisma = {
      aiV2Conversation: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'conversation-1',
          context: { activeResultSetIds: [resultSetId], activeEntityReferenceIds: [], summary: null },
        }),
      },
      aiV2Message: {
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn().mockResolvedValue({ content: { text: 'Find Synthetic Filter 20g' } }),
      },
      aiV2ResultSet: {
        findMany: vi.fn().mockResolvedValue([{
          id: resultSetId,
          entityType: 'Product',
          querySummary: 'Synthetic catalog search',
          items: [{
            id: entityReferenceId,
            position: 0,
            safeSnapshot: {
              id: sourceProductId,
              name: 'Synthetic Filter 20g',
              sku: 'SYN-FILTER-20',
              brand: 'Synthetic Brand',
              currency: 'USD',
              price: 4,
              priceType: 'retail',
              quantity: 3,
              email: 'private-contact@example.invalid',
              phone: '+1 555 010 0100',
              notes: 'private internal notes',
            },
          }],
        }]),
      },
      aiV2Approval: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const service = new AiAgentContextBuilderService(prisma as never);
    const context = await service.build(
      'owner-1',
      'conversation-1',
      'message-1',
      ['products.read', 'pricing.read', 'inventory.read'],
    );

    expect(context.memory).toEqual([{
      entityType: 'Product',
      querySummary: 'Synthetic catalog search',
      items: [{
        entityRef: entityReferenceId,
        position: 1,
        name: 'Synthetic Filter 20g',
        sku: 'SYN-FILTER-20',
        brand: 'Synthetic Brand',
      }],
    }]);
    const serialized = JSON.stringify({ text: context.currentText, memory: context.memory });
    for (const excluded of [resultSetId, sourceProductId, 'private-contact@example.invalid', '+1 555 010 0100', 'private internal notes']) {
      expect(serialized).not.toContain(excluded);
    }
  });
});
