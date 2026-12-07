# Infrastructure

Everything connected to this project, and how the pieces talk to each other. No keys live in the repo: secrets are in Google Secret Manager, and the values below are identifiers or public keys.

## Code

| Item | Value |
|---|---|
| GitHub repo | `jolo18/kwil-core` (public) |
| Working branch | `claude/wonderful-hamilton-a0gkhu` (also the default branch) |

## Google Cloud (server)

| Item | Value |
|---|---|
| Account | `admin@popoff.xyz` |
| Project ID | `fine-loader-516118-c1` (number `855838837319`), shared with the site-progress app |
| Region | `asia-south1` (Mumbai) |
| Cloud Run service | `kwil-api`: one process serving the API, the job endpoints and blogs under `/b/<site>` |
| Server address | https://kwil-api-855838837319.asia-south1.run.app |
| Build and deploy | `cloudbuild.yaml` at the repo root; holds every non-secret setting of the service |
| Cloud Build trigger | Not created yet: the repo must first be connected to Cloud Build (see "Not connected yet") |
| Image registry | Artifact Registry `cloud-run-source-deploy`, image `kwil-api` |
| Cloud Tasks queue | `kwil-jobs`: each background job is a task that calls `/internal/jobs/<id>/run` |
| Cloud Scheduler job | `kwil-tick`, every 5 minutes, calls `/internal/cron/tick` to create due work (drafting, publishing, calendar top-up, re-crawls, digests) |
| Secret Manager | `kwil-database-url`, `kwil-internal-secret`, and the shared `openrouter-api-key` |
| Runs as | `855838837319-compute@developer.gserviceaccount.com` |

The service is public through `--no-invoker-iam-check`, because this project's policy blocks the usual `allUsers` grant. `/internal/*` endpoints require the `kwil-internal-secret` header. Health check path is `/health` (Cloud Run reserves `/healthz`).

## Supabase (database and login)

| Item | Value |
|---|---|
| Organisation | Popoff (`tpsmjaaputrcefzgsmtj`) |
| Project | `kwil` |
| Project ref | `mivdwdznvurjdfpeodbb` |
| Region | `ap-south-1` (Mumbai) |
| Address | https://mivdwdznvurjdfpeodbb.supabase.co |
| Publishable key | `sb_publishable_ExItUA88wa2bFX3nYhwI_w_7Nmn8WwH` (public, safe to embed) |
| Database schema | `kwil`, owned by the role `kwil_app`. Nothing is in `public`, so Supabase's data API exposes none of it. |
| Connection | Session pooler `aws-1-ap-south-1.pooler.supabase.com:5432`, user `kwil_app.mivdwdznvurjdfpeodbb` |
| Login | Supabase Auth, email and password. The server verifies tokens against the project's signing keys. |
| Files | Uploaded source documents are stored in the `kwil.files` table, not in Supabase Storage |
| Test account | `e2e@kwil.test`, used by the end-to-end tests; its password is in `web/.env.e2e.local` (not committed) |

Organizations and members are Kwil's own tables: a new user gets an organization of their own on first sign-in, and owners add members by email on the Organization page.

## Vercel (the app people open)

| Item | Value |
|---|---|
| Team | louijose's projects (`team_ja9G4MRYEAPOhelAnjo2ri3z`) |
| Project | `kwil` (`prj_0ub4tzHmQYuhzk58FYFTrcyWKfqH`) |
| Settings | Vite, root folder `web`, team-only preview links, public production address |
| Environment | `VITE_API_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_KEY`, `VITE_POSTHOG_KEY`, `VITE_POSTHOG_HOST` |
| State | No deployment yet: the project is not linked to GitHub (see "Not connected yet") |
| Dashboard | https://vercel.com/louijoses-projects/kwil |

## AI and analytics

| Item | Value |
|---|---|
| OpenRouter | Key in Secret Manager as `openrouter-api-key`, shared with the site-progress app |
| Models | `anthropic/claude-opus-5.5` for drafting, `anthropic/claude-sonnet-5.5` for extraction and review, `anthropic/claude-haiku-5.5` for tagging; changeable per site in Settings |
| PostHog | Project `797720` (US Cloud), shared with the site-progress app. Kwil's events carry `app=kwil`. |

## How it is wired

- **App to server:** the web app calls the server at `VITE_API_URL` with the Supabase session token. The server allows the origins in `_CORS_ORIGIN` in `cloudbuild.yaml`.
- **Server to Supabase:** `DATABASE_URL` from Secret Manager. Migrations run at start-up.
- **Server to OpenRouter:** `OPENROUTER_API_KEY` from Secret Manager. Every call's cost is recorded per site.
- **Background jobs:** the server writes a job row and creates a Cloud Task; Cloud Tasks calls the server back to run it. Retries are the server's own, with backoff.
- **Blogs:** served by the same service at `/b/<site-slug>/...` until there is a domain. Switching to `<site>.yourdomain` is `BLOG_MODE=subdomain` plus `BLOG_BASE_DOMAIN`.

## Not connected yet

- **Vercel to GitHub:** Vercel's GitHub connection for this account is not working, so the project could not be linked. In the Vercel dashboard open the `kwil` project, then Settings, Git, and connect `jolo18/kwil-core`. The first deployment follows.
- **After the first Vercel deployment:** put the production address into `_APP_URL` and `_CORS_ORIGIN` in `cloudbuild.yaml` (they currently guess `https://kwil-core.vercel.app`) and redeploy the server.
- **Supabase sign-up emails:** in the Supabase dashboard set Authentication, URL Configuration, Site URL to the Vercel address, so confirmation links return to the app. Supabase's built-in mail only delivers to members of the Supabase organisation; other people cannot confirm an account until a mail provider (SMTP) is configured there.
- **Cloud Build trigger:** connect `jolo18/kwil-core` at https://console.cloud.google.com/cloud-build/triggers;region=global/connect?project=855838837319 and then run:

  ```bash
  gcloud builds triggers create github --name kwil-api-deploy --repo-owner jolo18 --repo-name kwil-core --branch-pattern '^claude/wonderful-hamilton-a0gkhu$' --build-config cloudbuild.yaml --included-files 'backend/**,cloudbuild.yaml' --service-account projects/fine-loader-516118-c1/serviceAccounts/855838837319-compute@developer.gserviceaccount.com --project fine-loader-516118-c1
  ```

  Until then, deploy by hand:

  ```bash
  gcloud builds submit . --config cloudbuild.yaml --substitutions COMMIT_SHA=$(git rev-parse HEAD) --service-account projects/fine-loader-516118-c1/serviceAccounts/855838837319-compute@developer.gserviceaccount.com --project fine-loader-516118-c1
  ```

- **Blog domain, custom domains, email digests:** no domain, Cloudflare or mail provider yet. Custom domains can be added in the app but stay pending; the weekly digest is saved but not emailed.
