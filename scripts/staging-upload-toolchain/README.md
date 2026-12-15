# Mishwar test Worker: upload only

Manual from main on a standard GitHub runner. Candidate is intentionally fixed to
a8f0ffeb2a264457d052205d54bbd705187b97e4; change it and the reviewed hashes in
a separate PR for a later release. No branch builds, live traffic, data migration,
route changes or deployments are initiated here.

Before adding any credential, configure the GitHub environment
`mishwar-worker-staging-upload`: allow only the exact main branch, require an
owner reviewer, and disallow administrator bypass. Add the account identifier as
the environment variable `MISHWAR_STAGING_CF_ACCOUNT_ID`. The owner adds the
short-lived `MISHWAR_STAGING_CF_UPLOAD_TOKEN` as an **environment secret**,
never as a repository secret or in chat. The Cloudflare token must have Editor
on the **individual** `mishwar-api-staging` Worker only; never grant permissions
on the whole account, the production Worker, routes, D1 or R2. Confirm the
staging version preview URLs are off before dispatch. Revoke the token after use.

The review should confirm SHA, isolation, previous serving release and exact
target. Wrangler's upload result alone is not proof that hosted versions match or
that a field ride worked. Activation, rollback and protected 4/4 parity are separate.
