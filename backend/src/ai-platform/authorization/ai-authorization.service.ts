import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuthService } from '../../auth/auth.service.js';
import {
  ALL_PERMISSION_CODES,
  PERMISSIONS,
  type PermissionCode,
} from '../../common/constants/permissions.js';

export class AiHistoryPermissionException extends ForbiddenException {
  constructor() { super('Conversation requires a revoked permission'); }
}

@Injectable()
export class AiAuthorizationService {
  constructor(private readonly auth: AuthService, private readonly prisma: PrismaService) {}

  async recordRunPermissions(runId: string, grants: readonly string[]) {
    const encoded = JSON.stringify(grants);
    // Parallel tools may see different grants. Keep their union in one row update.
    // NULL belongs to a legacy run whose earliest grants cannot be reconstructed.
    await this.prisma.$executeRaw`
      UPDATE "AiV2Run" r
      SET "historyPermissions" = (
        SELECT jsonb_agg(DISTINCT value)
        FROM jsonb_array_elements(r."historyPermissions" || ${encoded}::jsonb) AS grants(value)
      )
      WHERE r.id = ${runId}::uuid AND r."historyPermissions" IS NOT NULL
        AND NOT (r."historyPermissions" @> ${encoded}::jsonb)
    `;
  }

  async assertPermissions(userId: string, required: PermissionCode[] = [], conversationId?: string, runId?: string) {
    const grants = await this.auth.getExplicitEffectivePermissionsById(userId);
    const all = new Set<PermissionCode>([PERMISSIONS.AI_USE, ...required]);
    if ([...all].some((permission) => !grants.includes(permission))) {
      throw new ForbiddenException('AI permission denied');
    }
    if (conversationId && !ALL_PERMISSION_CODES.every(code => grants.includes(code))) {
      // Replies may contain optional fields or quote any result used as context.
      // Legacy runs with outputs have no trustworthy historical permission set.
      const blocked = await this.prisma.$queryRaw<{ id: string }[]>`
        SELECT r.id FROM "AiV2Run" r
        JOIN "AiV2Conversation" c ON c.id = r."conversationId"
        WHERE c.id = ${conversationId}::uuid AND c."ownerUserId" = ${userId}::uuid
          ${runId ? Prisma.sql`AND r.id = ${runId}::uuid` : Prisma.empty}
          AND (
            (r."historyPermissions" IS NOT NULL AND NOT (r."historyPermissions" <@ ${JSON.stringify(grants)}::jsonb))
            OR (r."historyPermissions" IS NULL AND (
              EXISTS (SELECT 1 FROM "AiV2Message" m WHERE m."runId" = r.id AND m.role = 'ASSISTANT')
              OR EXISTS (SELECT 1 FROM "AiV2ToolExecution" e WHERE e."runId" = r.id)
              OR EXISTS (SELECT 1 FROM "AiV2RunEvent" ev WHERE ev."runId" = r.id AND ev."eventType" <> 'run.accepted')
            ))
          ) LIMIT 1
      `;
      if (blocked.length) throw new AiHistoryPermissionException();
    }
    return grants;
  }
}
