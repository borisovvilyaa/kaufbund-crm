# Running Kaufbund outside a developer workstation

The [Compose stack](../docker-compose.yml) runs a local demo. The API uses production mode to exercise its production settings. The stack still binds to loopback, seeds base records on startup and leaves external providers disabled.

## Sharing the project

For a portfolio link, use the [product tour](../README.md#product-tour). For a hands-on session, use a fresh database with fictional buyers and a temporary account. Keep owner access private. The demo loader refreshes its own fixtures and cannot reset every change a visitor makes.

## Before accepting real orders

| Area | Release check |
| --- | --- |
| Network | Terminate TLS at a controlled ingress. Keep PostgreSQL private. Verify the same-origin API proxy, explicit trusted origins and session cookies with the final hostname. |
| Access | Generate new secrets outside the repository. Test permissions with separate staff accounts, including who can cancel orders, delete confirmed orders and change roles. |
| Database | Review the [migrations](../backend/prisma/migrations) and seed changes before rollout. Rehearse a restore and rollback on an isolated copy. Compare order totals and stock movements after recovery. |
| Availability | Monitor process health at `/api/health/live` and database readiness at `/api/health`. Alert on failed order transitions and test simultaneous confirmations against limited stock. |
| Integrations | Keep AI and uploads disabled until provider access, data retention, storage permissions and spending limits are defined. Test permission changes between proposal and approval. |
| Updates | Run the [CI checks](../.github/workflows/ci.yml) and audit both lockfiles. Review npm overrides whenever upgrading Nuxt, NestJS or Prisma. Repeat the order test against the built application. |

The browser test covers one customer and one product. It does not measure throughput, prove recovery from a database outage or exercise a live AI provider.
