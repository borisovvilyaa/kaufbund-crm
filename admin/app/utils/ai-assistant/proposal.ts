import { approvalAction } from "~/utils/approvalAction";
import type { AiV2Message } from "~/utils/api/types";

export type Proposal = NonNullable<AiV2Message["content"]["approval"]>;

export type ProposalState =
  | "PENDING"
  | "PROCESSING"
  | "COMPLETED"
  | "REJECTED"
  | "EXPIRED"
  | "FAILED"
  | "PARTIALLY_COMPLETED"
  | "CANCELLED"
  | "OUTCOME_UNKNOWN";

export type ApprovalDecision = "approve" | "reject" | "check";

export interface ProposalRuntime {
  approvalBusy: string | null;
  approvalUncertain?: Record<string, boolean>;
  approvalDecision?: ApprovalDecision | null;
  now?: number;
}

export function proposalState(
  approval: Proposal,
  runtime: ProposalRuntime,
): ProposalState {
  if (runtime.approvalBusy === approval.id) return "PROCESSING";
  if (runtime.approvalUncertain?.[approval.id]) return "OUTCOME_UNKNOWN";
  if (
    approval.status === "PENDING" &&
    approval.expiresAt &&
    Date.parse(approval.expiresAt) <= (runtime.now ?? Date.now())
  ) {
    return "EXPIRED";
  }
  if (approval.status === "APPROVED") {
    return approval.completed ? "COMPLETED" : "PROCESSING";
  }
  return approval.status as ProposalState;
}

export function proposalFeedback(
  approval: Proposal,
  russian: boolean,
  runtime: ProposalRuntime,
): string {
  const state = proposalState(approval, runtime);
  const count = approval.result?.items?.length ?? approval.preview?.items.length ?? 1;
  const action = approval.preview?.tool ?? "";
  if (state === "PENDING") {
    return "Review the details before confirming.";
  }
  if (state === "PROCESSING") {
    if (runtime.approvalBusy === approval.id && runtime.approvalDecision === "reject") {
      return "Rejecting proposal…";
    }
    if (runtime.approvalBusy === approval.id && runtime.approvalDecision === "check") {
      return "Checking the operation result…";
    }
    return `You confirmed the action on ${count} ${count === 1 ? "item" : "items"}. Applying it…`;
  }
  if (state === "REJECTED") {
    return "Proposal rejected. No changes were made.";
  }
  if (state === "EXPIRED") {
    return "Confirmation expired. No changes were made. Ask the assistant to prepare a new proposal.";
  }
  if (state === "OUTCOME_UNKNOWN") {
    return "The result is being checked. Review the CRM before retrying.";
  }
  if (state === "FAILED") {
    return "The operation failed. Ask the assistant to prepare a new proposal.";
  }
  if (state === "PARTIALLY_COMPLETED") {
    return `Completed ${approval.result?.items?.length ?? 0} of ${approval.preview?.items.length ?? count} items. Review the remaining items.`;
  }
  if (state === "CANCELLED") {
    return "Operation cancelled.";
  }
  if (action === "crm_delete_products") {
    return `Deleted ${count} ${count === 1 ? "product" : "products"} from the catalog. Existing orders were kept.`;
  }
  return approval.result?.orderNumber
    ? `Created draft order ${approval.result.orderNumber}.`
    : (approval.result?.summary ?? "Changes completed.");
}

export const proposalLabels: Record<ProposalState, [string, string]> = {
  PENDING: ["Awaiting confirmation", "Awaiting confirmation"],
  PROCESSING: ["Processing", "Processing"],
  COMPLETED: ["Completed", "Completed"],
  REJECTED: ["Rejected", "Rejected"],
  EXPIRED: ["Expired", "Expired"],
  FAILED: ["Failed", "Failed"],
  PARTIALLY_COMPLETED: ["Partially completed", "Partially completed"],
  CANCELLED: ["Cancelled", "Cancelled"],
  OUTCOME_UNKNOWN: ["Checking result", "Checking result"],
};

export function proposalButtonLabel(approval: Proposal, russian: boolean): string {
  if (!approval.preview) {
    return "Create draft order";
  }
  const count = approval.preview.items.length;
  if (approval.preview.tool === "crm_delete_products") {
    return `Delete ${count} ${count === 1 ? "product" : "products"}`;
  }
  const action = approvalAction(approval.preview.tool, russian);
  const words = action.match(/^(Delete|Remove|Add|Create|Update|Edit) (.+)$/);
  if (words && count > 1) return `${words[1]} ${count} ${words[2]}`;
  return `${action} (${count})`;
}

export function proposalRussian(
  message: AiV2Message,
  priorUserText = "",
): boolean {
  return false;
}
