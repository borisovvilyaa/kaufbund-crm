<script setup lang="ts">
import { formatMoney as displayMoney, statusLabel } from '~/utils/format'
import MarkdownIt from "markdown-it";
import { approvalAction } from "~/utils/approvalAction";
import type { AiV2Message } from "~/utils/api/types";
import {
  proposalButtonLabel,
  proposalFeedback,
  proposalLabels,
  proposalRussian,
  proposalState,
  type ApprovalDecision,
  type Proposal,
  type ProposalRuntime,
} from "~/utils/ai-assistant/proposal";

const props = withDefaults(
  defineProps<{
    message: AiV2Message;
    russian: boolean;
    approvalBusy: string | null;
    approvalResults: Record<string, string>;
    invoiceBusy: string | null;
    invoiceErrors: Record<string, string>;
    approvalUncertain?: Record<string, boolean>;
    approvalDecision?: ApprovalDecision | null;
    now?: number;
    priorUserText?: string;
  }>(),
  {
    approvalUncertain: () => ({}),
    approvalDecision: null,
    priorUserText: "",
  },
);

const emit = defineEmits<{
  "request-approval": [approval: Proposal, russian: boolean];
  "reject-approval": [approval: Proposal];
  "reconcile-approval": [approval: Proposal];
  "download-invoice": [orderId: string];
}>();

const markdown = new MarkdownIt({ html: false, breaks: true, linkify: false });
markdown.disable("image");

const proposalRuntime = computed<ProposalRuntime>(() => ({
  approvalBusy: props.approvalBusy,
  approvalUncertain: props.approvalUncertain,
  approvalDecision: props.approvalDecision,
  now: props.now,
}));

const approvalLocaleRussian = computed(() =>
  proposalRussian(props.message, props.priorUserText),
);

function messageText(message: AiV2Message) {
  return message.content?.text ?? "";
}

function completenessNotice(message: AiV2Message) {
  const page = message.content.pagination;
  const russian = false;
  const scans = (message.content.datasetProgress ?? []).filter(
    (scan) => !scan.aggregateComplete,
  );
  if (
    (message.content.analysis as { isComplete?: boolean } | undefined)
      ?.isComplete &&
    !scans.length
  ) {
    return "";
  }
  if (scans.length > 1 || (scans.length === 1 && (!page || page.isComplete))) {
    const stopped = scans.filter(({ status }) => status !== "PAGE").length;
    return `${scans.length} dataset scans are incomplete.${stopped ? ` Restart required for ${stopped}.` : " You can continue in this chat."}`;
  }
  if (!page || page.isComplete) return "";
  if (page.status === "PAGE_LIMIT") {
    return `Retrieval cap reached: loaded ${page.recordsLoaded} of ${page.totalCount} records.`;
  }
  if (
    page.status === "DATASET_CHANGED" ||
    page.status === "SOURCE_INCONSISTENT"
  ) {
    return "The source changed during retrieval or returned inconsistent pages; the result may be incomplete.";
  }
  if (page.nextCursor) {
    return `Processed ${page.recordsLoaded} of ${page.totalCount} records. You can continue in this chat.`;
  }
  return `Showing page ${page.page}; ${page.totalCount} matches in total.`;
}

function itemRecords(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value)
    ? value.filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === "object" && !Array.isArray(item),
      )
    : [];
}

function itemHref(id: unknown, kind: "order" | "product") {
  return typeof id === "string" && id
    ? `/${kind === "order" ? "orders" : "products"}/${encodeURIComponent(id)}`
    : null;
}

function hasLegacyAnalysis(message: AiV2Message) {
  const analysis = message.content.analysis;
  return Boolean(
    analysis &&
      typeof analysis.summary === "string" &&
      analysis.period &&
      Array.isArray(analysis.purchases) &&
      Array.isArray(analysis.completedOrders) &&
      Array.isArray(analysis.sharedProducts),
  );
}

function displayText(value: string) {
  return value.replace(
    /&#(?:x([\da-f]{1,6})|(\d+));/giu,
    (entity, hex: string | undefined, decimal: string | undefined) => {
      const codePoint = Number.parseInt(hex ?? decimal ?? "", hex ? 16 : 10);
      return Number.isFinite(codePoint) && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : entity;
    },
  );
}

function showResultCards(message: AiV2Message) {
  if (message.content.approval) return true;
  if (
    message.content.analysis?.commercialProposal ||
    hasLegacyAnalysis(message) ||
    !message.content.items?.length
  ) {
    return false;
  }
  return message.content.kind === "orders" || message.content.items.length <= 3;
}

function formatDate(value: string) {
  return new Date(value).toISOString().slice(0, 10);
}

function formatAnalysisMoney(
  amount: number,
  currency: string,
  locale: "ru" | "en",
) {
  try {
    return displayMoney(amount, currency);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

function formatAnalysisTotals(
  totals: Array<{ currency: string; amount: number }>,
  locale: "ru" | "en",
) {
  return totals
    .map((total) => formatAnalysisMoney(total.amount, total.currency, locale))
    .join(" · ");
}

function formatAnalysisCount(
  count: number,
  enSingular: string,
  enPlural: string,
  locale: "ru" | "en",
) {
  return `${count} ${count === 1 ? enSingular : enPlural}`;
}

function currentProposalState(approval: Proposal) {
  return proposalState(approval, proposalRuntime.value);
}

function currentProposalFeedback(approval: Proposal, russian: boolean) {
  return proposalFeedback(approval, russian, proposalRuntime.value);
}

function invoiceItems(message: AiV2Message) {
  return (message.content.items ?? []).filter(
    (item): item is Record<string, unknown> & { id: string } =>
      item.invoiceAvailable === true && typeof item.id === "string",
  );
}
</script>

<template>
  <div
    v-if="message.role === 'USER'"
    class="message-bubble user-bubble"
  >
    {{ messageText(message) }}
  </div>
  <div v-else class="assistant-copy">
    <section
      v-if="message.content.analysis?.commercialProposal"
      class="completed-analysis"
    >
      <h3>
        {{ "Commercial proposal" }}
      </h3>
      <p>
        {{ message.content.analysis.commercialProposal.customer }} ·
        {{ "Version" }}
        {{ message.content.analysis.commercialProposal.version }}
      </p>
      <p>{{ message.content.analysis.commercialProposal.rationale }}</p>
      <ul>
        <li
          v-for="line in message.content.analysis.commercialProposal.lines"
          :key="line.sku"
        >
          {{ line.name }} ({{ line.sku }}) × {{ line.quantity }} ·
          {{ line.price }} {{ line.currency }}
          {{ "each" }} · {{ line.total }}
          {{ line.currency }} · {{ "Available" }}
          {{ line.available }}
        </li>
      </ul>
      <p v-if="message.content.analysis.commercialProposal.total != null">
        <strong
          >{{ "Total" }}
          {{ message.content.analysis.commercialProposal.total }}
          {{ message.content.analysis.commercialProposal.currency }}</strong
        >
      </p>
      <p v-if="message.content.analysis.commercialProposal.budgetAmount">
        {{ "Budget" }}
        {{ message.content.analysis.commercialProposal.budgetAmount }}
        {{ message.content.analysis.commercialProposal.budgetCurrency }}
      </p>
      <p
        v-if="
          message.content.analysis.commercialProposal.blockedReason ===
          'BUDGET_EXCEEDED'
        "
      >
        {{
          "The proposal exceeds the budget."
        }}
      </p>
      <p
        v-else-if="message.content.analysis.commercialProposal.blockedReason"
      >
        {{
          "The proposal and budget currencies need to be aligned."
        }}
      </p>
      <p v-if="!message.content.analysis.commercialProposal.stockVerified">
        {{
          "Some quantities exceed available stock."
        }}
      </p>
    </section>
    <section
      v-if="hasLegacyAnalysis(message) && message.content.analysis"
      class="completed-analysis"
      :lang="message.content.analysis.locale"
    >
      <p class="analysis-summary">
        {{ displayText(message.content.analysis.summary) }}
      </p>
      <div class="analysis-stats">
        <div class="analysis-stat">
          <strong>{{
            formatAnalysisCount(
              message.content.analysis.purchases.length,
              "item",
              "items",
              message.content.analysis.locale,
            )
          }}</strong>
          <span>{{
            "confirmed by completed orders"
          }}</span>
        </div>
        <div class="analysis-stat">
          <strong>{{
            formatAnalysisCount(
              message.content.analysis.completedOrderCount,
              "completed order",
              "completed orders",
              message.content.analysis.locale,
            )
          }}</strong>
          <span>{{
            "in client history"
          }}</span>
        </div>
        <div class="analysis-stat">
          <strong>{{
            formatAnalysisTotals(
              message.content.analysis.completedTotals,
              message.content.analysis.locale,
            ) || "—"
          }}</strong>
          <span>{{
            "completed order total"
          }}</span>
        </div>
      </div>

      <p class="analysis-muted analysis-period">
        {{
          "Period by order creation date:"
        }}
        {{
          message.content.analysis.period.from
            ? formatDate(message.content.analysis.period.from)
            : "start of available history"
        }}
        —
        {{
          message.content.analysis.period.to
            ? formatDate(message.content.analysis.period.to)
            : "latest available order"
        }}
      </p>

      <section class="analysis-section">
        <h3>
          {{
            "1. Confirmed purchases"
          }}
        </h3>
        <p class="analysis-muted">
          {{ message.content.analysis.recurrenceDefinition }}
        </p>
        <div class="analysis-table-scroll">
          <table class="analysis-table">
            <thead>
              <tr>
                <th>
                  {{
                    "Product / SKU"
                  }}
                </th>
                <th>
                  {{
                    "Observed history"
                  }}
                </th>
                <th>
                  {{
                    "Qty"
                  }}
                </th>
                <th>
                  {{
                    "Unit price"
                  }}
                </th>
                <th>
                  {{
                    "Line total"
                  }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="item in message.content.analysis.purchases"
                :key="item.sku || item.productName"
              >
                <td>
                  <NuxtLink
                    v-if="itemHref(item.productId, 'product')"
                    :to="itemHref(item.productId, 'product')!"
                    class="analysis-product-name analysis-product-link"
                    >{{ displayText(item.productName) }}</NuxtLink
                  >
                  <span v-else class="analysis-product-name">{{
                    displayText(item.productName)
                  }}</span>
                  <span class="analysis-product-sku">{{
                    item.sku || "—"
                  }}</span>
                </td>
                <td>
                  <div class="analysis-observed">
                    <strong>
                      {{ item.completedOrderCount }} /
                      {{
                        message.content.analysis.loadedCompletedOrderCount
                      }}
                    </strong>
                    <small>
                      {{
                        "avg"
                      }}
                      {{ item.averageQuantityPerCompletedOrder }}
                      {{
                        "units/order"
                      }}
                    </small>
                    <small>
                      {{
                        message.content.analysis.loadedCompletedOrderCount < 2
                          ? "recurrence not established"
                          : `${Math.round(item.observedOrderFrequency * 100)}% · ${
                              item.recurringInObservedHistory
                                ? "recurring"
                                : "not recurring"
                            }`
                      }}
                    </small>
                    <small>{{
                      item.lastPurchaseAt
                        ? formatDate(item.lastPurchaseAt)
                        : "—"
                    }}</small>
                  </div>
                </td>
                <td>{{ item.quantity }}</td>
                <td>
                  {{
                    formatAnalysisMoney(
                      item.unitPrice,
                      item.currency,
                      message.content.analysis.locale,
                    )
                  }}
                </td>
                <td>
                  {{
                    formatAnalysisMoney(
                      item.lineTotal,
                      item.currency,
                      message.content.analysis.locale,
                    )
                  }}
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <th colspan="4">
                  {{
                    "Total for listed items"
                  }}
                </th>
                <th>
                  {{
                    formatAnalysisTotals(
                      message.content.analysis.purchasedLineTotals,
                      message.content.analysis.locale,
                    ) || "—"
                  }}
                </th>
              </tr>
            </tfoot>
          </table>
        </div>
        <p class="analysis-order-reference">
          {{
            "Confirmed by orders:"
          }}
          <NuxtLink
            v-for="order in message.content.analysis.completedOrders"
            :key="order.id || order.orderNumber"
            :to="itemHref(order.id, 'order') || '#'"
            class="analysis-order-link"
            >{{ order.orderNumber }}</NuxtLink
          ><span v-if="!message.content.analysis.completedOrders.length">{{
            "no completed orders"
          }}</span>
        </p>
      </section>

      <section class="analysis-section">
        <h3>
          {{
            "2. Overall order history"
          }}
        </h3>
        <p class="analysis-muted">
          {{
            `Total orders: ${message.content.analysis.historyOrderCount}. Additional unique SKUs in non-completed orders: ${message.content.analysis.additionalUniqueSkuCount}.`
          }}
        </p>
        <div class="analysis-status-groups">
          <section
            v-for="group in message.content.analysis.otherOrdersByStatus"
            :key="group.status"
            class="analysis-status-group"
          >
            <header>
              <strong>{{ statusLabel(group.status) }}</strong
              ><span>{{
                formatAnalysisCount(
                  group.orderCount,
                  "order",
                  "orders",
                  message.content.analysis.locale,
                )
              }}</span>
            </header>
            <ul v-if="group.products.length">
              <li
                v-for="product in group.products"
                :key="product.sku || product.productName"
              >
                <span class="analysis-product-identity"
                  ><NuxtLink
                    v-if="itemHref(product.productId, 'product')"
                    :to="itemHref(product.productId, 'product')!"
                    class="analysis-product-name analysis-product-link"
                    >{{ displayText(product.productName) }}</NuxtLink
                  ><strong v-else class="analysis-product-name">{{
                    displayText(product.productName)
                  }}</strong
                  ><small class="analysis-product-sku">{{
                    product.sku || "—"
                  }}</small></span
                >
                <small
                  >{{
                    formatAnalysisCount(
                      product.orderCount,
                      "order",
                      "orders",
                      message.content.analysis.locale,
                    )
                  }}
                  ·
                  {{
                    "requested"
                  }}
                  {{ product.requestedQuantity }}
                  {{
                    "units"
                  }}</small
                >
              </li>
            </ul>
            <p v-else class="analysis-muted">
              {{
                "No additional SKUs in this status."
              }}
            </p>
          </section>
        </div>
      </section>

      <section
        v-if="message.content.analysis.sharedProducts.length"
        class="analysis-section"
      >
        <h3>
          {{
            "3. Products appearing across statuses"
          }}
        </h3>
        <ul class="analysis-overlap-list">
          <li
            v-for="item in message.content.analysis.sharedProducts"
            :key="item.sku || item.productName"
          >
            <span class="analysis-product-identity"
              ><NuxtLink
                v-if="itemHref(item.productId, 'product')"
                :to="itemHref(item.productId, 'product')!"
                class="analysis-product-name analysis-product-link"
                >{{ displayText(item.productName) }}</NuxtLink
              ><strong v-else class="analysis-product-name">{{
                displayText(item.productName)
              }}</strong
              ><small class="analysis-product-sku">{{
                item.sku
              }}</small></span
            >
            <span>{{
              `Purchased in completed orders: ${item.completedQuantity}. Also listed as ${item.nonCompletedStatuses.join(", ")}: ${item.requestedOutsideCompleted} requested; that quantity is excluded from purchases.`
            }}</span>
          </li>
        </ul>
      </section>

      <section class="analysis-section analysis-limitations">
        <h3>
          {{
            "4. Analysis limits"
          }}
        </h3>
        <ul>
          <li
            v-for="limitation in message.content.analysis.limitations"
            :key="limitation"
          >
            {{ limitation }}
          </li>
        </ul>
      </section>

      <section class="analysis-conclusion">
        <h3>
          {{
            "Conclusion"
          }}
        </h3>
        <p>{{ message.content.analysis.conclusion }}</p>
        <small
          >{{
            "Evidence confidence:"
          }}
          {{ message.content.analysis.evidenceAssessment }}</small
        >
      </section>
    </section>
    <template v-else>
      <div
        class="assistant-markdown"
        v-html="markdown.render(messageText(message))"
      />
    </template>
    <p
      v-if="completenessNotice(message)"
      class="result-completeness"
      role="status"
    >
      <i class="bi bi-info-circle" aria-hidden="true" />
      {{ completenessNotice(message) }}
    </p>
    <div v-if="showResultCards(message)" class="result-list">
      <article
        v-for="(item, index) in message.content.items"
        :key="String(item.id ?? index)"
        class="result-card"
      >
        <span class="result-index">{{
          String(index + 1).padStart(2, "0")
        }}</span>
        <div class="result-main">
          <NuxtLink
            v-if="
              message.content.kind === 'orders' &&
              typeof item.orderNumber === 'string' &&
              itemHref(item.id, 'order')
            "
            :to="itemHref(item.id, 'order')!"
            class="result-record-link"
            >{{ item.orderNumber ?? "Order" }}</NuxtLink
          >
          <NuxtLink
            v-else-if="
              ['product', 'products'].includes(String(message.content.kind)) &&
              itemHref(item.id, 'product')
            "
            :to="itemHref(item.id, 'product')!"
            class="result-record-link"
            >{{ item.name ?? item.sku ?? "Product" }}</NuxtLink
          >
          <strong v-else>{{
            item.name ??
            item.companyName ??
            item.orderNumber ??
            item.sku ??
            "Business record"
          }}</strong>
          <small v-if="item.sku && item.name !== item.sku">{{
            item.sku
          }}</small>
        </div>
        <div class="result-facts">
          <span v-if="item.price !== undefined"
            >{{ item.price }} {{ item.currency }}
            <small>{{
              String(item.priceType ?? "").toLowerCase()
            }}</small></span
          >
          <span v-if="item.totalAmount !== undefined" class="result-total"
            >{{ item.totalAmount }} {{ item.currency }}</span
          >
          <span v-if="item.quantity !== undefined"
            >{{ item.quantity }} units</span
          >
          <span v-if="item.requestedQuantity !== undefined"
            >{{ item.requestedQuantity }} requested</span
          >
          <span v-if="item.unitPrice !== undefined"
            >{{ item.unitPrice }} {{ item.currency }} each</span
          >
          <span v-if="item.availableQuantity !== undefined"
            >{{ item.availableQuantity }} available</span
          >
          <strong v-if="item.insufficientStock" class="stock-warning"
            >Insufficient stock</strong
          >
          <OrderStatus v-if="item.status && message.content.kind === 'orders'" :value="String(item.status)" />
          <span
            v-else-if="item.status"
            class="result-status"
            :class="`status-${String(item.status).toLowerCase()}`"
            >{{ String(item.status).replaceAll("_", " ") }}</span
          >
        </div>
        <p v-if="message.content.kind === 'orders' && 'internalNotes' in item">
          {{ "Internal note" }} ·
          {{ item.internalNotes || "—" }}
        </p>
        <ul
          v-if="
            message.content.kind === 'orders' && itemRecords(item.items).length
          "
          class="result-order-lines"
        >
          <li
            v-for="(line, lineIndex) in itemRecords(item.items)"
            :key="String(line.productId ?? line.sku ?? lineIndex)"
          >
            <NuxtLink
              v-if="itemHref(line.productId, 'product')"
              :to="itemHref(line.productId, 'product')!"
              class="result-order-product"
              >{{ line.productName ?? line.sku ?? "Product" }}</NuxtLink
            >
            <span v-else class="result-order-product">{{
              line.productName ?? line.sku ?? "Product"
            }}</span>
            <small
              >{{ line.sku }} · {{ line.quantity }} × {{ line.unitPrice }}
              {{ item.currency }}</small
            >
          </li>
        </ul>
      </article>
    </div>
    <div
      v-for="invoice in invoiceItems(message)"
      :key="`invoice-${invoice.id}`"
      class="approval-card"
    >
      <button
        class="approval-button"
        :disabled="invoiceBusy !== null"
        @click="emit('download-invoice', String(invoice.id))"
      >
        {{
          invoiceBusy === invoice.id
            ? "Preparing…"
            : "Download invoice PDF"
        }}
      </button>
      <small v-if="invoiceErrors[String(invoice.id)]" role="status">{{
        invoiceErrors[String(invoice.id)]
      }}</small>
    </div>
    <div
      v-if="message.content.approval"
      class="approval-card"
      :class="`proposal-${currentProposalState(message.content.approval).toLowerCase()}`"
    >
      <template
        v-if="
          ['PENDING', 'PROCESSING'].includes(
            currentProposalState(message.content.approval),
          )
        "
      >
        <AiApprovalPreview
          v-if="message.content.approval.preview"
          :preview="message.content.approval.preview"
          :russian="approvalLocaleRussian"
          :pending="
            currentProposalState(message.content.approval) === 'PENDING'
          "
        />
        <strong v-else>{{
          message.content.analysis?.draftProposal?.customer || "Draft order"
        }}</strong>
      </template>
      <div v-else class="proposal-result-heading">
        <i
          class="bi"
          :class="
            currentProposalState(message.content.approval) === 'COMPLETED'
              ? 'bi-check-circle'
              : currentProposalState(message.content.approval) === 'REJECTED'
                ? 'bi-x-circle'
                : 'bi-info-circle'
          "
          aria-hidden="true"
        />
        <strong>{{
          message.content.approval.preview
            ? approvalAction(
                message.content.approval.preview.tool,
                approvalLocaleRussian,
              )
            : "Create draft order"
        }}</strong>
      </div>
      <p class="proposal-feedback" role="status">
        <strong
          >{{
            proposalLabels[
              currentProposalState(message.content.approval)
            ][0]
          }}.</strong
        >
        {{
          currentProposalFeedback(
            message.content.approval,
            approvalLocaleRussian,
          )
        }}
      </p>
      <div
        v-if="currentProposalState(message.content.approval) === 'PENDING'"
        class="proposal-actions"
      >
        <button
          class="approval-button"
          :disabled="Boolean(approvalBusy)"
          @click="
            emit(
              'request-approval',
              message.content.approval,
              approvalLocaleRussian,
            )
          "
        >
          {{
            proposalButtonLabel(
              message.content.approval,
              approvalLocaleRussian,
            )
          }}
        </button>
        <button
          class="approval-reject"
          :disabled="Boolean(approvalBusy)"
          @click="emit('reject-approval', message.content.approval)"
        >
          {{
            "Reject proposal"
          }}
        </button>
      </div>
      <button
        v-if="
          currentProposalState(message.content.approval) ===
            'OUTCOME_UNKNOWN' && !message.content.approval.preview
        "
        class="approval-reject"
        :disabled="Boolean(approvalBusy)"
        @click="emit('reconcile-approval', message.content.approval)"
      >
        {{
          "Check result"
        }}
      </button>
      <details
        v-if="
          !['PENDING', 'PROCESSING'].includes(
            currentProposalState(message.content.approval),
          ) && message.content.approval.preview
        "
        class="proposal-details"
      >
        <summary>View affected items</summary>
        <AiApprovalPreview
          :preview="message.content.approval.preview"
          :russian="approvalLocaleRussian"
          :pending="false"
        />
      </details>
      <small
        v-if="approvalResults[message.content.approval.id]"
        role="alert"
        >{{ approvalResults[message.content.approval.id] }}</small
      >
    </div>
  </div>
</template>
