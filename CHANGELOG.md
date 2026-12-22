# Changelog

What changed for people who run or use OpenDash, newest first. Versions follow [semantic versioning](https://semver.org);
before 1.0 a minor version may break things, and says so here. A version is a `v*` tag: the images
`opendash-web` and `opendash-worker` are published under it ([HOSTING](docs/operations/HOSTING.md)).

## Unreleased

The first beta: what's on `main` before the first tag.

### Added

- **Maps of what OpenDash knows.** Three views of the semantic layer, drawn rather than listed.
  Knowledge → Datasets shows how each source's datasets join: an arrow from many rows to one, the direction metrics
  are grouped along, and hovering a dataset lights everything its metrics can be grouped by; a dataset's page has the
  same around itself (Joins). A dataset's or a metric's page draws what moves when it changes (Impact): a dataset's
  metrics, and each dashboard, verified query, goal and eval question on the metric it reads, with dashboards others
  keep private counted and never named. A source's Overview has a coverage map: its tables as tiles, coloured by
  whether a verified dataset reads them and sized by how much your team queries them, with the key tables the
  readiness score counts marked.
- **More models, and unmeasured ones on request.** The allowlist gains Claude Fable 5.2, GPT-6.2 Sol and Astra,
  GPT-6.1 Terra, and Gemini 4 Carbon, Neon and Hydrogen. A model OpenDash hasn't measured on its golden set used to be
  listed but couldn't be offered; an admin can now tick it under Settings → AI. It starts unticked and says "Not
  measured yet" wherever it's picked, so an OpenAI or Google key can answer questions.
- **OpenDash Cloud, in beta.** The hosted service is free to try during its beta, with every feature included
  ([LICENSING](docs/operations/LICENSING.md)).
- **Help links.** `OPENDASH_SUPPORT_EMAIL`, `OPENDASH_DOCS_URL` and `OPENDASH_STATUS_URL` show where people get help:
  in the sign-in footer, the account menu, the not-found page and at the foot of every email. Each is hidden when
  empty.
- **Error pages.** A page that isn't there, and one that failed to draw, say so in OpenDash's own words with a way
  on, inside the app and outside it; a failed page shows a reference that finds its line in the server's log.
- **DashBench's PR subset in CI** (`.github/workflows/evals.yml`), on pull requests that touch what decides an answer.
- **A guided setup for new workspaces** (`/get-started`). After creating a workspace you're welcomed with what
  OpenDash does, then taken through the two things a first answer needs: data (ClickHouse's public playground in one
  press, with its tables chosen for you, or your own database through the usual form) and a model (nothing to do
  where the server has keys; a provider's key otherwise), and offered first questions that fit the source. Every
  step can be skipped, and Home links back to it until setup is finished. Each step fits the window, shrinking a
  little on a short one, so nothing scrolls (on a phone, where its parts stack, it scrolls as pages do).
- **Deleting a workspace, deleting your account, and taking your data with you.** Settings → Workspace (owners)
  deletes the workspace and everything in it at once, and downloads its data as a zip; Settings → Your data does the
  same for a person's own account and data. What's deleted, what stays and what an export holds is in
  [HOSTING](docs/operations/HOSTING.md). Migration `0111_org_deletion`.
- **End-to-end browser tests** (`pnpm e2e`): signing up, creating a workspace and connecting a source, in a real
  browser against a running instance ([DEVELOPMENT](docs/operations/DEVELOPMENT.md)).

### Changed

- **A provider out of credit says so.** Testing a provider now fails when it answers that the account is over its
  quota (OpenAI sends this as a 429, which passed as a rate limit), and a question a provider turned down shows the
  reason and what to do, where it used to say something went wrong on OpenDash's side.
- **Contact.** Security reports, licensing, conduct and trademark questions go to hello@opendash.cloud.
- **Self-host compose** passes the terms, privacy and security links to the web app; they were read but never set.
