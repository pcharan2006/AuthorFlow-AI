# AuthorFlow AI implementation plan

1. Establish a single Express origin serving the Vite build. Use MySQL in Compose and SQLite for isolated local tests. Verify registration, tenant isolation and session revocation with Supertest.
2. Build owner-scoped author records and transactional CSV ingestion. Check duplicate keys, malformed rows, export and history against 30 synthetic records.
3. Add structured analysis, deterministic scoring, localized drafts and reply review. Test schema rejection, quotas, editing and approval without spending API credits.
4. Build the React workspace, stage board, reminders and cohort analytics. Exercise import through onboarding and check mobile and desktop layouts.
5. Connect authenticated n8n jobs, check replay handling, package deployment and capture demonstration evidence.

## Storage and boundaries

Keep migrations in db/, server modules in server/, React in src/, workflow exports in workflows/ and integration checks in tests/. Users own authors through user IDs. Authors store searchable identity and JSON profile details with a unique per-owner fingerprint. Append events for changes. Store provider usage separately so failures survive. Job IDs provide replay protection. Keep credentials outside the repository.

## HTTP contract under /api

POST register, login and logout. GET authors and export. POST authors and import. PATCH or DELETE authors/:id. POST authors/:id/ai for analysis, draft and reply. GET dashboard for activity, usage and reminders. POST jobs/:kind for scheduled integrations. Author changes require a signed session. Jobs use a separate credential and fixed account.

Release checks include a production build, Jest, database initialization, workflow import and visual inspection. Mark unavailable checks explicitly.
