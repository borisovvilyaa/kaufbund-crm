export interface AiRuntimeSettingsView {
  version: number
  settings: {
    emergencyShutdown: boolean
    delegationEnabled: boolean
    subagentToolAllowlist: string[]
    confirmationPolicy: 'required' | 'writes_disabled'
    executionProfile: 'Fast' | 'Standard' | 'Advanced' | 'Auto'
    fastModel: string
    standardModel: string
    advancedModel: string
    delegatedModel: string
    fastReasoningEffort: string
    advancedReasoningEffort: string
    reasoningEffort: string
    subagentReasoningEffort: string
    maxSubagents: number
    subagentParallelism: number
    maxSdkTurns: number
    maxModelCalls: number
    providerTimeoutMs: number
    delegationDepth: number
    runTimeoutMs: number
    subagentTimeoutMs: number
    historyMessages: number
    memoryResultSets: number
    memoryItems: number
    maxDataPageSize: number
  }
  limits: Record<string, [number, number]>
}

import type {
  AdjustInventoryPayload,
  AiV2ConversationSummary,
  AiV2Message,
  AiV2RunAccepted,
  AiV2RunView,
  AuditLog,
  AuditQuery,
  AuthUser,
  Brand,
  Category,
  Client,
  ClientQuery,
  CreateBrandPayload,
  CreateCategoryPayload,
  CreateClientPayload,
  CreateOrderPayload,
  CreateProductPayload,
  CreateRolePayload,
  CreateUserPayload,
  InventoryItem,
  InventoryMovement,
  InventoryQuery,
  LoginPayload,
  LoginResponse,
  Order,
  OrderQuery,
  PaginatedResponse,
  Permission,
  Product,
  ProductImage,
  ProductQuery,
  RoleName,
  RoleWithPermissions,
  SetRolePermissionsPayload,
  SetUserPermissionsPayload,
  SettingsResponse,
  StatusPayload,
  SystemSetting,
  UpdateBrandPayload,
  UpdateCategoryPayload,
  UpdateClientPayload,
  UpdateOrderPayload,
  UpdateOrderOperationsPayload,
  UpdateProductPayload,
  UpdateUserPayload,
  UploadImageResult,
  UpsertSettingPayload,
  User,
} from "~/utils/api/types";
import { ApiError } from "~/composables/useApiClient";

async function uploadProductImages(productId: string, files: File[]) {
  const config = useRuntimeConfig();
  const auth = useAuthStore();
  const body = new FormData();
  for (const file of files) {
    body.append("files", file);
  }

  try {
    return await $fetch<UploadImageResult[]>(`/products/${productId}/images`, {
      baseURL: config.public.apiBase as string,
      method: "POST",
      credentials: "include",
      body,
    });
  } catch (err: unknown) {
    const fetchErr = err as {
      statusCode?: number;
      status?: number;
      data?: { message?: string | string[]; error?: string };
    };
    const status = fetchErr.statusCode || fetchErr.status || 500;
    const data = fetchErr.data || { message: "Image upload failed" };
    if (status === 401) {
      auth.clearSession();
      if (import.meta.client) await navigateTo("/login");
    }
    throw new ApiError(status, data);
  }
}

async function uploadCategoryImage(categoryId: string, file: File) {
  const config = useRuntimeConfig();
  const auth = useAuthStore();
  const body = new FormData();
  body.append("file", file);
  try {
    return await $fetch(`/categories/${categoryId}/images/cover`, {
      baseURL: config.public.apiBase as string,
      method: "POST",
      credentials: "include",
      body,
    });
  } catch (err: unknown) {
    const fetchErr = err as {
      statusCode?: number;
      status?: number;
      data?: { message?: string | string[]; error?: string };
    };
    const status = fetchErr.statusCode || fetchErr.status || 500;
    const data = fetchErr.data || { message: "Category image upload failed" };
    if (status === 401) {
      auth.clearSession();
      if (import.meta.client) await navigateTo("/login");
    }
    throw new ApiError(status, data);
  }
}

async function fetchInvoice(orderId: string) {
  const config = useRuntimeConfig();
  const res = await fetch(
    `${config.public.apiBase}/orders/${orderId}/invoice`,
    {
      credentials: "include",
      headers: {
        Accept: "application/pdf",
      },
    },
  );
  if (!res.ok) {
    let message = `Failed to download invoice (${res.status})`;
    try {
      const body = await res.json();
      message = Array.isArray(body.message)
        ? body.message.join(", ")
        : body.message || message;
    } catch {
      // ignore non-JSON error bodies
    }
    throw new ApiError(res.status, { message });
  }
  if (!res.headers.get("content-type")?.toLowerCase().startsWith("application/pdf")) throw new Error("Invoice PDF unavailable")
  return res
}
async function downloadInvoicePdf(orderId: string, printWindow?: Window) {
  const res = await fetchInvoice(orderId)
  const blob = await res.blob();
  const disposition = res.headers.get("Content-Disposition") || "";
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1] || `invoice-${orderId}.pdf`;
  const url = URL.createObjectURL(blob);
  if (printWindow && !printWindow.closed) {
    printWindow.location.replace(url)
    setTimeout(()=>URL.revokeObjectURL(url),120000)
    return
  }
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * High-level API helpers for every store-backend endpoint used by the admin UI.
 * All methods talk to NestJS at `runtimeConfig.public.apiBase`.
 */
export function useApi() {
  const http = useApiClient();

  // ── Auth ──────────────────────────────────────────────────────────────
  const auth = {
    login: (payload: LoginPayload) =>
      http.post<LoginResponse>("/auth/login", payload, false),
    me: () => http.get<AuthUser>("/auth/me"),
    logout: () => http.post<{ success: boolean }>("/auth/logout"),
  };

  // ── Users ─────────────────────────────────────────────────────────────
  const users = {
    list: (query?: { page?: number; limit?: number }) =>
      http.get<PaginatedResponse<User>>("/users", query),
    get: (id: string) => http.get<User>(`/users/${id}`),
    create: (payload: CreateUserPayload) => http.post<User>("/users", payload),
    update: (id: string, payload: UpdateUserPayload) =>
      http.patch<User>(`/users/${id}`, payload),
    updateStatus: (id: string, payload: StatusPayload) =>
      http.patch<User>(`/users/${id}/status`, payload),
  };

  // ── Permissions ───────────────────────────────────────────────────────
  const permissions = {
    list: () => http.get<Permission[]>("/permissions"),
    listRoles: () => http.get<RoleWithPermissions[]>("/permissions/roles"),
    createRole: (payload: CreateRolePayload) =>
      http.post<RoleWithPermissions>("/permissions/roles", payload),
    setRole: (roleName: RoleName, payload: SetRolePermissionsPayload) =>
      http.put<RoleWithPermissions[]>(
        `/permissions/roles/${roleName}`,
        payload,
      ),
    setUser: (userId: string, payload: SetUserPermissionsPayload) =>
      http.put(`/permissions/users/${userId}`, payload),
  };

  // ── Clients ───────────────────────────────────────────────────────────
  const clients = {
    list: (query?: ClientQuery) =>
      http.get<PaginatedResponse<Client>>("/clients", query),
    get: (id: string) => http.get<Client>(`/clients/${id}`),
    create: (payload: CreateClientPayload) =>
      http.post<Client>("/clients", payload),
    update: (id: string, payload: UpdateClientPayload) =>
      http.patch<Client>(`/clients/${id}`, payload),
    updateStatus: (id: string, payload: StatusPayload) =>
      http.patch<Client>(`/clients/${id}/status`, payload),
    remove: (id: string) =>
      http.delete<{ id: string; deleted: boolean }>(`/clients/${id}`),
  };

  // ── Categories ────────────────────────────────────────────────────────
  const categories = {
    list: (query?: {
      page?: number;
      limit?: number;
      sortBy?: string;
      sortOrder?: "asc" | "desc";
    }) => http.get<PaginatedResponse<Category>>("/categories", query),
    tree: () => http.get<Category[]>("/categories/tree"),
    get: (id: string) => http.get<Category>(`/categories/${id}`),
    create: (payload: CreateCategoryPayload) =>
      http.post<Category>("/categories", payload),
    update: (id: string, payload: UpdateCategoryPayload) =>
      http.patch<Category>(`/categories/${id}`, payload),
    updateStatus: (id: string, payload: StatusPayload) =>
      http.patch<Category>(`/categories/${id}/status`, payload),
    remove: (id: string) =>
      http.delete<{ id: string; deleted: boolean }>(`/categories/${id}`),
    uploadImage: (id: string, file: File) => uploadCategoryImage(id, file),
    removeImage: (id: string) =>
      http.delete<{ id: string; kind: string; deleted: boolean }>(
        `/categories/${id}/images/cover`,
      ),
  };

  // ── Brands ────────────────────────────────────────────────────────────
  const brands = {
    list: (query?: {
      page?: number;
      limit?: number;
      sortBy?: string;
      sortOrder?: "asc" | "desc";
    }) => http.get<PaginatedResponse<Brand>>("/brands", query),
    get: (id: string) => http.get<Brand>(`/brands/${id}`),
    create: (payload: CreateBrandPayload) =>
      http.post<Brand>("/brands", payload),
    update: (id: string, payload: UpdateBrandPayload) =>
      http.patch<Brand>(`/brands/${id}`, payload),
    updateStatus: (id: string, payload: StatusPayload) =>
      http.patch<Brand>(`/brands/${id}/status`, payload),
    remove: (id: string) =>
      http.delete<{ id: string; deleted: boolean }>(`/brands/${id}`),
  };

  // ── Products ──────────────────────────────────────────────────────────
  const products = {
    list: (query?: ProductQuery) =>
      http.get<PaginatedResponse<Product>>("/products", query),
    get: (id: string) => http.get<Product>(`/products/${id}`),
    create: (payload: CreateProductPayload) =>
      http.post<Product>("/products", payload),
    update: (id: string, payload: UpdateProductPayload) =>
      http.patch<Product>(`/products/${id}`, payload),
    updateStatus: (id: string, payload: StatusPayload) =>
      http.patch<Product>(`/products/${id}/status`, payload),
    remove: (id: string) =>
      http.delete<{ id: string; deleted: boolean }>(`/products/${id}`),
  };

  // ── Product images ────────────────────────────────────────────────────
  const productImages = {
    list: (productId: string) =>
      http.get<ProductImage[]>(`/products/${productId}/images`),
    upload: (productId: string, files: File[]) =>
      uploadProductImages(productId, files),
    update: (
      productId: string,
      imageId: string,
      payload: { alt?: string | null; isMain?: boolean; sortOrder?: number },
    ) =>
      http.patch<ProductImage>(
        `/products/${productId}/images/${imageId}`,
        payload,
      ),
    reorder: (productId: string, ids: string[]) =>
      http.patch<ProductImage[]>(`/products/${productId}/images/reorder`, {
        ids,
      }),
    remove: (productId: string, imageId: string) =>
      http.delete<void>(`/products/${productId}/images/${imageId}`),
  };

  // ── Inventory ─────────────────────────────────────────────────────────
  const inventory = {
    list: (query?: InventoryQuery & { summary?: 'true' }) =>
      http.get<PaginatedResponse<InventoryItem> & { summary?: {total:number;lowStock:number;outOfStock:number;threshold:number} }>("/inventory", query),
    get: (productId: string) =>
      http.get<InventoryItem>(`/inventory/${productId}`),
    movements: (productId: string, query?: { page?: number; limit?: number }) =>
      http.get<PaginatedResponse<InventoryMovement>>(
        `/inventory/${productId}/movements`,
        query,
      ),
    adjust: (productId: string, payload: AdjustInventoryPayload) =>
      http.patch<InventoryItem>(`/inventory/${productId}`, payload),
  };

  // ── Orders ────────────────────────────────────────────────────────────
  const orders = {
    list: (query?: OrderQuery & { summary?: 'true' }) =>
      http.get<PaginatedResponse<Order> & { summary?: Record<string,number> }>("/orders", query),
    get: (id: string) => http.get<Order>(`/orders/${id}`),
    create: (payload: CreateOrderPayload, idempotencyKey?: string) =>
      http.post<Order>("/orders", payload, true, idempotencyKey),
    update: (id: string, payload: UpdateOrderPayload) =>
      http.patch<Order>(`/orders/${id}`, payload),
    updateOperations: (id: string, payload: UpdateOrderOperationsPayload) =>
      http.patch<Order>(`/orders/${id}/operations`, payload),
    complete: (id: string) => http.post<Order>(`/orders/${id}/complete`),
    updateStatus: (id: string, payload: { status: Order["status"] }) =>
      http.patch<Order>(`/orders/${id}/status`, payload),
    remove: (id: string) => http.delete<void>(`/orders/${id}`),
    /** Downloads wholesale-style invoice PDF for the order */
    invoiceBlob: async (id:string) => (await fetchInvoice(id)).blob(),
    previewInvoice: (id:string, target:Window) => downloadInvoicePdf(id,target),
    downloadInvoice: (id: string) => downloadInvoicePdf(id),
  };

  // ── Audit ─────────────────────────────────────────────────────────────
  const audit = {
    list: (query?: AuditQuery) =>
      http.get<PaginatedResponse<AuditLog>>("/audit", query),
  };

  // ── Settings ──────────────────────────────────────────────────────────
  const settings = {
    list: () => http.get<SettingsResponse>("/settings"),
    upsert: (payload: UpsertSettingPayload) =>
      http.put<SystemSetting>("/settings", payload),
  };

  const aiV2 = {
    conversations: (query?: { cursor?: string; limit?: number }) =>
      http.get<{ items: AiV2ConversationSummary[]; nextCursor: string | null }>(
        "/ai/v2/conversations",
        query,
      ),
    createConversation: (title?: string) =>
      http.post<
        Pick<
          AiV2ConversationSummary,
          "id" | "title" | "status" | "createdAt" | "updatedAt"
        >
      >("/ai/v2/conversations", { title }),
    renameConversation: (id: string, title: string) =>
      http.patch<
        Pick<
          AiV2ConversationSummary,
          "id" | "title" | "status" | "createdAt" | "updatedAt"
        >
      >(`/ai/v2/conversations/${encodeURIComponent(id)}`, { title }),
    getConversation: (id: string, before?: number) =>
      http.get<AiV2ConversationSummary & { messages: AiV2Message[] }>(
        `/ai/v2/conversations/${encodeURIComponent(id)}`,
        { before },
      ),
    sendMessage: (id: string, clientMessageId: string, text: string, attachment?: import("./useAiWorkspace").AiAttachment, files: File[] = []) => {
      if (files.length) {
        const form = new FormData()
        form.append("clientMessageId", clientMessageId)
        form.append("text", text)
        if (attachment?.entityType) form.append("entityType", attachment.entityType)
        for (const id of attachment?.entityIds ?? []) form.append("entityIds[]", id)
        for (const id of attachment?.noteIds ?? []) form.append("noteIds[]", id)
        for (const file of files) form.append("file", file)
        return http.post<AiV2RunAccepted>(`/ai/v2/conversations/${encodeURIComponent(id)}/messages`, form)
      }
      return http.post<AiV2RunAccepted>(
        `/ai/v2/conversations/${encodeURIComponent(id)}/messages`,
        { clientMessageId, text, ...attachment },
      )
    },
    approveDraftOrder: (
      approvalId: string,
      version: number,
      payloadHash: string,
    ) =>
      http.post<Record<string, unknown>>(
        `/ai/v2/approvals/${encodeURIComponent(approvalId)}/approve`,
        { version, payloadHash },
      ),
    rejectDraftOrder: (
      approvalId: string,
      version: number,
      payloadHash: string,
    ) =>
      http.post<Record<string, unknown>>(
        `/ai/v2/approvals/${encodeURIComponent(approvalId)}/reject`,
        { version, payloadHash },
      ),
    deleteConversation: (id: string) =>
      http.delete<{ deleted: boolean }>(
        `/ai/v2/conversations/${encodeURIComponent(id)}`,
      ),
    run: (id: string) =>
      http.get<AiV2RunView>(`/ai/v2/runs/${encodeURIComponent(id)}`),
    cancelRun: (id: string) =>
      http.post<{ runId: string; status: string; cancellationRequested: boolean }>(`/ai/v2/runs/${encodeURIComponent(id)}/cancel`),
    adminRuntimeSettings: () =>
      http.get<AiRuntimeSettingsView>("/ai/v2/admin/runtime-settings"),
    adminUpdateRuntimeSettings: (version: number, settings: Partial<AiRuntimeSettingsView["settings"]>) =>
      http.patch<AiRuntimeSettingsView>("/ai/v2/admin/runtime-settings", { version, settings }),
    adminOverview: () =>
      http.get<Record<string, unknown>>("/ai/v2/admin/overview"),
    adminTools: () =>
      http.get<{ items: Array<Record<string, unknown>> }>("/ai/v2/admin/tools"),
    adminSetToolEnabled: (name: string, enabled: boolean) =>
      http.patch(`/ai/v2/admin/tools/${encodeURIComponent(name)}/enabled`, {
        enabled,
      }),
    adminProviders: () =>
      http.get<Record<string, unknown>>("/ai/v2/admin/providers"),
    adminInstructions: () =>
      http.get<Array<Record<string, unknown>>>("/ai/v2/admin/instructions"),
    adminCreateInstructionDraft: (content: string) =>
      http.post("/ai/v2/admin/instructions", { content }),
    adminPolicies: () =>
      http.get<Array<Record<string, unknown>>>("/ai/v2/admin/policies"),
    adminCreatePolicyDraft: (config: Record<string, unknown>) =>
      http.post("/ai/v2/admin/policies", { config }),
    adminApprovals: () =>
      http.get<{
        gateBEnabled: boolean;
        items: Array<Record<string, unknown>>;
      }>("/ai/v2/admin/approvals"),
    adminTasks: (limit = 50) =>
      http.get<{ items: Array<Record<string, unknown>> }>(
        "/ai/v2/admin/tasks",
        { limit },
      ),
    adminRuns: (limit = 50) =>
      http.get<{ items: Array<Record<string, unknown>> }>("/ai/v2/admin/runs", {
        limit,
      }),
    adminTrace: (runId: string) =>
      http.get<Record<string, unknown> & { diagnostics?: {
        durationMs: number | null;
        meteredModelCalls: number;
        inputTokens: number | null;
        cachedInputTokens: number | null;
        cacheWriteTokens: number | null;
        outputTokens: number | null;
        reasoningTokens: number | null;
        returnedCompactionItems: number | null;
        calculatedCostUsd: number | null;
      } }>(
        `/ai/v2/admin/runs/${encodeURIComponent(runId)}/trace`,
      ),
    adminEvaluations: () =>
      http.get<{
        cases: Array<Record<string, unknown>>;
        runs: Array<Record<string, unknown>>;
      }>("/ai/v2/admin/evaluations"),
    adminFinance: () =>
      http.get<Record<string, unknown>>("/ai/v2/admin/finance"),
    adminExecutionMetrics: () =>
      http.get<Array<{
        period: string; model: string; runs: number; completed: number; calls: number;
        input: number; output: number; observedInput: number; cached: number; reasoning: number | null;
        cost: number; completedCost: number; failedCost: number; delegatedCost: number | null;
        outputRetryCost: number | null; durationMs: number | null; termination: Record<string, number>;
      }>>("/ai/v2/admin/finance/execution-metrics"),
    adminUpdateFinanceMode: (financialMode: 'MANAGED' | 'PROVIDER_ONLY') =>
      http.patch<{ financialMode: 'MANAGED' | 'PROVIDER_ONLY' }>('/ai/v2/admin/finance/mode', { financialMode }),
    adminUpdateDefaultModel: (selectedModel: string | null) =>
      http.patch<{ selectedModel: string | null }>('/ai/v2/admin/finance/model', { selectedModel }),
    adminUpdateFinancePolicy: (policy: Record<string, unknown>) =>
      http.patch<Record<string, unknown>>("/ai/v2/admin/finance/policy", policy),
    adminUpsertFinanceModel: (model: Record<string, unknown>) =>
      http.post<Record<string, unknown>>("/ai/v2/admin/finance/models", model),
    adminFinanceReservations: (settled = false) =>
      http.get<Array<Record<string, unknown>>>(`/ai/v2/admin/finance/reservations${settled ? "?status=SETTLED" : ""}`),
    adminReconcileFinanceReservation: (id: string, actualUsd: number, evidenceReference: string, settled = false) =>
      http.post<Record<string, unknown>>(
        `/ai/v2/admin/finance/reservations/${encodeURIComponent(id)}/${settled ? 'adjust' : 'reconcile'}`,
        { actualUsd, evidenceReference },
      ),
    adminRetentionEvents: () =>
      http.get<Array<Record<string, unknown>>>("/ai/v2/admin/retention/events"),
    adminRetentionDryRun: () =>
      http.post<Record<string, unknown>>("/ai/v2/admin/retention/dry-run", {}),
    adminRetentionRun: () =>
      http.post<Record<string, unknown>>("/ai/v2/admin/retention/run", {}),
    adminCreateRetentionHold: (value: Record<string, unknown>) =>
      http.post<Record<string, unknown>>("/ai/v2/admin/retention/holds", value),
    adminReleaseRetentionHold: (conversationId: string) =>
      http.post<Record<string, unknown>>(`/ai/v2/admin/retention/holds/${encodeURIComponent(conversationId)}/release`, {}),
  };

  return {
    overview: () => http.get<{
      orders: { newOrders:number;draftOrders:number;confirmedOrders:number;recent:Order[] } | null
      activity:AuditLog[] | null
      products:number | null
      inventory:{total:number;lowStock:number;outOfStock:number} | null
    }>('/operations/overview'),
    auth,
    users,
    permissions,
    clients,
    categories,
    brands,
    products,
    productImages,
    inventory,
    orders,
    audit,
    settings,
    aiV2,
  };
}
