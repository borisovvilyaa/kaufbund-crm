# Kaufbund CRM

[![CI](https://github.com/borisovvilyaa/kaufbund-crm/actions/workflows/ci.yml/badge.svg)](https://github.com/borisovvilyaa/kaufbund-crm/actions/workflows/ci.yml)

**Nuxt · Vue 3 · TypeScript · NestJS · PostgreSQL · Prisma · OpenAI Agents SDK**

**Portfolio project · Noncommercial use.** Kaufbund CRM is not for sale. The project's original code is shared under the [PolyForm Noncommercial License 1.0.0](LICENSE): personal study and noncommercial use are allowed; commercial use requires separate permission. Third-party dependencies remain under their own licenses.

Kaufbund is a wholesale CRM for the people who take repeat orders, check inventory and manage customer accounts. A sales rep can look up a buyer’s last purchase, check what is available today and prepare a new order. The optional AI assistant works with those same records through tools defined by the backend.

[Technical decisions](#technical-decisions) · [Product tour](#product-tour) · [AI tools](#how-the-assistant-works) · [Local setup](#local-installation) · [Architecture](#architecture) · [Source guide](#source-guide)

## Technical decisions

- **The server calculates order prices and totals.** The UI sends customer, product and quantity selections; the API resolves the business price and stores the calculated amount in the order.
- **AI writes go through a review step.** A proposal does not change order history. On approval, the backend checks current permissions and recalculates the preview before it creates the draft order. Stock is deducted when the order is confirmed.
- **Every AI tool call checks access at runtime.** The executor validates tool arguments and reads the staff member’s current grants before dispatching a handler.

**Author contribution:** I am the sole developer of Kaufbund CRM. I designed and built the entire application, from the Nuxt/Vue frontend and NestJS API to the PostgreSQL data model and business logic. I also implemented the AI assistant with the OpenAI Agents SDK, including tool orchestration, agent delegation, runtime permission checks, human approval workflows, and automated testing and CI.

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

The animation shows a staged example using the same figures as the demo dataset: 86 bags in stock, a business price of $18 per bag and a $1,080 proposal for 60 bags. It is an explainer render; it does not show a live CRM session.

### One possible tool path

The model does not run a fixed sequence. It selects tools at runtime from the prompt, conversation context, returned records and staff permissions. For this request, one possible path is to find the customer and product, check live inventory and prepare a server-calculated order preview.

![Animated example of the assistant checking Studio Alba's stock request, preparing a 60-bag proposal and showing an invoice](docs/screens/ai-tool-flow.gif)

`search_clients` and `search_products` resolve names to CRM records. `get_inventory` reads current stock. `prepare_draft_order` checks the active business customer, product availability and business price, then calculates the order total on the server. This call prepares a proposal; the rep must approve it before the CRM creates a draft order. The preview does not reserve stock. Stock changes when the order moves from `DRAFT` to `CONFIRMED`.

For quote-only work, the separate [commercial proposal tool](backend/src/ai-platform/tools/ai-commercial-proposal.service.ts) saves a version through the [conversation working-object store](backend/src/ai-platform/tools/ai-working-objects.service.ts). A follow-up can revise that proposal without changing order history or creating an order.

### Who decides what the agent can do?

![AI administration showing tool versions, risk levels, required permissions and allowed output fields](docs/screens/ai-admin.png)

Enabled tool definitions are stored in the database. The tool executor narrows the available calls using the current user's permissions and runtime settings.

- **Tool registration.** The [registry](backend/src/ai-platform/tools/ai-tool-registry.service.ts) pairs enabled database definitions with handlers implemented in TypeScript. The [SDK runner](backend/src/ai-platform/orchestration/ai-sdk-runner.ts) handles model turns and tool calls.
- **Access checks.** The [executor](backend/src/ai-platform/tools/ai-tool-executor.service.ts) validates arguments and reads current grants for each call. Checking stock and adjusting stock require different permissions. A run-specific key helps identify repeated calls during retries.
- **Delegation.** When enabled, [delegate_tasks](backend/src/ai-platform/orchestration/ai-delegation.ts) lets the parent split independent checks across workers. Each child receives selected tools, context, working object keys and a call allowance. A child cannot approve a CRM write.
- **Large results.** [Checkpoints](backend/src/ai-platform/orchestration/ai-dataset-checkpoints.ts) let the assistant resume a paginated query. A changed permission set invalidates the continuation. [Order aggregates](backend/src/orders/order-dataset-analytics.ts) distinguish full totals from a partial product list.
- **Review and recovery.** The [approval service](backend/src/ai-platform/approvals/ai-approval.service.ts) checks permissions again. For edits with a calculated preview, it recomputes the result and requests a fresh proposal if prices or records changed. The [task worker](backend/src/ai-platform/tasks/ai-task-worker.service.ts) can reclaim an expired lease after an interruption.

**Local defaults.** The AI workspace requires explicit `ai.use` access. Administration requires `ai.manage`. The [seeded owner role](backend/src/common/constants/permissions.ts) excludes both. Platform enablement, the budget policy, the emergency stop and provider data sharing are separate controls. The Docker Compose example leaves AI V2 and provider access disabled.

## Local installation

Use Node.js 24.15+ or 26, npm, Git and Docker Compose. The commands below use Bash or Zsh. The core CRM does not need a model provider or S3 account.

```sh
git clone https://github.com/borisovvilyaa/kaufbund-crm.git
cd kaufbund-crm
```

### Docker Compose

```sh
cp .env.example .env
```

Generate two independent values with `openssl rand -hex 32` and `openssl rand -hex 48`, then set them as `POSTGRES_PASSWORD` and `JWT_SECRET` in `.env`. Compose explains which value is missing if either is blank. Then start the database, API and admin UI:

```sh
docker compose up --build -d
```

The services bind only to `127.0.0.1`: the UI is at [http://127.0.0.1:35898](http://127.0.0.1:35898), and the API health endpoint is at [http://127.0.0.1:35897/api/health](http://127.0.0.1:35897/api/health). The API applies migrations and seeds base roles and permissions when it starts. PostgreSQL is available only inside the Compose network.

Create an owner once and keep the generated password for sign-in and E2E tests:

```sh
OWNER_PASSWORD=$(openssl rand -hex 24)
docker compose exec -T \
  -e OWNER_EMAIL=owner@example.com \
  -e OWNER_PASSWORD="$OWNER_PASSWORD" \
  -e OWNER_FIRST_NAME=Owner \
  -e OWNER_LAST_NAME=Admin \
  api npm run create-owner
```

Load the deterministic fictional customers, products and order history:

```sh
docker compose exec -T \
  -e NODE_ENV=development \
  -e ALLOW_DOCKER_DATABASE_HOST=true \
  api npm run demo
```

The demo command is safe to repeat and only refreshes its own generated demo records. Open the UI and sign in with `owner@example.com`. Stop the local stack with `docker compose down`; its PostgreSQL volume is kept for the next run. The API explorer is enabled in the direct local development setup below; the Compose API runs in production mode and does not expose Swagger.

### Direct local development

Use a fresh local PostgreSQL database, set `DATABASE_URL` to its connection URL and run setup from the repository root:

```sh
npm run setup
```

Setup installs both locked dependency trees, builds the API and UI, applies migrations and seeds categories, roles and permissions. It stores `DATABASE_URL` and a generated session secret in the ignored file `backend/.env`.

Create an owner, load the demo data and start the apps:

```sh
OWNER_PASSWORD=$(openssl rand -hex 24)
OWNER_EMAIL=owner@example.com OWNER_PASSWORD="$OWNER_PASSWORD" npm run owner
npm run demo
npm start
```

Open the UI at [http://127.0.0.1:35898](http://127.0.0.1:35898). The API explorer is at [http://127.0.0.1:35897/api/docs](http://127.0.0.1:35897/api/docs).

### End-to-end test

Start the Compose stack and create an owner first, or start the direct local setup. Install Chromium once, then provide that owner's credentials:

```sh
cd admin
npm exec -- playwright install chromium
cd ..
E2E_OWNER_EMAIL=owner@example.com E2E_OWNER_PASSWORD="$OWNER_PASSWORD" npm run e2e
```

The scenario signs in, creates a two-bag Espresso Roma order for Studio Alba, confirms it, checks the server-calculated `$36.00` total and verifies that stock drops by two. `npm run e2e` expects the API and UI to be running on the documented local ports.

Run the backend unit tests at the repository root with `npm test`.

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
