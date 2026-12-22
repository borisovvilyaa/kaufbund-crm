import type { AiV2ConversationSummary } from "~/utils/api/types";

export type ConversationGroupId =
  | "today"
  | "yesterday"
  | "previous7"
  | "previous30"
  | "older";

export type ConversationGroup = {
  id: ConversationGroupId;
  label: string;
  items: AiV2ConversationSummary[];
};

const GROUP_ORDER: ConversationGroupId[] = [
  "today",
  "yesterday",
  "previous7",
  "previous30",
  "older",
];

const GROUP_LABELS: Record<ConversationGroupId, string> = {
  today: "Today",
  yesterday: "Yesterday",
  previous7: "Previous 7 days",
  previous30: "Previous 30 days",
  older: "Older",
};

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function groupIdFor(dateValue: string, now = new Date()): ConversationGroupId {
  const date = startOfDay(new Date(dateValue));
  const today = startOfDay(now);
  const diffDays = Math.round(
    (today.getTime() - date.getTime()) / (24 * 60 * 60 * 1000),
  );
  if (diffDays <= 0) return "today";
  if (diffDays === 1) return "yesterday";
  if (diffDays <= 7) return "previous7";
  if (diffDays <= 30) return "previous30";
  return "older";
}

export function groupConversations(
  conversations: AiV2ConversationSummary[],
  now = new Date(),
): ConversationGroup[] {
  const buckets = new Map<ConversationGroupId, AiV2ConversationSummary[]>();
  for (const id of GROUP_ORDER) buckets.set(id, []);
  for (const conversation of conversations) {
    const id = groupIdFor(conversation.lastMessageAt || conversation.updatedAt, now);
    buckets.get(id)?.push(conversation);
  }
  return GROUP_ORDER.flatMap((id) => {
    const items = buckets.get(id) ?? [];
    return items.length
      ? [{ id, label: GROUP_LABELS[id], items }]
      : [];
  });
}

export function displayConversationTitle(
  title: string | null | undefined,
  fallback = "New conversation",
) {
  const value = title?.trim();
  return value || fallback;
}

export function relativeConversationTime(value: string, now = new Date()) {
  const date = new Date(value);
  const diffMs = now.getTime() - date.getTime();
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export type SuggestionAction = {
  id: string;
  title: string;
  description: string;
  icon: string;
  prompt: string;
};

export const AI_SUGGESTIONS: SuggestionAction[] = [
  {
    id: "products",
    title: "Find products",
    description: "Search catalog and wholesale prices.",
    icon: "bi-box-seam",
    prompt: "Find products in the catalog and show wholesale prices for matching SKUs.",
  },
  {
    id: "order",
    title: "Create an order",
    description: "Prepare a wholesale draft.",
    icon: "bi-bag-check",
    prompt: "Help me prepare a wholesale draft order for a business customer.",
  },
  {
    id: "inventory",
    title: "Check inventory",
    description: "Check stock and availability.",
    icon: "bi-boxes",
    prompt: "Check current inventory and availability for products in the catalog.",
  },
  {
    id: "customer",
    title: "Look up a customer",
    description: "Find details and order history.",
    icon: "bi-people",
    prompt: "Look up a customer and summarize their details and recent order history.",
  },
];

export function stageLabel(stage: string | null | undefined) {
  const value = (stage ?? "").toUpperCase();
  const labels: Record<string, string> = {
    UNDERSTAND: "Understanding request…",
    PLAN: "Planning next steps…",
    SEARCH: "Searching catalog…",
    TOOL: "Using CRM tools…",
    SEARCH_PRODUCTS: "Searching products…",
    SEARCH_CLIENTS: "Finding customers…",
    GET_CLIENT: "Loading customer details…",
    GET_CLIENT_ORDERS: "Checking order history…",
    GET_PRODUCT: "Loading product details…",
    GET_INVENTORY: "Checking stock…",
    SEARCH_ORDERS: "Finding orders…",
    GET_ORDER: "Loading order details…",
    CRM_ORDER_INVOICE: "Preparing invoice…",
    PREPARE_DRAFT_ORDER: "Preparing draft order…",
    SELECT_CRM_TOOLS: "Planning next steps…",
    REVIEW: "Reviewing results…",
    CRM_SEARCH_PRODUCTS: "Searching catalog…",
    CRM_GET_PRODUCT: "Loading product…",
    CRM_SEARCH_CLIENTS: "Finding customer…",
    CRM_GET_CLIENT: "Loading customer…",
    CRM_CHECK_INVENTORY: "Checking inventory…",
    CRM_CREATE_ORDERS: "Preparing order draft…",
    CRM_UPDATE_ORDERS: "Updating order…",
    VALIDATE: "Validating prices…",
    RESPOND: "Writing response…",
  };
  if (labels[value]) return labels[value];
  return "Working…";
}
