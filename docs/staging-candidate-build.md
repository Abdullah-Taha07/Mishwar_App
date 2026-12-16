# Mishwar staging candidate build

This workflow builds the exact GitHub main event commit using locked dependencies. A second job only verifies the package: it checks the current main SHA, commit tree, approved staging database configuration, and the manifest SHA emitted by the build job. It does not execute the downloaded package.

No provider tokens, deployment credentials, database writes, migrations, activation, or routing changes are included. Existing upload-only workflow remains separate. A real deployment workflow must still prove protected environments, matching successful Source checks, the previous active Worker version, hosted health, and a tested rollback before it is enabled.
