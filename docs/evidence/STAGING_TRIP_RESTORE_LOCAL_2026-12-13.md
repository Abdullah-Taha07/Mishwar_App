# Local recovery rehearsal: completed trip
- Command: `node --test apps/admin/tests/staging-shared-trip.test.mjs`
- Result: 2 passed (journey and post-restore check), 0 failures, Node 24.24.0.
- Created a new SQLite backup file from the synthetic completed trip. Closed
  the source database before opening the backup in a new connection.
- The normal rider, captain, and signed-in admin gateways all read the same
  completed trip from the restored database. The guest admin read was denied,
  exactly one settlement remained, and SQLite integrity/foreign-key checks passed.
- All identities and route data were synthetic; no network, real money, hosted
  D1/R2, physical device, external backup, or production rollback was involved.
  No customer, account credential, or raw database file is included in this record.
