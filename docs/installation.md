# Install Kaufbund CRM locally

[Back to Kaufbund CRM](../README.md) · [Docker Compose](#docker-compose) · [Direct local development](#direct-local-development) · [Tests](#end-to-end-test)

Choose one setup. For Docker, install Git, Docker Compose with support for `--wait` and OpenSSL. For direct development, use Git, Node.js 24.15+ or 26, npm, PostgreSQL and OpenSSL. Both paths use Bash or Zsh and fictional data. No model key or S3 account is required.

Start from a fresh clone. If you already followed the [quick start](../README.md#local-installation), skip to [restarting the demo](#restarting-the-demo).

```sh
git clone https://github.com/borisovvilyaa/kaufbund-crm.git
cd kaufbund-crm
```

## Docker Compose

For a fresh workspace, run [`sh scripts/local-demo.sh`](../scripts/local-demo.sh) once. It writes two random secrets to a new `.env`, starts Compose, creates the owner and loads the demo. It stops if `.env` already exists. Save the printed owner password. If setup stops after creating `.env`, continue from the appropriate step below.

### Manual setup

Skip this section if the script succeeded. Copy the example only when creating a new file.

```sh
cp -n .env.example .env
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

## Restarting the demo

Run `docker compose up -d --wait` from the repository root and use the owner credentials from the first run. Keep the original `.env` file with the database volume. Changing the password in the file does not reset a database that has already been initialized.

If startup fails, check `docker compose ps` and `docker compose logs api`. If a port is busy, stop the other local instance first. For an existing owner, skip `create-owner`.

## Direct local development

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

## End-to-end test

Use a disposable local database with the demo loaded and both apps running. The test creates a cancelled order. For a Compose-only installation, run `npm --prefix admin ci` on the host first. In a new terminal, set `OWNER_PASSWORD` to the password from setup.

```sh
cd admin
npm exec -- playwright install chromium
cd ..
E2E_OWNER_EMAIL=owner@example.com E2E_OWNER_PASSWORD="$OWNER_PASSWORD" npm run e2e
```

The scenario signs in, creates a two-bag Espresso Roma order for Studio Alba, confirms it, checks the server-calculated `$36.00` total and cancels it to verify that stock returns to its starting level. `npm run e2e` expects the API and UI to be running on the documented local ports.

For the backend unit tests, run `npm test` from the repository root. If you only used Docker, first run `npm --prefix backend ci` and `npm --prefix backend run prisma:generate` on the host.

## Optional integrations

Media uploads need your own S3 bucket, credentials and HTTPS CDN URL. AI is off by default. Live provider access requires your own key, model, provider controls and data retention decisions. Review [configuration](../backend/src/config/configuration.ts), [provider access](../backend/src/ai-platform/ai-platform-availability.service.ts) and [storage validation](../backend/src/config/env.validation.ts) before enabling integrations. Use synthetic data for experiments.

See [deployment considerations](deployment.md) before hosting the app.
