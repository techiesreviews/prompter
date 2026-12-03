# The /mcp limit counts in memory, per hashed client

The open `/mcp` endpoint needs a per-client limit, but Cloudflare's own rate-limiting binding did not enforce it on the free plan: a live test let 200 requests in a minute through. So each client gets its own object, named by a salted hash of its address (IPv6 grouped by /64, never the raw address), that counts in memory only (60 a minute, 10 per 10 seconds), never stores, never sees a request body and logs nothing; it lets requests through if it fails or is slow, and a small guard inside the Worker runs first. This is the first of the two exceptions to "no server objects" (the other is ADR 0002).

Evidence: commits ccb593a, 1a84ac2 and 732d036 (2026-10-27); TOOLS-278 (shared guard, the IPv6 /64 grouping); AGENTS.md, limiter rule.

## Considered Options

- Cloudflare's rate-limiting binding alone: dropped, because live tests showed it did not enforce.
- Counting in Durable Object storage: rejected, because it would store data about visitors.
