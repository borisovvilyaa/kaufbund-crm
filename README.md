# Kaufbund CRM

[![CI](https://github.com/borisovvilyaa/kaufbund-crm/actions/workflows/ci.yml/badge.svg)](https://github.com/borisovvilyaa/kaufbund-crm/actions/workflows/ci.yml)

**Nuxt · Vue 3 · TypeScript · NestJS · PostgreSQL · Prisma · OpenAI Agents SDK**

**Portfolio project · Noncommercial use.** Kaufbund CRM is not for sale. The project's original code is shared under the [PolyForm Noncommercial License 1.0.0](LICENSE): personal study and noncommercial use are allowed; commercial use requires separate permission. Third-party dependencies remain under their own licenses.

Kaufbund is a wholesale CRM for the people who take repeat orders, check inventory and manage customer accounts. A sales rep can look up a buyer’s last purchase, check what is available today and prepare a new order. The optional AI assistant works with those same records through tools defined by the backend.

[Product tour](#product-tour) · [AI tools](#how-the-assistant-works) · [Local installation](#local-installation) · [Architecture](#architecture) · [Source guide](#source-guide)

![Kaufbund overview with order queues, recent customers and stock alerts](docs/screens/dashboard.png)

## Product tour

The screenshots come from a local workspace with 12 fictional buyers, 12 products and 165 orders. Select an image to inspect the full screen.

| [![Order list showing draft, confirmed and completed orders](docs/screens/orders.png)](docs/screens/orders.png) | [![Stock levels and reorder thresholds](docs/screens/inventory.png)](docs/screens/inventory.png) |
| --- | --- |
| **Orders** · Find a customer’s draft, check its value and track it through completion. | **Inventory** · See which items are running low before promising a delivery. |

[![Sales trends, completed orders and average order value compared with the previous period](docs/screens/analytics.png)](docs/screens/analytics.png)

**Sales analytics** · Compare two periods to see whether growth came from more completed orders or a higher average order value. In this example, revenue rose 51.4% while average order value fell 1.9%.

## How the assistant works

> Studio Alba needs 60 bags of Espresso Roma. Do we have enough?

This is the staged request from the BeatSync demo. The animation uses its demo data: 86 bags in stock, a price of $18 per bag, a $1,080 total and order **#010488**. It is an explainer render, not a live CRM session.

### One possible tool path

The model does not run a fixed sequence. It selects tools at runtime from the prompt, conversation context, returned records and staff permissions. For this request, one possible path is to find the customer and product, check live inventory and prepare a server-calculated order preview.

![Full Kaufbund BeatSync animation, from the Studio Alba stock check through order confirmation and invoice](docs/screens/ai-tool-flow.gif)

`search_clients` and `search_products` resolve names to CRM records. `get_inventory` reads current stock. `prepare_draft_order` then checks the active business customer, product availability and business price, and calculates the order total on the server. It prepares a proposal; the rep must approve it before the CRM order is created. Stock is not reserved by the preview. After approval, the CRM can create the order and invoice shown in the demo.

For quote-only work, the separate [commercial proposal tool](backend/src/ai-platform/tools/ai-commercial-proposal.service.ts) saves a version through the [conversation working-object store](backend/src/ai-platform/tools/ai-working-objects.service.ts). A follow-up can revise that proposal without changing order history or creating an order.

### Who decides what the agent can do?

![AI administration showing tool versions, risk levels, required permissions and allowed output fields](docs/screens/ai-admin.png)

The local database contained **57 enabled tool definitions** when these screenshots were taken. Each user gets a narrower selection based on permissions and runtime settings.

- **Tool registration.** The [registry](backend/src/ai-platform/tools/ai-tool-registry.service.ts) pairs enabled database definitions with handlers implemented in TypeScript. The [SDK runner](backend/src/ai-platform/orchestration/ai-sdk-runner.ts) handles model turns and tool calls.
- **Access checks.** The [executor](backend/src/ai-platform/tools/ai-tool-executor.service.ts) validates arguments and reads current grants for each call. Checking stock and adjusting stock require different permissions. A run-specific key helps identify repeated calls during retries.
- **Delegation.** When enabled, [delegate_tasks](backend/src/ai-platform/orchestration/ai-delegation.ts) lets the parent split independent checks across workers. Each child receives selected tools, context, working object keys and a call allowance. A child cannot approve a CRM write.
- **Large results.** [Checkpoints](backend/src/ai-platform/orchestration/ai-dataset-checkpoints.ts) let the assistant resume a paginated query. A changed permission set invalidates the continuation. [Order aggregates](backend/src/orders/order-dataset-analytics.ts) distinguish full totals from a partial product list.
- **Review and recovery.** The [approval service](backend/src/ai-platform/approvals/ai-approval.service.ts) checks permissions again. For edits with a calculated preview, it recomputes the result and requests a fresh proposal if prices or records changed. The [task worker](backend/src/ai-platform/tasks/ai-task-worker.service.ts) can reclaim an expired lease after an interruption.

**Local defaults.** The AI workspace requires explicit `ai.use` access. Administration requires `ai.manage`. The [seeded owner role](backend/src/common/constants/permissions.ts) excludes both. Platform enablement, the budget policy, the emergency stop and provider data sharing are separate controls. The screenshots use a local test account with explicit grants and no external model connection.

## Local installation

Use Node.js 24.15+ or 26, npm, Git and a fresh local PostgreSQL database. The commands below use Bash or Zsh. No provider account is needed for core CRM features.

```sh
git clone https://github.com/borisovvilyaa/kaufbund-crm.git
cd kaufbund-crm
```

**1. Prepare PostgreSQL.** If you already have a local database, set `DATABASE_URL` to its connection URL. Otherwise start a dedicated database with Docker and a randomly generated password.

```sh
DB_PASSWORD=$(node -p "require('node:crypto').randomBytes(24).toString('hex')")
docker run -d --name kaufbund-postgres -p 127.0.0.1:55439:5432 \
  -e POSTGRES_DB=kaufbund -e POSTGRES_PASSWORD="$DB_PASSWORD" \
  -v kaufbund-data:/var/lib/postgresql/data postgres:17
export DATABASE_URL="postgresql://postgres:$DB_PASSWORD@127.0.0.1:55439/kaufbund"
```

**2. Build the CRM.** Once PostgreSQL is ready, run the setup from the repository root.

```sh
npm run setup
```

Setup installs both locked dependency trees, builds the API and UI, applies migrations and seeds categories, roles and permissions. It saves the local connection URL and a new session secret in the ignored file `backend/.env`. Keep that file private.

**3. Create the first owner.** Save the generated password in your password manager. Run this step once.

```sh
OWNER_PASSWORD=$(node -p "require('node:crypto').randomBytes(18).toString('hex')")
OWNER_EMAIL=owner@example.com OWNER_PASSWORD="$OWNER_PASSWORD" npm run owner
printf 'Local owner password: %s\n' "$OWNER_PASSWORD"
unset OWNER_PASSWORD DB_PASSWORD DATABASE_URL
npm start
```

Open [the staff workspace](http://127.0.0.1:35898) and sign in as `owner@example.com`. Create a customer, add a product and open **Orders → New order**. The [API explorer](http://127.0.0.1:35897/api/docs) runs separately.

Stop both processes with Ctrl+C. For a later session, start your database again (`docker start kaufbund-postgres` for the Docker example), then run `npm start`. Run `npm test` after setup to execute the focused examples and backend unit tests.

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

## How a proposed edit works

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

**Optional services.** Media uploads need your own S3 bucket, credentials and HTTPS CDN URL. AI is off by default. Live provider access requires your own key, model, provider controls and data retention decisions. Review [configuration](backend/src/config/configuration.ts), [provider access](backend/src/ai-platform/ai-platform-availability.service.ts) and [storage validation](backend/src/config/env.validation.ts) before enabling integrations. Use synthetic data for experiments.

## Source guide

| Start here | What to look for |
| --- | --- |
| [Staff workspace](admin/app/pages) | Orders, inventory, customer records and analytics |
| [Order service](backend/src/orders/orders.service.ts) | How the API handles an order across its lifecycle |
| [Database schema](backend/prisma/schema.prisma) | Relations between customers, products, staff and orders |
| [AI orchestration](backend/src/ai-platform/orchestration/ai-orchestrator.service.ts) | Task execution and tool selection |
| [Approval preview](admin/app/components/AiApprovalPreview.vue) and [approval service](backend/src/ai-platform/approvals/ai-approval.service.ts) | How a proposed change moves from review to execution |
| [AI checkpoint tests](backend/src/ai-platform/orchestration/ai-dataset-checkpoints.spec.ts) | Resume paginated CRM queries under the original permission grants |

The local edition includes the staff application and its backend. The storefront, production infrastructure, private data and deployment workflows are outside this repository.

P.S. Kaufbund is also my diploma project.
