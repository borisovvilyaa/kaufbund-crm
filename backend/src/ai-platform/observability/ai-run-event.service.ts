import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';

@Injectable()
export class AiRunEventService {
  constructor(private readonly prisma: PrismaService) {}

  async append(runId: string, eventType: string, safePayload: unknown) {
    return this.prisma.$transaction(async (tx) => {
      const run = await tx.aiV2Run.update({
        where: { id: runId },
        data: { nextEventSequence: { increment: 1 } },
        select: { nextEventSequence: true },
      });
      const sequence = run.nextEventSequence - 1;
      return tx.aiV2RunEvent.create({
        data: {
          runId,
          sequence,
          eventType,
          safePayload: safePayload as object,
        },
      });
    });
  }
}
