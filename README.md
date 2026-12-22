# Kaufbund CRM

**Nuxt · Vue 3 · TypeScript · NestJS · PostgreSQL · Prisma**

Run a wholesale CRM locally. Manage customers, build orders, track stock and review sales in a single staff workspace. The optional AI assistant can analyse order history and prepare changes for a staff member to review.

[Local installation](#local-installation) · [Architecture](#architecture) · [AI review](#how-a-proposed-edit-works) · [Source guide](#source-guide)

![Four completed orders contain six units of coffee. That averages 1.5 units across all orders and 3 among orders containing coffee.](docs/orders.gif)

### Why the denominator matters

A buyer orders coffee twice in four orders. For a forecast across **all orders**, use 6 ÷ 4 = **1.5 units**. To estimate the size of the next **coffee purchase**, use 6 ÷ 2 = **3 units**. The [order query](backend/src/orders/order-dataset-analytics.ts) computes both figures over completed orders, even when the assistant sees only a page of results. It keeps amounts in different currencies separate.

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
| [Standalone examples](ai/crm.test.ts) | Resume a query and decode streamed text with Node's test runner |

The local edition includes the staff application and its backend. The storefront, production infrastructure, private data and deployment workflows are outside this repository.
