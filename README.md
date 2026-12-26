# Kaufbund CRM

[![CI](https://github.com/borisovvilyaa/kaufbund-crm/actions/workflows/ci.yml/badge.svg)](https://github.com/borisovvilyaa/kaufbund-crm/actions/workflows/ci.yml)

**A wholesale CRM for repeat orders, inventory and sales analysis.** Sales reps can check a buyer’s history, quote their business price and confirm an order against available stock. An optional AI assistant can prepare a draft for staff review.

I built Kaufbund as my diploma project and was its sole developer. I designed the PostgreSQL schema, implemented the NestJS API and Nuxt workspace in TypeScript, and built the assistant with the OpenAI Agents SDK.

[Product tour](#product-tour) · [Run locally](#local-installation) · [Order walkthrough](#follow-an-order) · [AI tools](#how-the-assistant-works) · [Architecture](#architecture) · [Source guide](#source-guide)

![Kaufbund overview with order queues, recent customers and stock alerts](docs/screens/dashboard.png)

**Local portfolio edition** · Includes fictional data and runs without a model key. See [deployment considerations](docs/deployment.md) before hosting it. [Noncommercial license](LICENSE).

## Product tour

The screenshots come from a local workspace with 12 fictional buyers, 12 products and 165 orders. Select an image to inspect the full screen.

| [![Order list showing draft, confirmed and completed orders](docs/screens/orders.png)](docs/screens/orders.png) | [![Stock levels and reorder thresholds](docs/screens/inventory.png)](docs/screens/inventory.png) |
| --- | --- |
| **Orders** · Find a customer’s draft, check its value and track it through completion. | **Inventory** · See which items are running low before promising a delivery. |

[![Sales trends, completed orders and average order value compared with the previous period](docs/screens/analytics.png)](docs/screens/analytics.png)

**Sales analytics** · Compare two periods to see whether growth came from more completed orders or a higher average order value. In this example, revenue rose 51.4% while average order value fell 1.9%.

## Follow an order

After loading the demo, open **Orders → New order**, choose **Studio Alba** and add two bags of **Espresso Roma**. The API calculates the total from the customer’s business price of $18 per bag.

[![New order for Studio Alba with two bags at $18 each](docs/screens/new-order.png)](docs/screens/new-order.png)

| Action | Available bags | What happens |
| --- | ---: | --- |
| Create draft | 86 | The API saves a $36 order. The buyer has no stock reservation. |
| Confirm order | 84 | The API checks availability and records the stock movement in a transaction. |
| Cancel order | 86 | The API returns the two bags to inventory and keeps the cancelled order. |

**Why confirmation matters.** Another rep can sell the same stock while a draft is open. The [order lifecycle service](backend/src/orders/order-lifecycle.service.ts) checks the quantity again and rejects a conflicting update. The [Playwright test](admin/e2e/orders.spec.ts) verifies the price and all three stock levels through the running application.

Cancellation and deletion have different effects. Deleting a confirmed order leaves stock unchanged. Completed orders are locked.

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
docker compose up --build --wait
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
printf 'Local password: %s\n' "$OWNER_PASSWORD"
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
printf 'Local password: %s\n' "$OWNER_PASSWORD"
npm run demo
npm start
```

Open the UI at [http://127.0.0.1:35898](http://127.0.0.1:35898). The API explorer is at [http://127.0.0.1:35897/api/docs](http://127.0.0.1:35897/api/docs).

### End-to-end test

Use a disposable local database with the demo loaded and both apps running. The test creates a cancelled order. For a Compose-only installation, run `npm --prefix admin ci` on the host first. In a new terminal, set `OWNER_PASSWORD` to the password from setup.

```sh
cd admin
npm exec -- playwright install chromium
cd ..
E2E_OWNER_EMAIL=owner@example.com E2E_OWNER_PASSWORD="$OWNER_PASSWORD" npm run e2e
```

The scenario signs in, creates a two-bag Espresso Roma order for Studio Alba, confirms it, checks the server-calculated `$36.00` total and cancels it to verify that stock returns to its starting level. `npm run e2e` expects the API and UI to be running on the documented local ports.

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

## License

Kaufbund CRM is a portfolio project and is not for sale. The original code is shared under the [PolyForm Noncommercial License 1.0.0](LICENSE). Commercial use requires separate permission. Third-party dependencies retain their own licenses.
