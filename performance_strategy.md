# Performance Strategy

## Hot paths
- Customer home/menu/events/loyalty, booking availability and order checkout; staff search, membership directory, order polling and live stock; Square webhooks.
- Stack: Express 5/Node, PostgreSQL/Drizzle with a shared pg pool; Expo customer and standalone kiosk clients. Mockup sandbox is not a production service.
- 2026-11-16 deployment logs repeatedly show menu handlers around 2.6–3.4s, events around 1.4–2.4s and loyalty up to 3.8s. These are whole-handler durations, not individual query timings.

## Data and load characteristics
- Actual database table sizes and plans are unknown; do not claim large-table scan behavior without evidence.
- Orders, bookings, membership subscriptions, game/reward history, stock counts and deliveries accumulate over time.
- Staff dashboard has a source comment estimating roughly 50 bookings at this venue; do not elevate unbounded booking history solely on an assumed large current dataset.
- Customer PII is encrypted. Email exact lookup has an existing unique hash key; substring search cannot be fixed with ILIKE on ciphertext. Search-index changes need privacy review.
- Staff customer pickers use debounced autocomplete; mobile bookings refresh every 30s, dashboard orders every 10s, live stock every 5 minutes. Loyalty refetches on focus with a 30s stale time.

## Existing safeguards to preserve
- Menu has a 60s Square snapshot cache and catalog webhook invalidation, separate from fresh operational visibility/sold-out database overrides.
- TicketSource has a 10-minute cache; fixtures use paced background refresh and stale data instead of holding requests for provider rate-limit waits.
- Loyalty reconciliation deliberately compares multiple accounts to avoid low-balance stub mappings; optimize frequency without removing that correctness rule.
- Stock caches by database inputs to detect cross-instance edits; a time-only cache before reads would weaken this guarantee.
- Membership financial changes use per-subscription advisory locks. Any shortening of network-spanning transactions must preserve concurrency safety with durable operation reservations and reconciliation.

## Dismissed categories
- (None yet)

## Scan constraints
- Read-only source/schema/deployment-log analysis. No live DB execution, application benchmarks, package installation, builds, service restarts or mutations.
- Prioritize measured request delays and code-proven query fan-out/over-fetching; missing-index claims require more than an unknown table size.
