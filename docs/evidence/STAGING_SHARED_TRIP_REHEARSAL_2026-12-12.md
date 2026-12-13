# Shared trip rehearsal — 2026-12-12

Changed-only verification:
`node --test apps/admin/tests/staging-shared-trip.test.mjs apps/admin/tests/vercel-hub-isolation.test.mjs`
passed **5/5**. The new shared journey uses the real Vercel rider gateway,
the real Vercel owner login and protected admin API, and the actual
captain and shared Worker handlers. Everything ran against an isolated
migration-backed SQLite database with a synthetic road response. Phone ownership
and captain approval are fixtures. No external service or production data
was used, and no payment was processed.

The rider received a quote then booked one synthetic trip. The captain
accepted, arrived, started with the rider's PIN, and completed it. The
rider and signed-in admin observed the exact same ID and status at every
transition. Captain history returned the same completed ID. A guest
admin could not see the trip. The database contained exactly one
synthetic settlement.

Separately, the hosted staging admin session endpoint returned 200 with
an anonymous/unauthenticated result, confirming that this deployed login
route is configured; it does not establish signed-in access. The new trip
rehearsal is **not** a hosted ride or a field trial. The hosted acceptance
still requires authorized synthetic verified accounts, an approved
staging route source, and a successful signed-in admin check.
