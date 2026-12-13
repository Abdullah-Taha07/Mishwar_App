# Hosted staging account rehearsal — 2026-12-12

Deployed revision: `657e077af1e809ec88b0f3a552fd5a1d6e0f3c0d`.
Rider build: `v-88e503b14823`; captain and Worker build: `v-1498a7af8358`.
Staging readiness passed before creating the two synthetic accounts. No
customer information, production endpoints, external messages, routes or
payments were used. Neither phone was marked verified.

| Real hosted response | Rider | Captain |
| --- | ---: | ---: |
| Anonymous session | 200 | 200 |
| Synthetic registration | 201 | 201 |
| Password sign-in | 200 | 200 |
| Signed-in session, verification still pending | 200 | 200 |
| Sign-out | 200 | 200 |
| Old session no longer authenticated | 200 | 200 |

Both roles used a Secure, HttpOnly, host-only cookie and were signed out.
The account records are synthetic fixtures in the staging database. Do not
repeat registration with the same test phone values; the runner stops on a
collision and does not reset or overwrite any account. The runner emits only
check names, status codes and booleans, not credentials or account identifiers.

Scope: 12/12 checks against actual deployed Rider and Captain gateways, not
device, phone-ownership, admin login or trip acceptance. Commercial approval
and physical acceptance remain unchanged. A complete staged trip still needs
an approved no-contact setup for synthetic verified identities, an enabled
synthetic captain, a staging admin account, and a test-only route source.
