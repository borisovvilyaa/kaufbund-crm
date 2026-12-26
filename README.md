# Kaufbund CRM

**Wholesale CRM for repeat orders, inventory and sales analytics.** An optional AI assistant checks stock and prepares orders for staff approval.

**[▶ Watch the 36-second demo](https://cdn.jsdelivr.net/gh/borisovvilyaa/kaufbund-crm@0b5ab11/docs/media/kaufbund-order.mp4)** · [Product tour](#product-tour) · [Run locally](#local-installation) · [Architecture](#architecture) · [Source guide](#source-guide)

`Nuxt` `Vue` `TypeScript` `NestJS` `PostgreSQL` `Prisma` `OpenAI Agents SDK` [![CI](https://github.com/borisovvilyaa/kaufbund-crm/actions/workflows/ci.yml/badge.svg)](https://github.com/borisovvilyaa/kaufbund-crm/actions/workflows/ci.yml)

As the sole developer, I designed the database schema and built the pricing engine, staff workspace and AI tools.

![Kaufbund overview with order queues, recent customers and stock alerts](docs/screens/dashboard.png)

## Product tour

Explore 12 fictional buyers, 12 products and 165 orders. [Follow an order](#follow-an-order) or [see how the assistant works](#how-the-assistant-works).

| [![Order list showing draft, confirmed and completed orders](docs/screens/orders.png)](docs/screens/orders.png) | [![Stock levels and reorder thresholds](docs/screens/inventory.png)](docs/screens/inventory.png) |
| --- | --- |
| **Orders** · Find a customer’s draft, check its value and track it through completion. | **Inventory** · See which items are running low before promising a delivery. |

[![Sales trends, completed orders and average order value compared with the previous period](docs/screens/analytics.png)](docs/screens/analytics.png)

**Sales analytics** · Compare completed orders and average order value to see what drove a change in revenue.

## Follow an order

Open **Orders → New order**, select **Studio Alba** and add two bags of **Espresso Roma** at $18 each.

[![New order for Studio Alba with two bags at $18 each](docs/screens/new-order.png)](docs/screens/new-order.png)

| Action | Available bags | What happens |
| --- | ---: | --- |
| Create draft | 86 | The API saves a $36 order. The buyer has no stock reservation. |
| Confirm order | 84 | The API checks availability and records the stock movement in a transaction. |
| Cancel order | 86 | The API returns the two bags to inventory and keeps the cancelled order. |

Another rep can sell stock while a draft is open. The [API](backend/src/orders/order-lifecycle.service.ts) rechecks availability at confirmation. The [Playwright test](admin/e2e/orders.spec.ts) verifies the $36 total and each stock movement.

Cancellation and deletion have different effects. Deleting a confirmed order leaves stock unchanged. Completed orders are locked.

## How the assistant works

Can Studio Alba get 60 bags of Espresso Roma today? Kaufbund AI checks stock and prepares a **$1,080 order** for staff review. Once the rep confirms the order, **26 bags** remain available.

[![Watch the Studio Alba demo from stock check to invoice](docs/screens/ai-order.png)](https://cdn.jsdelivr.net/gh/borisovvilyaa/kaufbund-crm@0b5ab11/docs/media/kaufbund-order.mp4)

[Watch the demo · 36 seconds · 60 fps · MP4](https://cdn.jsdelivr.net/gh/borisovvilyaa/kaufbund-crm@0b5ab11/docs/media/kaufbund-order.mp4) · Simulated chat and AI responses, with screens and an invoice from the local demo.

<details>
<summary><strong>Technical implementation</strong></summary>

### From request to approval

| Step | What the backend does |
| --- | --- |
| Identify records | `search_clients` and `search_products` resolve names to IDs. |
| Check availability | `get_inventory` reads current stock. A preview reserves nothing. |
| Calculate the proposal | [`prepare_draft_order`](backend/src/ai-platform/tools/ai-business-tools.service.ts) checks the buyer and product, applies the business price and calculates the total. |
| Approve and confirm | The [approval service](backend/src/ai-platform/approvals/ai-approval.service.ts) rechecks access and the proposal before creating a draft. The [order service](backend/src/orders/order-lifecycle.service.ts) checks stock again at confirmation. |

With a live model, the [SDK runner](backend/src/ai-platform/orchestration/ai-sdk-runner.ts) lets the agent choose tools at runtime. The [executor](backend/src/ai-platform/tools/ai-tool-executor.service.ts) validates arguments and current permissions on every call. [Delegated tasks](backend/src/ai-platform/orchestration/ai-delegation.ts) cannot approve writes.

![Tool permissions and risk levels in the AI admin panel](docs/screens/ai-admin.png)

AI is off by default. The [seeded owner role](backend/src/common/constants/permissions.ts) excludes both `ai.use` and `ai.manage`. Provider access and spending controls require separate configuration.

</details>

## Local installation

Install Git and OpenSSL, then start Docker with Compose support. These commands create a local workspace with fictional data. AI is off by default.

```sh
git clone https://github.com/borisovvilyaa/kaufbund-crm.git
cd kaufbund-crm
sh scripts/local-demo.sh
```

Sign in at [127.0.0.1:35898](http://127.0.0.1:35898) with `owner@example.com` and the printed password. Save it for the next run.

[Installation and tests](docs/installation.md) · [Setup without Docker](docs/installation.md#direct-local-development) · [Deployment considerations](docs/deployment.md)

## Architecture

```mermaid
flowchart LR
  A[Staff browser] --> B[Nuxt workspace]
  B -->|Same-origin API proxy| C[NestJS API]
  C --> D[Orders and inventory]
  C --> E[AI task worker]
  E -->|Scoped tools| D
  D --> F[(PostgreSQL)]
  E --> F
  E -. Optional .-> G[Model provider]
  C -. Media .-> H[S3 storage]
```

<details>
<summary><strong>How a proposed edit works</strong></summary>

```mermaid
sequenceDiagram
  actor Staff
  participant UI as Vue workspace
  participant API as CRM API
  participant Agent as AI worker
  Staff->>UI: Request an order change
  UI->>API: Submit request
  API->>Agent: Start a scoped task
  Agent-->>UI: Return a proposed change via the API
  UI-->>Staff: Show original and proposed totals
  alt Staff approves
    Staff->>API: Confirm the proposal
    API->>API: Check permissions and apply the change
  else Staff declines
    Staff->>API: Reject the proposal
  end
```

</details>

## Source guide

| Start here | What to look for |
| --- | --- |
| [Staff workspace](admin/app/pages) | Orders, inventory, customer records and analytics |
| [Order service](backend/src/orders/orders.service.ts) | How the API handles an order across its lifecycle |
| [Database schema](backend/prisma/schema.prisma) | Relations between customers, products, staff and orders |
| [AI orchestration](backend/src/ai-platform/orchestration/ai-orchestrator.service.ts) | Task execution and tool selection |
| [Approval preview](admin/app/components/AiApprovalPreview.vue) and [approval service](backend/src/ai-platform/approvals/ai-approval.service.ts) | How a proposed change moves from review to execution |
| [AI checkpoint tests](backend/src/ai-platform/orchestration/ai-dataset-checkpoints.spec.ts) | Resume paginated CRM queries under the original permission grants |

## About the project

Kaufbund is my diploma project. This portfolio edition includes the staff workspace and API with fictional data. The storefront and production infrastructure are private.

## License

[PolyForm Noncommercial 1.0.0](LICENSE) covers the original code. Commercial use requires separate permission. Third-party dependencies retain their own licenses.
