# Command-line and infrastructure pack

## Rules

1. Each command exits with a distinct status for each outcome: success, no-op, unavailable (a
   dependency or input it could not reach) and failure.
2. A command that changes state is idempotent: running it again with the same input changes
   nothing more.
3. A command that agents or scripts run is a stable interface: a change to its arguments, output
   or exit statuses is a breaking change.
