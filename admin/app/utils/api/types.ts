/** API types consumed by the admin panel. */
import type { components, paths } from './crm.generated'

type CrmSchemas = components['schemas'];

export type RoleName = string;
export type ClientType = "RETAIL" | "BUSINESS";
export type OrderStatus = CrmSchemas['UpdateOrderStatusDto']['status'];
export type DiscountType = "PERCENT" | "FIXED";

export interface PaginatedMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: PaginatedMeta;
}

export interface PaginationQuery {
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
}

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: RoleName;
  permissions: string[];
  isActive: boolean;
}

export interface AiV2ConversationSummary {
  id: string;
  title: string;
  status: string;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
  _count: { messages: number };
}

export interface AiV2Message {
  id: string;
  conversationId: string;
  runId: string | null;
  clientMessageId: string | null;
  sequence: number;
  role: "USER" | "ASSISTANT" | "SYSTEM";
  content: {
    files?: {name:string;size?:number;pages?:number}[];
    file?: { name: string; pages?: number };
    workspaceAction?: import('~/composables/useAiWorkspace').WorkspaceAction;
    text?: string;
    kind?: string;
    items?: Record<string, unknown>[];
    pagination?: {
      page: number;
      pageSize: number;
      returnedCount: number;
      totalCount: number;
      hasMore: boolean;
      isComplete: boolean;
      pagesVisited: number;
      recordsLoaded: number;
      nextCursor?: string | null;
      status:
        | "PAGE"
        | "COMPLETE"
        | "PAGE_LIMIT"
        | "DATASET_CHANGED"
        | "SOURCE_INCONSISTENT"
        | "PAGE_ERROR";
      observedAt: string;
      appliedFilters: Record<string, string | number | boolean | null>;
      sort: { field: string; direction: "asc" | "desc" } | null;
    };
    datasetProgress?: Array<{
      tool: string;
      recordsLoaded: number;
      totalCount: number;
      status: string;
      aggregateComplete: boolean;
    }>;
    approval?: {
      id: string;
      status: string;
      version: number;
      payloadHash: string;
      expiresAt: string | null;
      completed?: boolean; canUndo?:boolean; reverted?:boolean;
      result?: { summary?: string; items?: Record<string, unknown>[]; orderNumber?: string };
      preview?: { tool: string; items: Record<string, unknown>[] };
    };
    analysis?: {
      draftProposal?: { customer: string; total: string | null; currency: string; blockedReason: string | null };
      commercialProposal?: {
        key: string; version: number; customer: string; rationale: string; total: string | null; currency: string;
        budgetAmount?: number; budgetCurrency?: string; blockedReason: string | null; stockVerified: boolean;
        lines: Array<{ name: string; sku: string; quantity: number; price: string; currency: string; available: number; total: string }>;
      };
      locale: "ru" | "en";
      clientName: string;
      summary: string;
      completedOrderCount: number;
      loadedCompletedOrderCount: number;
      partialCompletedHistory: boolean;
      completedOrders: Array<{
        id: string;
        orderNumber: string;
        status: string;
        totalAmount: number;
        currency: string;
      }>;
      completedTotals: Array<{ currency: string; amount: number }>;
      purchasedLineTotals: Array<{ currency: string; amount: number }>;
      purchases: Array<{
        productId: string;
        productName: string;
        sku: string;
        quantity: number;
        currency: string;
        unitPrice: number;
        lineTotal: number;
        completedOrderCount: number;
        averageQuantityPerCompletedOrder: number;
        observedOrderFrequency: number;
        recurringInObservedHistory: boolean;
        lastPurchaseAt: string | null;
      }>;
      otherOrdersByStatus: Array<{
        status: string;
        orderCount: number;
        products: Array<{
          productId: string;
          productName: string;
          sku: string;
          orderCount: number;
          requestedQuantity: number;
        }>;
      }>;
      additionalUniqueSkuCount: number;
      sharedProducts: Array<{
        productId: string;
        productName: string;
        sku: string;
        completedQuantity: number;
        nonCompletedStatuses: string[];
        requestedOutsideCompleted: number;
      }>;
      historyOrderCount: number;
      loadedHistoryOrderCount: number;
      limitations: string[];
      evidenceAssessment: string;
      conclusion: string;
      period: { from: string | null; to: string | null; basis: string };
      retrieval: { completed: string; allOrders: string };
      recurrenceDefinition: string;
    };
  };
  status: string;
  createdAt: string;
}

export interface AiV2RunAccepted {
  runId: string;
  taskId: string;
  status: string;
  duplicate?: boolean;
}

export interface AiV2RunView {
  meter?: { calls: number; cost: string | null };
  id: string;
  status: string;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  errorCode: string | null;
  correlationId: string;
  task: {
    id: string;
    status: string;
    currentStage: string;
    attempt: number;
  } | null;
  response: AiV2Message["content"] | null;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface LoginResponse {
  user: AuthUser;
}

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  isActive: boolean;
  role?: { id: string; name: RoleName };
  roleId?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateUserPayload {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  role?: RoleName;
}

export interface UpdateUserPayload {
  email?: string;
  password?: string;
  firstName?: string;
  lastName?: string;
  role?: RoleName;
}

export interface Client {
  internalNote?: string | null;
  id: string;
  type: ClientType;
  name: string;
  email?: string | null;
  phone?: string | null;
  companyName?: string | null;
  address?: string | null;
  streetAddress?: string | null;
  unit?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
  notes?: string | null;
  hasPassword?: boolean;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateClientPayload {
  type: ClientType;
  name: string;
  email?: string;
  phone?: string;
  companyName?: string;
  address?: string;
  streetAddress?: string;
  unit?: string;
  city?: string;
  state?: string;
  zipCode?: string;
  notes?: string;
  password?: string;
}

export interface UpdateClientPayload {
  internalNote?: string | null;
  type?: ClientType;
  name?: string;
  email?: string | null;
  phone?: string | null;
  companyName?: string | null;
  address?: string | null;
  streetAddress?: string | null;
  unit?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
  notes?: string | null;
  password?: string;
}

export interface ClientQuery extends PaginationQuery {
  search?: string;
  type?: ClientType;
  isActive?: boolean;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  parentId?: string | null;
  coverImageKey?: string | null;
  coverImageUrl?: string | null;
  imageAlt?: string | null;
  sortOrder?: number;
  showInMenu?: boolean;
  showOnHome?: boolean;
  seoTitle?: string | null;
  seoDescription?: string | null;
  parent?: Pick<Category, "id" | "name" | "slug"> | null;
  children?: Pick<Category, "id" | "name" | "slug">[];
  _count?: { products: number; children: number };
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateCategoryPayload {
  name: string;
  slug?: string;
  description?: string | null;
  parentId?: string | null;
  sortOrder?: number;
  showInMenu?: boolean;
  showOnHome?: boolean;
  imageAlt?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
}

export interface UpdateCategoryPayload {
  name?: string;
  slug?: string;
  description?: string | null;
  parentId?: string | null;
  sortOrder?: number;
  showInMenu?: boolean;
  showOnHome?: boolean;
  imageAlt?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
}

export interface Brand {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateBrandPayload {
  name: string;
  slug?: string;
  description?: string;
}

export interface UpdateBrandPayload {
  name?: string;
  slug?: string;
  description?: string | null;
}

export interface ImageVariantUrls {
  webp: string;
  jpeg: string;
}

export interface ProductImageUrls {
  thumb: ImageVariantUrls;
  medium: ImageVariantUrls;
  large: ImageVariantUrls;
}

export interface ProductImage {
  id: string;
  productId: string;
  storageKey: string;
  sortOrder: number;
  isMain: boolean;
  alt: string | null;
  width: number;
  height: number;
  sizeBytes: number;
  hash: string;
  createdAt: string;
  urls: ProductImageUrls;
}

export interface ProductMainImage {
  id: string;
  isMain: boolean;
  alt: string | null;
  sortOrder: number;
  urls: ProductImageUrls;
}

export type UploadImageStatus = "created" | "duplicate" | "failed";

export interface UploadImageResult {
  status: UploadImageStatus;
  filename: string;
  image?: ProductImage;
  error?: string;
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  sku: string;
  barcode?: string | null;
  brandId?: string | null;
  categoryId?: string | null;
  retailPrice: string;
  businessPrice: string;
  purchasePrice?: string | null;
  currency: string;
  unit: string;
  weightGrams?: number | null;
  isActive: boolean;
  brand?: Brand | null;
  category?: Category | null;
  inventory?: { quantity: number } | null;
  /** Main (or first) image with CDN URLs — for list/edit previews */
  mainImage?: ProductMainImage | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateProductPayload {
  name: string;
  slug?: string;
  description?: string;
  /** Optional — backend auto-generates sequential SKUs when omitted */
  sku?: string;
  barcode?: string;
  brandId?: string;
  categoryId?: string;
  retailPrice: string;
  businessPrice: string;
  purchasePrice?: string | null;
  currency?: string;
  unit?: string;
  weightGrams?: number;
  initialQuantity?: number;
}

export interface UpdateProductPayload {
  inventoryQuantity?: number;
  name?: string;
  slug?: string;
  description?: string | null;
  sku?: string;
  barcode?: string | null;
  brandId?: string | null;
  categoryId?: string | null;
  retailPrice?: string;
  businessPrice?: string;
  purchasePrice?: string | null;
  currency?: string;
  unit?: string;
  weightGrams?: number | null;
}

export interface ProductQuery extends PaginationQuery {
  search?: string;
  categoryId?: string;
  brandId?: string;
  isActive?: boolean;
  inStock?: boolean;
  minQuantity?: number;
  lowStock?: boolean;
}

export interface InventoryItem {
  minimum?: number | null;
  reserved?: number;
  onHand?: number;
  daysLeft?: number | null;
  reorder?: number;
  productId: string;
  quantity: number;
  updatedAt?: string;
  product?: Product;
}

export type InventoryQuery = NonNullable<paths['/api/inventory']['get']['parameters']['query']>;

export type AdjustInventoryPayload = CrmSchemas['AdjustInventoryDto'];

export type InventoryMovement = CrmSchemas['InventoryMovementDto'];
export type InventoryMovementType = InventoryMovement['type'];

export type OrderItemInput = CrmSchemas['OrderItemInputDto'];

export interface OrderItem {
  id: string;
  productId: string | null;
  productName?: string;
  sku?: string;
  weightGrams?: number | null;
  quantity: number;
  unitPrice: string;
  discountType?: DiscountType | null;
  discountValue?: string | null;
  lineTotal: string;
  product?: Product | null;
}

export interface Order {
  id: string;
  orderNumber?: string;
  clientId: string;
  status: OrderStatus;
  notes?: string | null;
  customerPoNumber?: string | null;
  paymentTerms?: string | null;
  paymentMethod?: "CHECK" | "CASH" | "CARD" | null;
  requestedDeliveryDate?: string | null;
  internalNotes?: string | null;
  orderDiscountType?: DiscountType | null;
  orderDiscountValue?: string | null;
  discountReason?: string | null;
  subtotal: string;
  discountAmount?: string;
  discountTotal?: string;
  totalAmount?: string;
  total?: string;
  currency: string;
  client?: Client;
  items?: OrderItem[];
  createdBy?: {
    id: string;
    firstName: string;
    lastName: string;
    email?: string;
  };
  createdById?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type CreateOrderPayload = CrmSchemas['CreateOrderDto'];

export type UpdateOrderPayload = CrmSchemas['UpdateOrderDto'];

export type UpdateOrderOperationsPayload = CrmSchemas['UpdateOrderOperationsDto'];

export type OrderQuery = NonNullable<paths['/api/orders']['get']['parameters']['query']>;

export interface Permission {
  id: string;
  code: string;
  description?: string | null;
}

export interface RoleWithPermissions {
  id: string;
  name: RoleName;
  description?: string | null;
  rolePermissions: Array<{
    permission: Permission;
  }>;
}

export interface SetRolePermissionsPayload {
  permissionCodes: string[];
}

export interface CreateRolePayload {
  name: string;
  description?: string;
}

export interface UserPermissionItem {
  permissionCode: string;
  granted: boolean;
}

export interface SetUserPermissionsPayload {
  permissions: UserPermissionItem[];
}

export interface SystemSetting {
  key: string;
  value: string;
  updatedAt?: string;
}

export interface SettingsResponse {
  defaultCurrency: string;
  maxPercentDiscount: string;
  maxFixedDiscount: string;
  lowStockThreshold: string;
  aiProvider?: "ollama" | "openai";
  openAiModel?: string;
  openAiConfigured?: boolean;
  stored: SystemSetting[];
}

export interface UpsertSettingPayload {
  key: string;
  value: string;
}

export interface AuditLog {
  id: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  userId?: string | null;
  user?: Pick<User, "id" | "email" | "firstName" | "lastName"> | null;
  metadata?: unknown;
  createdAt: string;
}

export interface AuditQuery extends PaginationQuery {
  entityId?: string;
  action?: string;
  entityType?: string;
}

export interface StatusPayload {
  isActive: boolean;
}

export type ApiErrorBody = Partial<CrmSchemas['ApiErrorDto']>;
