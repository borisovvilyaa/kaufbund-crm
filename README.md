# Kaufbund CRM

**TypeScript · Vue 3 · Prisma · PostgreSQL**

How do you answer “What does this customer buy most often?” when the assistant has only seen the first page of orders?

Kaufbund calculates purchase statistics in the database. The assistant can then report totals across the matching orders and explain when it has only seen a sample of the products. If a staff member requests a change, the CRM shows the proposed edits for review.

This repository contains selected source files adapted from the CRM. The AI utilities run in isolation. The database and Vue examples show integration points in the larger application.

## Read the code

| Question | Implementation |
| --- | --- |
| Which orders count? | [Order analysis](orders/order-dataset-analytics.ts) separates completed purchases from other statuses and keeps totals in their original currencies. |
| Can the assistant continue a query? | [Dataset checkpoints](ai/ai-dataset-checkpoints.ts) preserve filters and the next cursor. Expired checkpoints and those with different permissions are skipped. |
| What appears while a response streams? | [Answer preview](ai/ai-live-text.ts) decodes the visible text prefix and stops at incomplete escape sequences. |
| What will the staff member see? | [Approval preview](review/AiApprovalPreview.vue) compares the original and proposed order side by side, including quantities, totals and notes. |

## A small example

Imagine four completed orders. Two contain the same product, with three units in each. The two averages answer different questions.

| Metric | Calculation | Result |
| --- | --- | --- |
| Units per completed order | 6 ÷ 4 | 1.5 |
| Units when the product was purchased | 6 ÷ 2 | 3 |

The [query](orders/order-dataset-analytics.ts) returns both values. It also reports whether the product list is complete, independently of whether the order totals are complete.

## Run the tests

With Node.js 24 or later, run the following from the repository root. No package installation, database or API key is required.

```sh
npm test
```

[Three tests](ai/crm.test.ts) cover permission changes and expiry, cursor removal after the final page, and partial JSON responses.

## Integration notes

- **Orders** expects a generated Prisma client and a transaction from the host application. The caller must enforce the same authorized scope for the Prisma and SQL filters.
- **Review** accepts a preview, a pending flag and an optional product lookup supplied by the host. The component displays a proposal. Authorization and execution stay on the server.
- **AI** assumes checkpoints are stored per user and conversation. Matching permissions alone cannot establish ownership.
