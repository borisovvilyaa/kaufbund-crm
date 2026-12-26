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

Studio Alba wants 60 bags of Espresso Roma. The assistant checks availability and prepares a **$1,080 order** for review. Staff approve the proposal to create a draft, then confirm the order. Confirmation takes available stock from **86 to 26 bags**.

[![Watch the 36-second demo of the four tool calls and the Studio Alba order preview](docs/screens/ai-order.svg)](https://github.com/borisovvilyaa/kaufbund-crm/raw/refs/heads/main/docs/media/kaufbund-order.mp4)

[Watch the demo · 36 seconds · MP4](https://github.com/borisovvilyaa/kaufbund-crm/raw/refs/heads/main/docs/media/kaufbund-order.mp4) · Scripted tool calls and local CRM screens with fictional data. No live model was used.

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
