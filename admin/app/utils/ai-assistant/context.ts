import { formatMoney } from '../format';
import type { AiV2Message } from "~/utils/api/types";

export type ContextPanelKind =
  | "product"
  | "customer"
  | "inventory"
  | "order"
  | "approval"
  | "generic";

export type ContextPanelItem = {
  label: string;
  value: string;
};

export type ContextPanelModel = {
  kind: ContextPanelKind;
  title: string;
  status?: string;
  subtitle?: string;
  items: ContextPanelItem[];
  totals?: Array<{ label: string; value: string }>;
  href?: string | null;
  hrefLabel?: string;
  sourceMessageId?: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function textOf(value: unknown, fallback = "—") {
  if (typeof value === "string" && value.trim()) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return fallback;
}

function optionalText(value: unknown): string | undefined {
  const text = textOf(value, "");
  return text || undefined;
}

export function contextFromMessage(message: AiV2Message): ContextPanelModel | null {
  const approval = message.content.approval;
  const draft = message.content.analysis?.draftProposal;
  const lines = message.content.items ?? [];
  // Older order previews can contain only product rows. Their IDs belong to products.
  const linesOnly = message.content.kind === "orders" && !approval?.preview &&
    !message.content.analysis?.commercialProposal && lines.length > 0 &&
    lines.every(line => !line.orderNumber && line.sku && line.requestedQuantity != null);
  if (draft || linesOnly) {
    const result = approval?.completed && approval.status === "APPROVED"
      ? asRecord(approval.result) : null;
    const amount = result?.totalAmount ?? draft?.total;
    const currency = optionalText(result?.currency ?? draft?.currency);
    const units = lines.reduce((sum, line) => sum + Number(line.requestedQuantity ?? 0), 0);
    const pending = approval?.status === "PENDING";
    const expired = pending && approval?.expiresAt && Date.parse(approval.expiresAt) <= Date.now();
    const href = typeof result?.orderId === "string" && result.orderId
      ? '/orders/' + encodeURIComponent(result.orderId) : null;
    return {
      kind: "order",
      title: textOf(result?.orderNumber, draft ? "Draft proposal" : "Order items"),
      subtitle: draft?.customer,
      status: expired ? "Expired" : pending ? "Awaiting confirmation" :
        optionalText(result?.status ?? approval?.status)?.replaceAll("_", " ") ?? "Needs review",
      items: [
        {label:"Products", value:String(lines.length)},
        {label:"Units", value:String(units)},
        ...lines.map(line => ({
          label:textOf(line.name ?? line.sku),
          value:line.unitPrice != null && (line.currency || currency)
            ? String(line.requestedQuantity) + " × " + formatMoney(String(line.unitPrice), String(line.currency || currency))
            : textOf(line.requestedQuantity),
        })),
        ...(draft?.blockedReason ? [{label:"Needs review", value:draft.blockedReason}] : []),
      ],
      totals: amount != null && currency ? [{
        label:result?.totalAmount != null ? "Order total" : "Estimated total",
        value:formatMoney(String(amount), currency),
      }] : [],
      href,
      hrefLabel:href ? "Open order" : undefined,
      sourceMessageId:message.id,
    };
  }
  if (approval?.preview) {
    const items = approval.preview.items.slice(0, 12).map((item, index) => {
      const row = asRecord(item) ?? {};
      return {
        label: textOf(row.name ?? row.companyName ?? row.orderNumber ?? `Item ${index + 1}`),
        value: textOf(row.sku ?? row.quantity ?? row.status ?? row.email ?? row.id),
      };
    });
    const orderResult = asRecord(approval.result);
    return {
      kind: "approval",
      title: "Proposed changes",
      status: approval.status.replaceAll("_", " "),
      subtitle: approval.preview.tool.replaceAll("_", " "),
      items,
      totals: orderResult?.orderNumber
        ? [{ label: "Order", value: textOf(orderResult.orderNumber) }]
        : undefined,
      href:
        typeof orderResult?.orderId === "string"
          ? `/orders/${encodeURIComponent(orderResult.orderId)}`
          : null,
      hrefLabel: "Open order",
      sourceMessageId: message.id,
    };
  }

  const proposal = message.content.analysis?.commercialProposal;
  if (proposal) {
    return {
      kind: "order",
      title: "Order summary",
      subtitle: proposal.customer,
      status: proposal.blockedReason ? "Needs review" : "Draft ready",
      items: proposal.lines.slice(0, 12).map((line) => ({
        label: `${line.name} (${line.sku})`,
        value: `${line.quantity} × ${line.price} ${line.currency}`,
      })),
      totals: [
        {
          label: "Total",
          value:
            proposal.total != null
              ? `${proposal.total} ${proposal.currency}`
              : "—",
        },
      ],
      sourceMessageId: message.id,
    };
  }

  const items = message.content.items ?? [];
  if (!items.length) return null;
  const kind = String(message.content.kind ?? "").toLowerCase();
  const first = items[0] ?? {};

  if (kind === "orders" || first.orderNumber) {
    return {
      kind: "order",
      title: textOf(first.orderNumber, "Order"),
      status: optionalText(first.status),
      subtitle: optionalText(first.companyName ?? first.customerName),
      items: [
        { label: "Customer", value: textOf(first.companyName ?? first.customerName) },
        {
          label: "Total",
          value: `${textOf(first.totalAmount)} ${textOf(first.currency, "")}`.trim(),
        },
        { label: "Items", value: String(items.length) },
      ],
      href:
        typeof first.id === "string"
          ? `/orders/${encodeURIComponent(first.id)}`
          : null,
      hrefLabel: "Open order",
      sourceMessageId: message.id,
    };
  }

  if (["product", "products", "inventory"].includes(kind) || first.sku) {
    const isInventory =
      kind === "inventory" || first.availableQuantity !== undefined;
    return {
      kind: isInventory ? "inventory" : "product",
      title: textOf(first.name ?? first.sku, "Product"),
      subtitle: optionalText(first.brand ?? first.sku),
      status: first.insufficientStock
        ? "Insufficient stock"
        : first.availableQuantity !== undefined
          ? `${textOf(first.availableQuantity)} available`
          : undefined,
      items: [
        { label: "SKU", value: textOf(first.sku) },
        { label: "Brand", value: textOf(first.brand) },
        {
          label: "Price",
          value:
            first.price !== undefined
              ? `${textOf(first.price)} ${textOf(first.currency, "")}`.trim()
              : "—",
        },
        {
          label: "Stock",
          value: textOf(first.availableQuantity ?? first.stock ?? first.quantity),
        },
      ],
      href:
        typeof first.id === "string"
          ? `/products/${encodeURIComponent(first.id)}`
          : null,
      hrefLabel: "View in catalog",
      sourceMessageId: message.id,
    };
  }

  if (kind === "clients" || kind === "customers" || first.companyName) {
    return {
      kind: "customer",
      title: textOf(first.companyName ?? first.name, "Customer"),
      status: optionalText(first.status ?? first.type),
      items: [
        { label: "Email", value: textOf(first.email) },
        { label: "Phone", value: textOf(first.phone) },
        { label: "Type", value: textOf(first.type) },
      ],
      href:
        typeof first.id === "string"
          ? `/clients/${encodeURIComponent(first.id)}`
          : null,
      hrefLabel: "Open customer",
      sourceMessageId: message.id,
    };
  }

  return {
    kind: "generic",
    title: textOf(
      first.name ?? first.companyName ?? first.orderNumber ?? "CRM record",
    ),
    items: Object.entries(first)
      .slice(0, 8)
      .map(([label, value]) => ({ label, value: textOf(value) })),
    sourceMessageId: message.id,
  };
}
