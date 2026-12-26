import { readAttachment } from './ai-read-attachment.js';
import { Injectable, NotFoundException, OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AiBusinessToolsService } from './ai-business-tools.service.js';
import { AiCrmToolsService } from './ai-crm-tools.service.js';
import { AiWorkingObjectsService } from './ai-working-objects.service.js';
import { AiCommercialProposalService } from './ai-commercial-proposal.service.js';
import type { AiToolHandler } from './ai-tool.types.js';

@Injectable()
export class AiToolRegistryService implements OnModuleInit {
  private readonly handlers = new Map<string, AiToolHandler>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly businessTools: AiBusinessToolsService,
    @Optional() private readonly workingObjects?: AiWorkingObjectsService,
    @Optional() private readonly crm?: AiCrmToolsService,
    @Optional() private readonly proposals?: AiCommercialProposalService,
  ) {}

  onModuleInit() {
    this.register(readAttachment(this.prisma));
    if (this.proposals) this.register(this.proposals.handler());
    if (this.workingObjects) this.register(this.workingObjects.handler());
    for (const handler of this.crm?.createHandlers() ?? []) this.register(handler);
    for (const handler of this.businessTools.createHandlers())
      this.register(handler);
  }

  register(handler: AiToolHandler) {
    this.handlers.set(handler.key, handler);
  }

  registeredHandler(key: string) {
    return this.handlers.get(key);
  }

  async enabledHandlers() {
    const definitions = await this.prisma.aiV2ToolDefinition.findMany({
      where: { enabled: true },
      orderBy: [{ name: 'asc' }, { version: 'desc' }],
      distinct: ['name'],
      include: { permissions: { include: { permission: true } } },
    });
    return definitions.flatMap((definition) => {
      const handler = this.handlers.get(definition.handlerKey);
      return handler ? [{ definition, handler }] : [];
    });
  }

  async getEnabled(name: string) {
    const definition = await this.prisma.aiV2ToolDefinition.findFirst({
      where: { name, enabled: true },
      orderBy: { version: 'desc' },
      include: { permissions: { include: { permission: true } } },
    });
    if (!definition) throw new NotFoundException('AI tool not found');
    const handler = this.handlers.get(definition.handlerKey);
    if (!handler) throw new NotFoundException('AI tool handler is unavailable');
    return { definition, handler };
  }
}
