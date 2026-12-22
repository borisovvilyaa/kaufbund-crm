import type { AuthUser } from '../../auth/types/auth-user.type.js';
import type { PermissionCode } from '../../common/constants/permissions.js';

export type AiToolInput = Record<string, unknown>;
export type AiJsonSchema = {
  nullable?: boolean;
  type?: 'object' | 'array' | 'string' | 'integer' | 'number' | 'boolean';
  properties?: Record<string, AiJsonSchema>;
  required?: string[];
  items?: AiJsonSchema;
  enum?: Array<string | number | boolean>;
  format?: 'uuid';
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  additionalProperties?: boolean;
};

export type AiResultCompleteness = {
  page: number;
  pageSize: number;
  returnedCount: number;
  totalCount: number;
  hasMore: boolean;
  nextCursor?: string | null;
  isComplete: boolean;
  pagesVisited: number;
  recordsLoaded: number;
  status:
    | 'PAGE'
    | 'COMPLETE'
    | 'PAGE_LIMIT'
    | 'DATASET_CHANGED'
    | 'SOURCE_INCONSISTENT'
    | 'PAGE_ERROR';
  observedAt: string;
  appliedFilters: Record<string, string | number | boolean | null>;
  sort: { field: string; direction: 'asc' | 'desc' } | null;
};

export type AiToolOutput = {
  kind: 'products' | 'clients' | 'orders' | 'inventory' | 'product' | 'help';
  items: Record<string, unknown>[];
  summary: string;
  totalCount?: number;
  completeness?: AiResultCompleteness;
  /** Server-computed analytical facts with an explicit coverage indicator. */
  analysis?: Record<string, unknown>;
  entityType?: 'Product' | 'Client' | 'Order';
  /** Only search/list outputs replace the conversation's referable result list. */
  resultSetRole?: 'SEARCH' | 'DETAIL';
  /** Present only for a server-created, owner-visible draft-order approval. */
  approval?: {
    id: string;
    status: 'PENDING';
    version: number;
    payloadHash: string;
    expiresAt: string;
    preview?: { tool: string; items: Record<string, unknown>[] };
  };
};

/** Canonical persisted assistant response consumed by the V2 chat UI. */
export type AiAssistantResponse = {
  workspaceAction?: import('../orchestration/ai-workspace-action.js').WorkspaceAction;
  text: string;
  kind?: AiToolOutput['kind'] | 'entity';
  items?: Record<string, unknown>[];
  pagination?: AiResultCompleteness;
  datasetProgress?: Array<Pick<AiResultCompleteness, 'recordsLoaded' | 'totalCount' | 'status'> & {
    tool: string;
    aggregateComplete: boolean;
  }>;
  analysis?: Record<string, unknown>;
  approval?: {
    id: string;
    status: string;
    version: number;
    payloadHash: string;
    expiresAt: Date | string | null;
    preview?: { tool: string; items: Record<string, unknown>[] };
  };
};

export interface AiToolHandler {
  readonly key: string;
  readonly description?: string;
  readonly executionMode?: 'CONVERSATION_STATE' | 'DIRECT_WRITE' | 'CONFIRMED_WRITE' | 'APPROVAL_PROPOSAL';
  readonly inputSchema: AiJsonSchema;
  readonly requiredPermissions: PermissionCode[];
  readonly conditionalPermissions?: Array<{
    permission: PermissionCode;
    condition: string;
  }>;
  previewConfirmed?(input: AiToolInput, actor: Pick<AuthUser, 'role' | 'permissions'>): Promise<Record<string, unknown>[]>;
  executeConfirmed?(input: AiToolInput, actor: AuthUser, executionId: string): Promise<AiToolOutput>;
  validate(input: unknown): AiToolInput;
  additionalPermissions?(input: AiToolInput): PermissionCode[];
  execute(
    input: AiToolInput,
    userId: string,
    grants: PermissionCode[],
    execution?: { runId: string; executionId: string },
  ): Promise<AiToolOutput>;
}
