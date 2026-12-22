import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PERMISSIONS } from '../../common/constants/permissions.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { AiToolHandler, AiToolOutput } from './ai-tool.types.js';

const TTL_MS = 30 * 24 * 60 * 60 * 1000;

@Injectable()
export class AiWorkingObjectsService {
  constructor(private readonly prisma: PrismaService) {}

  handler(): AiToolHandler {
    return {
      key: 'working_objects',
      description: 'List by an optional key fragment or object type, read current or historical versions, or write private conversation working objects for plans, constraints, ordered selections and proposals. Write with expectedVersion 0 to create, or the current version to replace. valueJson must be a JSON object. Use type, title, status, constraints, dependencies and verified facts to track unfinished objectives; use opaque entity references, never credentials. This does not change CRM business records.',
      executionMode: 'CONVERSATION_STATE',
      requiredPermissions: [PERMISSIONS.AI_USE],
      inputSchema: {
        type: 'object',
        required: ['action'],
        additionalProperties: false,
        properties: {
          action: { type: 'string', enum: ['list', 'read', 'write'] },
          key: { type: 'string', minLength: 1, maxLength: 64 },
          version: { type: 'integer', minimum: 1 },
          keyContains: { type: 'string', minLength: 1, maxLength: 64 },
          objectType: { type: 'string', minLength: 1, maxLength: 60 },
          expectedVersion: { type: 'integer', minimum: 0 },
          valueJson: { type: 'string', minLength: 2, maxLength: 4096 },
        },
      },
      validate: (value) => {
        const input = value as Record<string, unknown>;
        if (input.action !== 'list' && (typeof input.key !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(input.key))) {
          throw new BadRequestException('Invalid working object key');
        }
        if (input.action === 'list') {
          return { action: 'list',
            ...(typeof input.keyContains === 'string' ? { keyContains: input.keyContains } : {}),
            ...(typeof input.objectType === 'string' ? { objectType: input.objectType } : {}),
          };
        }
        if (input.action !== 'write') return {
          action: input.action, ...(input.key ? { key: input.key } : {}),
          ...(input.action === 'read' && Number.isSafeInteger(input.version) ? { version: input.version } : {}),
        };
        if (typeof input.valueJson !== 'string' || !Number.isSafeInteger(input.expectedVersion)) {
          throw new BadRequestException('A JSON object and expected version are required');
        }
        let decoded: unknown;
        try {
          decoded = JSON.parse(input.valueJson);
        } catch {
          throw new BadRequestException('Invalid working object JSON');
        }
        if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded) ||
            Buffer.byteLength(input.valueJson, 'utf8') > 4096) {
          throw new BadRequestException('Working object must be a JSON object of at most 4096 bytes');
        }
        return { action: input.action, key: input.key, expectedVersion: input.expectedVersion, valueJson: JSON.stringify(decoded) };
      },
      execute: async (input, ownerUserId, grants, execution) => {
        if (!execution) throw new NotFoundException('Working object scope unavailable');
        const run = await this.prisma.aiV2Run.findFirst({
          where: { id: execution.runId, actorUserId: ownerUserId, conversation: { ownerUserId, deletedAt: null } },
          select: { conversationId: true, conversation: { select: { expiresAt: true } } },
        });
        if (!run) throw new NotFoundException('Working object scope unavailable');
        const now = new Date();
        const scope = { conversationId: run.conversationId, expiresAt: { gt: now } };
        const allowed = (permissions: Prisma.JsonValue) =>
          Array.isArray(permissions) && permissions.every((permission) => grants.some((grant) => grant === permission));
        const result = (items: Record<string, unknown>[], summary: string): AiToolOutput => ({ kind: 'help', items, summary });
        if (input.action === 'list') {
          const rows = await this.prisma.aiV2WorkingObject.findMany({
            where: { ...scope,
              ...(typeof input.keyContains === 'string' ? { key: { contains: input.keyContains } } : {}),
              ...(typeof input.objectType === 'string' ? { value: { path: ['type'], equals: input.objectType } } : {}),
            }, orderBy: [{ updatedAt: 'desc' }, { key: 'asc' }], take: 21,
            select: { key: true, version: true, permissions: true, value: true },
          });
          return result(rows.slice(0, 20).filter((row) => allowed(row.permissions)).map(({ key, version, value }) => {
            const metadata = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
            return {
              key, version, ...(typeof metadata.type === 'string' ? { objectType: metadata.type.slice(0, 60) } : {}),
              ...(typeof metadata.title === 'string' ? { title: metadata.title.slice(0, 120) } : {}),
              ...(typeof metadata.status === 'string' ? { objectStatus: metadata.status.slice(0, 40) } : {}),
            };
          }),
            rows.length > 20 ? 'Latest 20 working objects only.' : 'Working objects in this conversation.');
        }
        const key = String(input.key);
        const row = await this.prisma.aiV2WorkingObject.findFirst({ where: { ...scope, key } });
        if (row && !allowed(row.permissions)) return result([{ code: 'UNAVAILABLE' }], 'Working object unavailable.');
        if (input.action === 'read') {
          const history = Array.isArray(row?.history) ? row.history : [];
          const snapshot = row && (input.version === undefined || input.version === row.version)
            ? row
            : history.find((entry): entry is Prisma.JsonObject =>
              Boolean(entry && typeof entry === 'object' && !Array.isArray(entry) && entry.version === input.version));
          return snapshot && allowed(snapshot.permissions ?? null)
            ? result([{ key, version: snapshot.version, valueJson: JSON.stringify(snapshot.value) }], 'Working object loaded.')
            : result([{ code: 'NOT_FOUND' }], 'Working object not found.');
        }
        const outcome = (version: number) => result([{ key, version }], 'Working object saved.');
        if (row?.lastExecutionId === execution.executionId) return outcome(row.version);
        const conflict = () => result([{ key, code: 'VERSION_CONFLICT' }], 'Read the object and retry with its current version.');
        const expected = Number(input.expectedVersion);
        if ((row?.version ?? 0) !== expected) return conflict();
        const expiresAt = new Date(Math.min(run.conversation.expiresAt?.getTime() ?? Infinity, now.getTime() + TTL_MS));
        if (expiresAt <= now) return result([{ code: 'UNAVAILABLE' }], 'Conversation expired.');
        const data = {
          value: JSON.parse(String(input.valueJson)) as Prisma.InputJsonValue,
          permissions: [...new Set(grants)].sort(),
          lastExecutionId: execution.executionId,
          expiresAt,
        };
        if (!row) {
          try {
            await this.prisma.aiV2WorkingObject.create({ data: { conversationId: run.conversationId, key, version: 1, ...data } });
            return outcome(1);
          } catch (error) {
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return conflict();
            throw error;
          }
        }
        const history = Array.isArray(row.history) ? row.history.slice(-9) : [];
        const updated = await this.prisma.aiV2WorkingObject.updateMany({
          where: { ...scope, key, version: expected },
          data: { ...data, version: { increment: 1 }, history: [...history, { version: row.version, value: row.value, permissions: row.permissions }] as Prisma.InputJsonArray },
        });
        return updated.count ? outcome(expected + 1) : conflict();
      },
    };
  }
}
