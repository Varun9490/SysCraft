import type { Article } from "@/types/catchup";

/**
 * Half B of the curated Catch Up article set. Each entry is a full,
 * self-contained system-design breakdown: narrative hook, scale context,
 * a navigable architecture diagram, four deep sections, and three
 * scenario-based quizzes. No stubs, no placeholders.
 */
export const seedArticlesB: Article[] = [
  {
    id: "meta-tao-graph",
    sourceId: "meta",
    sourceName: "Meta Engineering",
    title: "TAO: The Distributed Data Store Behind Facebook's Social Graph",
    url: "https://engineering.fb.com/",
    publishedAt: "2023-03-14",
    domain: "Data Replication",
    difficulty: "Advanced",
    patterns: [
      {
        id: "tiered-graph-cache",
        label: "Two-tier graph cache",
        description:
          "Read-only follower caches near users absorb the vast majority of queries, while a single leader cache per shard owns all writes for that shard.",
      },
      {
        id: "async-invalidation",
        label: "Write-through with asynchronous invalidation",
        description:
          "The leader applies changes synchronously for the writer, then MySQL change-stream consumers propagate invalidations to caches in every region.",
      },
      {
        id: "read-after-write",
        label: "Read-after-write session consistency",
        description:
          "Writers are routed through the leader path and cached objects carry versions, so a user always sees their own update immediately without global coherence.",
      },
    ],
    hook:
      "Facebook's social graph had become a workload no relational cache layer could absorb: billions of reads per second with the non-negotiable requirement that a user see their own writes immediately. Querying sharded MySQL for every friend list would have required tens of thousands of database servers and still missed the latency target. TAO was built as a read-optimized graph store exposing objects and associations, trading global linearizability for in-memory reads and carefully bounded staleness.",
    primaryPattern: "Two-tier read-optimized graph cache with asynchronous replication",
    readMinutes: 14,
    scaleContext: {
      summary:
        "TAO serves a graph of billions of objects and trillions of directed associations from cache tiers spread across regions. MySQL remains the durable source of truth, sharded by object ID, while TAO absorbs nearly all reads in memory. The design is tuned so a cache hit returns in well under a millisecond even at aggregate rates measured in billions of queries per second.",
      metrics: [
        { label: "Peak read throughput", value: "~1 billion graph reads/sec globally" },
        { label: "Cache-hit latency", value: "p99 under 1 ms in-region" },
        { label: "Graph size", value: "~10^10 objects and ~10^12 associations" },
        { label: "Cross-region propagation", value: "typically 1-10 seconds per invalidation" },
      ],
      failureContext:
        "A conventional LRU cache in front of MySQL cannot guarantee read-after-write: a follower holding a stale edge list will serve it for minutes. Broadcasting every write synchronously to every cache would turn each like or follow into a global multicast with unacceptable tail latency. Loading edge lists on demand from sharded MySQL would force a fan-out across many shards for a single two-hop query.",
    },
    diagram: {
      nodes: [
        {
          id: "client",
          position: { x: 0, y: 280 },
          data: {
            label: "Mobile & Web Clients",
            kind: "client",
            role: "Issue graph reads (profiles, friend lists, feed edges) and writes (likes, follows) through a small object/edge API.",
            scalingLimit: "Tens of millions of concurrent sessions; per-request edge lists are capped at roughly 1k items.",
            rationale: "A stable graph API hides sharding and caching from hundreds of product teams.",
            metric: "~1B QPS at peak",
          },
        },
        {
          id: "api",
          position: { x: 240, y: 280 },
          data: {
            label: "TAO Frontend / Graph API",
            kind: "gateway",
            role: "Parses object and association queries, derives cache keys deterministically, and routes reads to the nearest follower and writes to the shard leader.",
            scalingLimit: "Stateless tier scales horizontally; the shard routing table is bounded by a few thousand entries.",
            rationale: "Centralizing key derivation makes invalidations reliable and keeps cache logic out of application code.",
          },
        },
        {
          id: "follower",
          position: { x: 480, y: 140 },
          data: {
            label: "Follower Cache (per region)",
            kind: "cache",
            role: "In-memory LRU serving almost all object and edge-list reads; accepts invalidations but never originates writes.",
            scalingLimit: "RAM-bound at roughly 100-200 GB per host; hot-key skew can saturate a single follower.",
            rationale: "A read-only cache in every region avoids cross-region round trips for common queries.",
            metric: "p99 < 1 ms",
          },
        },
        {
          id: "leader",
          position: { x: 720, y: 140 },
          data: {
            label: "Leader Cache (per shard)",
            kind: "cache",
            role: "Serializes every write for its object-ID shard, updates cached objects and edges synchronously, then commits the change to MySQL.",
            scalingLimit: "One leader per shard, so a single hot shard caps writes near 10k/sec.",
            rationale: "A single write authority per shard makes read-after-write provable without distributed locks.",
          },
        },
        {
          id: "mysql",
          position: { x: 960, y: 140 },
          data: {
            label: "Sharded MySQL (source of truth)",
            kind: "database",
            role: "Durable authoritative store for objects and edges, sharded by object ID with in-region replicas.",
            scalingLimit: "Write throughput limited by disk fsync and replica apply, roughly 5k writes/sec per shard.",
            rationale: "MySQL supplied mature transactional durability and operational tooling; TAO adds a graph-shaped cache in front.",
          },
        },
        {
          id: "binlogTail",
          position: { x: 720, y: 320 },
          data: {
            label: "Binlog Tailer / Invalidation Bus",
            kind: "worker",
            role: "Streams committed changes from MySQL and broadcasts ordered cache invalidations to leaders and followers worldwide.",
            scalingLimit: "Ordering is per shard; a lag spike of seconds leaves followers stale.",
            rationale: "Decouples durable commit from global cache coherence so the write path stays a single-region operation.",
          },
        },
        {
          id: "remoteFollower",
          position: { x: 480, y: 320 },
          data: {
            label: "Follower Cache (other regions)",
            kind: "cache",
            role: "Applies bus invalidations and serves local reads, converging toward leader state within a few seconds.",
            scalingLimit: "Propagation delay of 1-10 seconds means remote writers' changes are briefly invisible.",
            rationale: "Eventual convergence per region is the deliberate price paid for local read latency.",
          },
        },
      ],
      edges: [
        { id: "tao-e1", from: "client", to: "api", label: "graph query", protocol: "HTTP/3" },
        { id: "tao-e2", from: "api", to: "follower", label: "read, usually a hit", protocol: "TCP" },
        {
          id: "tao-e3",
          from: "follower",
          to: "leader",
          label: "miss fill / write-through",
          protocol: "TCP",
          bottleneck: true,
        },
        {
          id: "tao-e4",
          from: "leader",
          to: "mysql",
          label: "durable write",
          protocol: "MySQL binlog",
          bottleneck: true,
        },
        { id: "tao-e5", from: "mysql", to: "binlogTail", label: "change stream", protocol: "binlog" },
        {
          id: "tao-e6",
          from: "binlogTail",
          to: "remoteFollower",
          label: "invalidation",
          protocol: "TCP",
        },
        { id: "tao-e7", from: "binlogTail", to: "follower", label: "invalidate local follower", protocol: "TCP" },
        { id: "tao-e8", from: "api", to: "leader", label: "write / read-after-write", protocol: "TCP" },
      ],
      steps: [
        {
          id: "tao-step-1",
          title: "Read served from the nearest follower",
          narration:
            "A request for a user's friend list is hashed to a small set of cache keys. The regional follower almost always has the object and edge list resident, so the response is assembled entirely in memory.",
          edgeIds: ["tao-e1", "tao-e2"],
          nodeIds: ["client", "api", "follower"],
        },
        {
          id: "tao-step-2",
          title: "A miss is filled from the shard leader",
          narration:
            "When the follower lacks a key it fetches from the leader for that object-ID shard. Filling from the leader rather than an arbitrary peer avoids resurrecting stale values.",
          edgeIds: ["tao-e3"],
          nodeIds: ["follower", "leader"],
        },
        {
          id: "tao-step-3",
          title: "The write commits through one authority",
          narration:
            "Likes and follows go to the leader, which updates cached keys synchronously and commits to MySQL. The writer's next read follows the same leader path, which is what delivers read-after-write semantics.",
          edgeIds: ["tao-e1", "tao-e8", "tao-e4"],
          nodeIds: ["client", "api", "leader", "mysql"],
        },
        {
          id: "tao-step-4",
          title: "Invalidations fan out across regions",
          narration:
            "A binlog tailer observes the commit and publishes an ordered invalidation to caches in every region. Followers drop or re-fetch affected keys, converging within seconds while local reads continue uninterrupted.",
          edgeIds: ["tao-e5", "tao-e6", "tao-e7"],
          nodeIds: ["mysql", "binlogTail", "remoteFollower", "follower"],
        },
      ],
    },
    sections: [
      {
        id: "mechanics",
        title: "How It Actually Works",
        body: [
          "TAO models data as objects (typed IDs with fields) and associations, which are typed edges between objects with an inverse edge and timestamps. Queries are deliberately limited to single-object lookup and two-hop association traversal, which covers the overwhelming majority of social features. Restricting the query language is what makes a cache-first store possible: every query maps to a few cache keys with no joins, scans, or optimizer.",
          "Caches are tiered by responsibility. Follower caches live close to users and serve reads; one leader cache per shard owns writes for that shard. A follower miss is filled from the leader, which is co-located with the MySQL shard it fronts, so a fill cannot pull a value that is behind the authoritative copy.",
          "MySQL is durable and authoritative, sharded by object ID. A write commits there, then a binlog tailer emits invalidations consumed by caches in all regions. That asynchronous path is precisely what lets the synchronous write path remain a single-region operation with predictable tail latency.",
          "Read-after-write works because the writer's subsequent reads are routed through the leader path and cached objects carry versions. Other users may observe the change seconds later; TAO is intentionally not globally linearizable. The result is a system with extremely cheap reads and explicitly bounded staleness rather than accidental staleness.",
        ],
        bullets: [
          "Graph shape restricted to objects plus typed associations with inverse edges.",
          "Follower caches absorb over 99% of reads; leaders serialize writes per shard.",
          "MySQL binlog is the propagation backbone for cross-region invalidation.",
          "Two-hop queries are served entirely from memory with no SQL joins.",
          "Session-level read-after-write via leader routing plus object versions.",
        ],
      },
      {
        id: "tradeoffs",
        title: "Key Trade-offs",
        body: [
          "TAO buys read scale by surrendering general-purpose queries. Product engineers must express features as object and edge lookups, and anything more complex has to be materialized or computed in the application. This constraint is a feature: it keeps the hot path predictable at a scale where ad-hoc access patterns would be catastrophic.",
          "Tiering creates an asymmetry between rare, correctness-sensitive writes and ubiquitous, latency-sensitive reads. A user's own action is visible instantly, while a friend in another region sees it seconds later. User interfaces were designed around that reality rather than pretending the system was strongly consistent everywhere.",
          "Sharding by object ID makes hot objects such as celebrity profiles a genuine problem: the leader for that shard concentrates writes. Mitigations include splitting large edge lists into chunks, aggressive follower replication of hot keys, and request coalescing so a burst of misses becomes one fill.",
          "Compared with a strongly consistent graph database, TAO trades global ordering for latency and availability. Compared with plain memcached, it adds invalidation machinery and a write path. That extra machinery is the price of correctness for the writer, and it is worth paying precisely because writes are the rare case.",
        ],
        bullets: [
          "Restricted query language in exchange for predictable in-memory reads.",
          "Eventual consistency across regions; read-after-write only for the writer.",
          "Hot-key skew concentrates writes on a single shard leader.",
          "Operational burden of binlog tailers, ordered delivery, and version checks.",
        ],
      },
      {
        id: "failures",
        title: "Failure Modes & Bottlenecks",
        body: [
          "If a binlog tailer lags, followers keep serving stale edge lists. A friend may not see a like for several seconds, and the staleness can be amplified if a refill pulls from another lagging follower rather than from the leader. Monitoring invalidation lag is therefore as important as monitoring request latency.",
          "A leader failure requires promoting a follower or rebuilding state from MySQL. During that window writes to the shard must be blocked or buffered, producing a localized but visible availability event. Because there is exactly one leader per shard, the blast radius is bounded but the correctness boundary is sharp.",
          "Hot keys can overwhelm a single cache host. TAO uses request coalescing and chunked edge lists to blunt the surge, but a sudden celebrity event can still drive cascade misses into the leader tier and then into MySQL. Capacity planning has to account for social surges, not just average traffic.",
          "A subtle failure is invalidation reordering: if an older change is applied after a newer one, the cache silently regresses. Per-shard ordered delivery and version comparison are mandatory, since relying on arrival order alone is unsafe across networks with different paths.",
        ],
        bullets: [
          "Binlog lag produces globally stale followers and stale refills.",
          "Leader failover briefly blocks writes for one shard.",
          "Hot objects saturate a cache host and trigger cascade misses.",
          "Out-of-order invalidations can resurrect old values without version checks.",
        ],
      },
      {
        id: "patterns",
        title: "Reusable System Design Patterns",
        body: [
          "The deepest lesson is to constrain the data model until the workload can be served from memory. TAO's two-hop limit is a deliberate design decision, not a limitation discovered under load. The same move appears in feed services, permission graphs, and recommendation lookups.",
          "Separating the synchronous commit path from asynchronous global coherence is broadly reusable: commit locally, propagate widely. It shows up in DynamoDB Global Tables, change-data-capture pipelines, and CDN invalidation systems, always with the same trade of brief remote staleness for local speed.",
          "Tiered caches with a single write authority per partition provide cheap, provable consistency semantics without distributed consensus on every read. The authority can be a cache leader, a database primary, or a shard owner; what matters is that writes have one serialization point.",
          "Version every cached object. Once multiple propagation paths exist, some delivery orderings will be wrong, and a monotonically increasing version is the simplest defense against a stale overwrite.",
        ],
        bullets: [
          "Constrain the query language to make in-memory serving possible.",
          "Commit locally and propagate coherence asynchronously.",
          "One write authority per shard simplifies correctness.",
          "Version cached objects to survive out-of-order invalidations.",
        ],
      },
    ],
    quizzes: [
      {
        id: "tao-q1",
        articleId: "meta-tao-graph",
        concept: "Read-after-write consistency in tiered caches",
        domain: "Data Replication",
        scenario:
          "A user likes a photo and immediately reloads the page, but the UI still shows the old count while a friend in another region sees the new count five seconds later. The team wants the writer to always see their own update without making every cache globally coherent.",
        options: [
          {
            id: "a",
            text: "Route the writer's subsequent reads through the shard leader cache that applied the write synchronously.",
          },
          { id: "b", text: "Synchronously flush every follower cache on each write before acknowledging it." },
          { id: "c", text: "Require all MySQL regions to commit synchronously before returning success." },
          { id: "d", text: "Increase follower cache TTLs so the updated value stays resident longer." },
        ],
        correctOptionId: "a",
        explanation:
          "The leader applied the mutation as part of the write path, so routing the writer's next read there guarantees they observe their own change. Remote users remain eventually consistent, which is the intended trade-off and requires no global synchronization.",
        wrongExplanations: {
          b: "Flushing every follower on each write turns a rare write into a global multicast and destroys tail latency.",
          c: "Synchronous multi-region commits add intercontinental round trips to every write while still not addressing stale cache entries.",
          d: "Longer TTLs make staleness worse, not better; they do not provide any consistency guarantee.",
        },
      },
      {
        id: "tao-q2",
        articleId: "meta-tao-graph",
        concept: "Hot-key handling in shard leaders",
        domain: "Data Replication",
        scenario:
          "A celebrity account's association list exceeds one cache host's memory. During a live event its shard leader sees roughly 40k writes/sec and p99 write latency climbs past 500 ms, while reads for ordinary users remain fast.",
        options: [
          {
            id: "a",
            text: "Chunk large edge lists across many cache keys and replicate hot followers, while keeping one write authority per shard.",
          },
          { id: "b", text: "Re-shard by association ID so the writes spread across many leaders." },
          { id: "c", text: "Vertically scale the MySQL primary and let the leader cache handle all writes alone." },
          { id: "d", text: "Disable caching for that account so every read goes straight to MySQL." },
        ],
        correctOptionId: "a",
        explanation:
          "Chunking removes the single oversized key, and read replication spreads the query load while the shard leader remains the sole serialization point for correctness. The write bottleneck is inherent to one hot object, so reducing per-key work is the effective lever.",
        wrongExplanations: {
          b: "Sharding by association ID destroys object locality and turns single-object updates into cross-shard transactions.",
          c: "A bigger database does not relieve the leader cache, which is the serialization point in this failure.",
          d: "Sending every read to MySQL would amplify the load dramatically and still leave the write bottleneck untouched.",
        },
      },
      {
        id: "tao-q3",
        articleId: "meta-tao-graph",
        concept: "Ordering of asynchronous invalidations",
        domain: "Data Replication",
        scenario:
          "Two updates to the same cached object arrive at a follower out of order. The older change is applied last, so the follower serves the old value even though MySQL holds the newer one. Traffic to that follower is high, so a full reload on every message is impractical.",
        options: [
          {
            id: "a",
            text: "Attach a monotonically increasing version to each object and ignore invalidations older than the cached version.",
          },
          { id: "b", text: "Re-read the object from MySQL on every invalidation message." },
          { id: "c", text: "Acquire a global distributed lock across all regions for each invalidation." },
          { id: "d", text: "Drop all invalidations and rely solely on short cache TTLs." },
        ],
        correctOptionId: "a",
        explanation:
          "Version comparison makes cache application idempotent and order-tolerant, which is exactly what is needed when messages travel over different paths. It costs only a numeric field per object and no network round trip.",
        wrongExplanations: {
          b: "Re-reading on every invalidation would flood MySQL at the same rate as the invalidation stream, defeating the cache.",
          c: "A global lock adds latency and a new availability dependency without solving reordered delivery.",
          d: "TTL-only expiry leaves a stale window and gives up the responsiveness the invalidation bus was built to provide.",
        },
      },
    ],
    tags: ["TAO", "social graph", "cache tiers", "read-after-write", "Facebook"],
  },

  {
    id: "aws-multi-region-active-active",
    sourceId: "aws",
    sourceName: "AWS Architecture Blog",
    title: "Building a Multi-Region Active-Active API with DynamoDB Global Tables",
    url: "https://aws.amazon.com/blogs/architecture/",
    publishedAt: "2024-06-11",
    domain: "Data Replication",
    difficulty: "Advanced",
    patterns: [
      {
        id: "active-active-cells",
        label: "Active-active regional cells",
        description:
          "Two fully provisioned regions serve production traffic simultaneously, so failover is a routing change rather than a capacity-building exercise.",
      },
      {
        id: "multi-master-replication",
        label: "Multi-master table replication",
        description:
          "Each region accepts local writes and asynchronously replicates them to peers, removing an intercontinental round trip from the write path.",
      },
      {
        id: "health-based-routing",
        label: "Health-checked global routing",
        description:
          "A global entry point steers users to the nearest healthy region and withdraws unhealthy endpoints automatically.",
      },
    ],
    hook:
      "A single-region API cannot promise availability when an entire Region degrades, and a cold standby leaves minutes of revenue on the table during failover. The team needed both regions to serve traffic simultaneously, accept writes in either one, and converge without lost updates. DynamoDB Global Tables plus a global HTTP entry point made that possible, at the cost of explicit last-writer-wins conflict semantics.",
    primaryPattern: "Active-active multi-region cells with multi-master replicated tables",
    readMinutes: 12,
    scaleContext: {
      summary:
        "The service runs identical stateless cells in two AWS Regions, each with its own writable replica of the same table. Requests land in the closest healthy region, so most reads and writes complete against local infrastructure. Global Tables handle replication in the background, which keeps the hot path fast but makes conflict modeling an application responsibility.",
      metrics: [
        { label: "Peak traffic", value: "~85k requests/sec across both regions" },
        { label: "In-region p99 write latency", value: "under 120 ms" },
        { label: "Cross-region replication lag", value: "p99 under 1 second" },
        { label: "Regional failover detection", value: "under 60 seconds" },
      ],
      failureContext:
        "A pilot-light or warm-standby design forces a DNS cutover and a database promotion, both slow and error-prone under stress. Single-master replication means the secondary region rejects writes, so an outage either loses writes or needs manual reconstruction. Even with Global Tables, two regions writing the same item concurrently can silently overwrite one another unless the application models versions and conflicts.",
    },
    diagram: {
      nodes: [
        {
          id: "client",
          position: { x: 0, y: 140 },
          data: {
            label: "End Users",
            kind: "client",
            role: "Issue HTTPS API requests; a global entry point routes each user to the closest healthy region without client configuration.",
            scalingLimit: "Regional ISP routing can send users to a distant region during partial failures.",
            rationale: "Transparent routing means no SDK changes when a region is added or removed.",
            metric: "~85k QPS peak",
          },
        },
        {
          id: "globalEntry",
          position: { x: 240, y: 140 },
          data: {
            label: "Route 53 / Global Accelerator",
            kind: "gateway",
            role: "Health-checks both regional endpoints and steers traffic by latency, withdrawing a failed region from the routing pool.",
            scalingLimit: "DNS TTL around 60 seconds bounds pure-DNS failover; an anycast accelerator shortens it.",
            rationale: "Network-level anycast plus health checks reacts faster than DNS alone.",
          },
        },
        {
          id: "albEast",
          position: { x: 480, y: 140 },
          data: {
            label: "US-East Gateway + ALB",
            kind: "gateway",
            role: "Terminates TLS, authenticates tokens, and forwards requests to the local compute tier.",
            scalingLimit: "Per-load-balancer connection and request ceilings, roughly one million new connections/sec.",
            rationale: "Independent regional entry points let one region fail without affecting the other.",
          },
        },
        {
          id: "appEast",
          position: { x: 720, y: 140 },
          data: {
            label: "US-East Application Service",
            kind: "service",
            role: "Runs business logic and performs conditional, version-checked writes against its local table replica.",
            scalingLimit: "Scales on CPU and concurrency; provisioned warm capacity prevents cold-start spikes.",
            rationale: "Stateless cells make either region interchangeable during failover.",
          },
        },
        {
          id: "ddbEast",
          position: { x: 960, y: 140 },
          data: {
            label: "Global Table (US-East)",
            kind: "database",
            role: "Accepts local reads and writes and replicates each mutation to peer regions asynchronously.",
            scalingLimit: "A single partition key is capped near 1k write capacity units; hot keys need careful design.",
            rationale: "Multi-master writes remove cross-region latency from the request path.",
          },
        },
        {
          id: "albWest",
          position: { x: 480, y: 320 },
          data: {
            label: "EU-West Gateway + ALB",
            kind: "gateway",
            role: "Mirror entry point that stays warm and serves European traffic under normal operation.",
            scalingLimit: "Same connection ceilings as US-East; must be pre-warmed to absorb sudden failover traffic.",
            rationale: "A genuinely active cell avoids the capacity shock of promoting a cold standby.",
          },
        },
        {
          id: "appWest",
          position: { x: 720, y: 320 },
          data: {
            label: "EU-West Application Service",
            kind: "service",
            role: "Identical application logic using the local table replica, with the same version-checked write discipline.",
            scalingLimit: "Must handle the same hot-partition limits as US-East.",
            rationale: "Identical code and schema eliminate surprises during regional cutover.",
          },
        },
        {
          id: "ddbWest",
          position: { x: 960, y: 320 },
          data: {
            label: "Global Table (EU-West)",
            kind: "database",
            role: "Second writable replica that resolves concurrent updates by last-writer-wins timestamp.",
            scalingLimit: "Concurrent writes to one item can be lost; replication lag p99 is about one second.",
            rationale: "Local writes keep latency low while the application adds conditional writes where correctness matters.",
          },
        },
      ],
      edges: [
        { id: "aws-e1", from: "client", to: "globalEntry", label: "HTTPS request", protocol: "DNS / anycast" },
        { id: "aws-e2", from: "globalEntry", to: "albEast", label: "nearest healthy region A", protocol: "HTTPS" },
        { id: "aws-e3", from: "globalEntry", to: "albWest", label: "nearest healthy region B", protocol: "HTTPS" },
        { id: "aws-e4", from: "albEast", to: "appEast", label: "authenticated request", protocol: "HTTP/2" },
        { id: "aws-e5", from: "albWest", to: "appWest", label: "authenticated request", protocol: "HTTP/2" },
        {
          id: "aws-e6",
          from: "appEast",
          to: "ddbEast",
          label: "conditional write",
          protocol: "AWS SDK",
          bottleneck: true,
        },
        {
          id: "aws-e7",
          from: "appWest",
          to: "ddbWest",
          label: "conditional write",
          protocol: "AWS SDK",
          bottleneck: true,
        },
        {
          id: "aws-e8",
          from: "ddbEast",
          to: "ddbWest",
          label: "asynchronous replication",
          protocol: "global table stream",
        },
        {
          id: "aws-e9",
          from: "ddbWest",
          to: "ddbEast",
          label: "asynchronous replication",
          protocol: "global table stream",
        },
      ],
      steps: [
        {
          id: "aws-step-1",
          title: "Route to the nearest healthy region",
          narration:
            "A user hits the global endpoint. Health checks and latency-based routing select a live cell, and an anycast accelerator reduces failover time beyond the DNS TTL.",
          edgeIds: ["aws-e1", "aws-e2", "aws-e3"],
          nodeIds: ["client", "globalEntry", "albEast", "albWest"],
        },
        {
          id: "aws-step-2",
          title: "Execute entirely inside one region",
          narration:
            "The load balancer forwards to the local stateless service, which performs reads and writes against its own table replica. No request crosses an ocean in the normal path.",
          edgeIds: ["aws-e4", "aws-e5"],
          nodeIds: ["albEast", "appEast", "albWest", "appWest"],
        },
        {
          id: "aws-step-3",
          title: "Write with a version condition",
          narration:
            "Mutations include an expected version, so a concurrent update from the other region causes a conditional failure rather than a silent overwrite. The service can retry or surface a conflict.",
          edgeIds: ["aws-e6", "aws-e7"],
          nodeIds: ["appEast", "ddbEast", "appWest", "ddbWest"],
        },
        {
          id: "aws-step-4",
          title: "Replicate and converge",
          narration:
            "Each region streams committed changes to its peer. Within roughly a second both replicas converge, after which reads from either region see the same state.",
          edgeIds: ["aws-e8", "aws-e9"],
          nodeIds: ["ddbEast", "ddbWest"],
        },
      ],
    },
    sections: [
      {
        id: "mechanics",
        title: "How It Actually Works",
        body: [
          "Both regions are fully provisioned and continuously serve traffic. A global entry point uses latency-based routing and health checks to choose a cell; when one region fails, the other is already handling enough load to absorb the shift. Failover is therefore a routing decision, not a scaling event.",
          "Each application cell is stateless and writes to a local replica of a DynamoDB Global Table. Writes are acknowledged locally, then replicated asynchronously to peer regions. This removes an intercontinental round trip from the write path but creates a window in which the two replicas differ.",
          "Because replication is multi-master, conflicts are real. The table resolves concurrent writes to the same item by last-writer-wins, which is deterministic but not necessarily semantically correct. The application attaches a version or condition expression to updates so a stale write fails loudly instead of winning silently.",
          "Reads also need care: a user who writes in US-East and immediately reads from EU-West may see the old value for up to a second. The system either pins sessions to their write region or makes the UI explicitly tolerant of bounded staleness. Idempotency keys on writes prevent retries during failover from duplicating effects.",
        ],
        bullets: [
          "Both cells stay warm, so failover is a routing change rather than a capacity event.",
          "Local writes are acknowledged before cross-region replication completes.",
          "Conditional writes with version numbers detect conflicting updates.",
          "Session affinity or explicit staleness handling covers cross-region reads.",
        ],
      },
      {
        id: "tradeoffs",
        title: "Key Trade-offs",
        body: [
          "Active-active doubles baseline infrastructure cost because both regions must be ready to carry full load. In exchange, recovery time shrinks from minutes of promotion work to seconds of routing change, and users in both regions get low-latency writes. For revenue-critical APIs the trade is usually worthwhile.",
          "Multi-master replication removes a central write bottleneck but hands conflict resolution to the application. Last-writer-wins is easy to reason about operationally and dangerous for counters, inventories, and state machines. Where commutative semantics are needed, teams model updates as deltas or use atomic increment operations rather than whole-item overwrites.",
          "Routing introduces its own trade-offs. DNS-based failover is cheap but bounded by TTL and client caching; an anycast accelerator reacts faster at additional cost. The right choice depends on whether the service's availability target tolerates a minute of misrouted requests.",
          "Finally, the design trades strong consistency for regional independence. Teams must classify data into what needs linearizable semantics and what tolerates a second of lag, then apply conditional writes or a single-writer rule only to the former.",
        ],
        bullets: [
          "Double infrastructure cost in exchange for fast, low-risk failover.",
          "Multi-master writes demand explicit conflict modeling in application code.",
          "DNS TTL versus anycast is a cost-versus-failover-speed decision.",
          "Bounded staleness is acceptable for many reads but not for all state transitions.",
        ],
      },
      {
        id: "failures",
        title: "Failure Modes & Bottlenecks",
        body: [
          "The most dangerous failure is a silent lost update: two regions write the same item within the replication window and last-writer-wins discards one change. Conditional expressions and version fields turn that into a detectable retry, but only if every write path follows the discipline. A single legacy client that omits the condition can break the guarantee.",
          "Replication lag under burst load leaves regions diverged longer than expected. A user may update a profile in one region and see the old value in another after a routing shift. Monitoring replication lag as a first-class SLO is essential, because error-rate dashboards will look perfectly healthy during this divergence.",
          "Regional failover can overload the surviving cell if it was not sized for full traffic. Latency spikes then trigger more retries, and retries amplify load. Rate limiting and circuit breakers at the entry layer keep the surviving region from being knocked over by its own success.",
          "Health checks can also mislead: a region may pass shallow HTTP checks while its database replica is broken. Deep health checks that exercise a local read and write catch this, and a false positive should withdraw a cell conservatively rather than keep sending traffic into a degraded database.",
        ],
        bullets: [
          "Concurrent writes can be lost without conditional version checks.",
          "Replication lag creates read-after-write violations across regions.",
          "Failover traffic can saturate the surviving cell and trigger retry storms.",
          "Shallow health checks miss replica-level failures inside a cell.",
        ],
      },
      {
        id: "patterns",
        title: "Reusable System Design Patterns",
        body: [
          "Active-active cells are a general antidote to slow failover: keep two identical stacks warm and make routing the only switch. The pattern applies to APIs, workers, and even stream processors, provided each unit of work can be owned by exactly one cell at a time.",
          "Where multi-master replication exists, model conflicts explicitly. Either make operations commutative, add versions and conditions, or assign a single writer per entity. The last-writer-wins default should be a conscious choice, not an accident of the database.",
          "Tie routing to deep health signals, not just process liveness. A regional endpoint is healthy only if its dependencies are healthy, and the cost of a false negative is far lower than the cost of routing into a broken database.",
          "Design for bounded staleness as a product property. Show users their own writes immediately through local routing or session affinity, and make remote updates visibly eventually consistent instead of hiding the delay behind an incorrect strong-consistency claim.",
        ],
        bullets: [
          "Keep cells warm so failover is a routing change, not a scale-up.",
          "Make conflicting operations commutative or version-checked.",
          "Use deep health checks that exercise regional dependencies.",
          "Treat bounded staleness as an explicit user-facing design decision.",
        ],
      },
    ],
    quizzes: [
      {
        id: "aws-q1",
        articleId: "aws-multi-region-active-active",
        concept: "Conflict resolution in multi-master replication",
        domain: "Data Replication",
        scenario:
          "Two users update the same account record in different regions within the one-second replication window. Both writes succeed locally, and the last-writer-wins rule discards one of them. The business requires that neither legitimate change be silently lost.",
        options: [
          {
            id: "a",
            text: "Add a version field and a conditional write so a stale update fails and the service can retry on the latest value.",
          },
          { id: "b", text: "Accept last-writer-wins and increase replication frequency to reduce the collision window." },
          { id: "c", text: "Route all writes to a single designated region and turn the second region read-only." },
          { id: "d", text: "Resolve conflicts in the client by choosing whichever response arrives first." },
        ],
        correctOptionId: "a",
        explanation:
          "Condition expressions make concurrent modification detectable, allowing a deliberate retry or merge against the current value. Faster replication shrinks the window but can never eliminate it in an asynchronous multi-master system.",
        wrongExplanations: {
          b: "Increasing frequency reduces but does not remove the race, and silent loss is still possible under network delay.",
          c: "Single-writer routing is a valid alternative design, but it abandons the active-active write requirement stated in the scenario.",
          d: "Client arrival order is arbitrary and unrelated to causality, so it cannot prevent lost updates.",
        },
      },
      {
        id: "aws-q2",
        articleId: "aws-multi-region-active-active",
        concept: "Failover mechanics for warm cells",
        domain: "Data Replication",
        scenario:
          "US-East suffers a partial network partition: instances are up and answer simple health checks, but writes to the local replica are timing out. Traffic keeps arriving there and users see failures while EU-West is healthy.",
        options: [
          {
            id: "a",
            text: "Use deep health checks that perform a local read and write probe, withdraw the unhealthy cell, and shift traffic to the other warm region.",
          },
          { id: "b", text: "Increase the DNS TTL to 300 seconds so clients cache the healthy endpoint longer." },
          { id: "c", text: "Scale out more instances in US-East to compensate for the failing writes." },
          { id: "d", text: "Wait for the replica to recover and queue all writes in the application memory." },
        ],
        correctOptionId: "a",
        explanation:
          "A shallow liveness check cannot see a broken database dependency; probing an actual read and write makes the cell's true health visible. Because the other cell is warm, withdrawing the bad one simply redirects traffic.",
        wrongExplanations: {
          b: "A longer TTL makes clients hold onto a bad endpoint even longer, worsening the incident.",
          c: "Adding compute cannot fix a data-layer timeout and increases cost during the outage.",
          d: "Unbounded in-memory queues risk data loss on restart and leave users waiting without any success path.",
        },
      },
      {
        id: "aws-q3",
        articleId: "aws-multi-region-active-active",
        concept: "Cross-region read-after-write",
        domain: "Data Replication",
        scenario:
          "A user submits an update in US-East, then a routing change sends their very next read to EU-West about 100 ms later. The read returns the old value because replication has not finished, and the user files a bug report.",
        options: [
          {
            id: "a",
            text: "Pin the user session to the region that served the write, or explicitly design the UI for a one-second staleness window.",
          },
          { id: "b", text: "Make every write wait for synchronous replication to all regions before returning." },
          { id: "c", text: "Disable the second region for reads entirely and serve all reads from US-East." },
          { id: "d", text: "Cache the write response in the browser and never re-fetch it." },
        ],
        correctOptionId: "a",
        explanation:
          "Session affinity aligns reads with the replica that accepted the write, which is the cheapest way to give the writer a consistent view. Where affinity is impossible, an explicitly bounded staleness contract is honest and testable.",
        wrongExplanations: {
          b: "Synchronous cross-region writes reintroduce intercontinental latency on the hot path and negate a main benefit of the design.",
          c: "Serving all reads from one region discards the latency and availability benefits of a second active region.",
          d: "Never re-fetching hides real server state and produces incorrect behavior for any subsequent update.",
        },
      },
    ],
    tags: ["active-active", "multi-region", "global tables", "DynamoDB", "failover"],
  },

  {
    id: "grab-distributed-tracing",
    sourceId: "grab",
    sourceName: "Grab Engineering",
    title: "Microservice Observability at Grab: Distributed Tracing Across Thousands of Services",
    url: "https://engineering.grab.com/",
    publishedAt: "2023-09-21",
    domain: "Observability",
    difficulty: "Intermediate",
    patterns: [
      {
        id: "trace-context-propagation",
        label: "End-to-end trace context propagation.",
        description:
          "A single trace ID and per-span IDs travel in request headers and message metadata, stitching a fan-out of services into one causal timeline.",
      },
      {
        id: "adaptive-sampling",
        label: "Head and tail sampling",
        description:
          "A low-rate baseline sample controls cost while collectors retain 100% of slow or failed traces where debugging value is highest.",
      },
      {
        id: "tiered-trace-storage",
        label: "Indexed summaries plus full-trace blobs",
        description:
          "A searchable index holds span summaries while complete traces live in cheap object storage, balancing query speed against retention cost.",
      },
    ],
    hook:
      "When a ride booking spans dozens of microservices, a single 'booking failed' alert tells an on-call engineer almost nothing about which hop added two seconds of latency. Grab's move from a monolith to thousands of services turned isolated logs and metrics into a debugging dead end. Distributed tracing gave every request a correlation ID and a timeline of spans, so teams could follow a booking across services, queues, and data stores.",
    primaryPattern: "End-to-end trace context propagation with adaptive sampling",
    readMinutes: 10,
    scaleContext: {
      summary:
        "Grab runs thousands of services across multiple regions, with request rates that vary sharply by city and time of day. The tracing backend must ingest hundreds of thousands of spans per second without becoming a bottleneck or a cost explosion. The payoff is a per-request critical path that aggregate metrics fundamentally cannot provide.",
      metrics: [
        { label: "Instrumented services", value: "2,000+" },
        { label: "Peak span ingest", value: "~150k spans/sec" },
        { label: "Trace search latency", value: "p95 under 3 seconds" },
        { label: "Sampling policy", value: "1% baseline plus 100% of errors" },
      ],
      failureContext:
        "With uncorrelated logs, a fan-out of ten services produces thousands of lines per request and no causal order. Metrics reveal that a p99 regressed but not which downstream call caused it. Recording every span is prohibitively expensive, while uniform 1% sampling almost never captures the rare failed request that needs debugging.",
    },
    diagram: {
      nodes: [
        {
          id: "rider",
          position: { x: 0, y: 280 },
          data: {
            label: "Rider App",
            kind: "client",
            role: "Starts a booking request and injects a trace ID into outgoing headers so every downstream hop joins the same trace.",
            scalingLimit: "Millions of concurrent mobile sessions; trace headers add a few dozen bytes per request.",
            rationale: "An anchored trace ID at the entry point makes cross-service causality possible.",
            metric: "2M+ daily bookings",
          },
        },
        {
          id: "gateway",
          position: { x: 240, y: 280 },
          data: {
            label: "Edge API Gateway",
            kind: "gateway",
            role: "Extracts or creates trace context, applies the initial sampling decision, and propagates headers to internal services.",
            scalingLimit: "Must add less than 1 ms overhead per request at peak.",
            rationale: "A single propagation point prevents dropped headers from breaking traces silently.",
          },
        },
        {
          id: "booking",
          position: { x: 480, y: 140 },
          data: {
            label: "Booking Service",
            kind: "service",
            role: "Orchestrates the ride flow and emits spans for each downstream RPC, forming the trace's critical path.",
            scalingLimit: "Fan-out to roughly ten services per booking multiplies span volume.",
            rationale: "Owning orchestration makes this the most valuable service to instrument deeply.",
          },
        },
        {
          id: "matching",
          position: { x: 720, y: 140 },
          data: {
            label: "Driver Matching Service",
            kind: "service",
            role: "Queries nearby drivers and calls pricing and fraud services, emitting child spans for each stage.",
            scalingLimit: "Geo-query latency spikes under hot-city load.",
            rationale: "Frequently the dominant latency contributor, so it receives detailed instrumentation.",
          },
        },
        {
          id: "kafka",
          position: { x: 720, y: 320 },
          data: {
            label: "Kafka Event Bus",
            kind: "queue",
            role: "Carries asynchronous ride events with trace context in message headers so consumers continue the same trace.",
            scalingLimit: "Consumer lag breaks the intuitive continuity of a trace across delayed events.",
            rationale: "Header propagation preserves lineage across asynchronous boundaries without custom logging.",
          },
        },
        {
          id: "collector",
          position: { x: 960, y: 140 },
          data: {
            label: "Trace Collector / Agent",
            kind: "worker",
            role: "Batches spans from services, applies tail-sampling rules, and forwards batches to the backend with backpressure.",
            scalingLimit: "Around 150k spans/sec; buffered queues drop spans when saturated.",
            rationale: "Decoupling applications from storage lets sampling policy change without redeploying services.",
            metric: "150k spans/sec",
          },
        },
        {
          id: "backend",
          position: { x: 960, y: 320 },
          data: {
            label: "Trace Index + Object Store",
            kind: "storage",
            role: "Indexes a searchable span summary and stores complete traces in cheap object storage for full-fidelity debugging.",
            scalingLimit: "Index write throughput and roughly 30 days of retention budget.",
            rationale: "A hybrid index/blob layout makes high-fidelity traces affordable at this volume.",
          },
        },
      ],
      edges: [
        { id: "trace-e1", from: "rider", to: "gateway", label: "booking request", protocol: "HTTPS" },
        { id: "trace-e2", from: "gateway", to: "booking", label: "propagated trace context", protocol: "W3C traceparent" },
        { id: "trace-e3", from: "booking", to: "matching", label: "RPC with child span", protocol: "gRPC" },
        { id: "trace-e4", from: "matching", to: "kafka", label: "ride event with context", protocol: "Kafka headers" },
        {
          id: "trace-e5",
          from: "booking",
          to: "collector",
          label: "span batch",
          protocol: "OTLP",
          bottleneck: true,
        },
        { id: "trace-e6", from: "matching", to: "collector", label: "span batch", protocol: "OTLP" },
        { id: "trace-e7", from: "kafka", to: "collector", label: "consumer spans", protocol: "OTLP" },
        { id: "trace-e8", from: "collector", to: "backend", label: "indexed batches", protocol: "OTLP / S3", bottleneck: true },
      ],
      steps: [
        {
          id: "trace-step-1",
          title: "The trace is born at the edge",
          narration:
            "The gateway accepts the request, starts a trace if none exists, records the sampling decision, and injects a trace ID into every outgoing call.",
          edgeIds: ["trace-e1", "trace-e2"],
          nodeIds: ["rider", "gateway", "booking"],
        },
        {
          id: "trace-step-2",
          title: "Spans follow the synchronous fan-out",
          narration:
            "Booking calls matching, pricing, and fraud checks. Each service creates child spans carrying the same trace ID, producing a causal tree of the request's critical path.",
          edgeIds: ["trace-e3"],
          nodeIds: ["booking", "matching"],
        },
        {
          id: "trace-step-3",
          title: "Context survives the asynchronous hop",
          narration:
            "When matching publishes a ride event to Kafka, it copies trace context into message headers so consumers emit spans attached to the original trace.",
          edgeIds: ["trace-e4"],
          nodeIds: ["matching", "kafka"],
        },
        {
          id: "trace-step-4",
          title: "Collectors sample and store",
          narration:
            "Agents batch spans and forward them to collectors, which keep slow and failed traces at full rate. Indexed summaries go to fast storage while full traces land in object storage.",
          edgeIds: ["trace-e5", "trace-e6", "trace-e7", "trace-e8"],
          nodeIds: ["booking", "matching", "kafka", "collector", "backend"],
        },
      ],
    },
    sections: [
      {
        id: "mechanics",
        title: "How It Actually Works",
        body: [
          "A trace is a tree of spans, each with a trace ID, a span ID, and a parent ID. Standard W3C headers such as `traceparent` propagate that identity through HTTP and gRPC calls, so an SDK can automatically nest child spans under the caller. Automatic instrumentation for frameworks and database drivers matters more than hand-written spans because it covers the services nobody remembers to instrument.",
          "Sampling happens at two points. Head sampling at the gateway keeps a small baseline percentage of all requests, which makes aggregate latency distributions statistically useful. Tail sampling at the collector keeps every trace containing an error or exceeding a latency threshold, which is exactly the population an engineer wants during an incident.",
          "Collectors sit between applications and storage. Services export batches over OTLP to a local agent, which buffers and forwards them with backpressure so a storage slowdown does not stall business traffic. Changing sampling rules or export destinations becomes a collector configuration change, not a fleet-wide redeploy.",
          "Storage is split: a fast index holds span summaries keyed by trace ID, service, and time range, while complete traces go to cheap object storage. A query first finds candidate trace IDs in the index, then fetches full payloads only for the traces the engineer opens. Logs and metrics carry the same trace IDs as exemplars, closing the loop between a metric spike and the request that caused it.",
        ],
        bullets: [
          "W3C trace context propagates identity across HTTP, gRPC, and message headers.",
          "Head sampling preserves representativeness; tail sampling preserves failures.",
          "Collector agents buffer spans so backend slowness never blocks application traffic.",
          "Indexed summaries plus object storage balance query speed and retention cost.",
        ],
      },
      {
        id: "tradeoffs",
        title: "Key Trade-offs",
        body: [
          "Instrumentation is not free. Every span consumes CPU, memory, and network bytes, and exhaustive database statement capture can add measurable latency to a hot path. Teams instrument the framework and RPC boundaries broadly, then add detail selectively where investigations repeatedly need it.",
          "Sampling introduces bias. A low baseline rate is fine for distributions but useless for rare failures, which is why error-driven tail sampling exists. Tail sampling requires buffering a complete trace before deciding, so collectors need memory proportional to in-flight traces and a maximum wait time to bound latency.",
          "Storage design trades query flexibility against cost. A rich index with many searchable tags makes debugging fast but multiplies write amplification and storage cost. Restricting indexed dimensions to service, operation, status, and duration keeps the index manageable while full payloads remain available in object storage.",
          "There is also a privacy trade-off. Spans can accidentally carry user identifiers, payment data, or location. Trace attribute allowlists and scrubbing at the collector are necessary so that observability does not become an uncontrolled data-copying mechanism.",
        ],
        bullets: [
          "Span overhead must stay below a few percent of request latency.",
          "Tail sampling needs buffers and a maximum decision window.",
          "Index fewer dimensions to control write amplification and cost.",
          "Scrub sensitive attributes at the collector before storage.",
        ],
      },
      {
        id: "failures",
        title: "Failure Modes & Bottlenecks",
        body: [
          "The most common failure is a broken propagation boundary. A service that drops incoming headers, a thread pool that fails to inherit context, or a queue that discards message headers produces an orphan trace that ends abruptly. These gaps are hard to spot because each service still emits perfectly valid spans on its own.",
          "Clock skew between hosts can make child spans appear to start before their parents, producing negative durations and misleading critical paths. Using monotonic clocks for duration measurement and correcting wall-clock offsets at the collector avoids drawing conclusions from timestamps that were never comparable.",
          "Collector overload is a real bottleneck. When span volume exceeds export capacity, agents drop spans, often the ones from the busiest and most interesting services. Queue depth and drop counters must be monitored as carefully as application error rates, otherwise the observability system fails silently during exactly the incident it should explain.",
          "High-cardinality attributes such as raw URLs or user IDs can create hot index partitions and slow searches. A routing rule that samples 1% of requests may still generate an enormous absolute volume at peak, so capacity planning must use absolute span counts rather than percentages.",
        ],
        bullets: [
          "Dropped headers at async boundaries create orphan traces.",
          "Clock skew yields negative or misleading span durations.",
          "Collector queue saturation silently drops the most valuable spans.",
          "High-cardinality attributes create index hotspots and slow queries.",
        ],
      },
      {
        id: "patterns",
        title: "Reusable System Design Patterns",
        body: [
          "Correlate first, analyze second. A single propagated identifier is worth more than perfectly structured logs that cannot be joined across services. The same pattern applies to request IDs, job IDs, and saga IDs in any distributed workflow.",
          "Sample for the question, not for the percentage. Representativeness supports dashboards; error- and latency-driven retention supports debugging. Combining the two in one pipeline gives both without paying to store everything.",
          "Put a buffering tier between producers and analytics storage. Whether the payload is spans, events, or metrics, an agent that absorbs bursts protects the application and lets the backend scale independently.",
          "Finally, link the three observability signals. A metric alerts you, a trace shows you where, and logs show you why. Sharing identifiers across all three is what turns them from separate dashboards into one debugging tool.",
        ],
        bullets: [
          "Propagate one identifier everywhere before optimizing log detail.",
          "Combine representative sampling with error-driven tail sampling.",
          "Buffer telemetry locally to decouple producers from storage.",
          "Share trace IDs across metrics, logs, and traces.",
        ],
      },
    ],
    quizzes: [
      {
        id: "grab-q1",
        articleId: "grab-distributed-tracing",
        concept: "Tail sampling for debugging latency regressions",
        domain: "Observability",
        scenario:
          "Booking p99 latency doubled after a release, but every service dashboard shows normal error rates and average latency. The team needs to identify which downstream call added the time without storing every span in the fleet.",
        options: [
          {
            id: "a",
            text: "Configure collectors to retain 100% of traces exceeding the latency threshold and inspect their critical paths.",
          },
          { id: "b", text: "Raise global log level to DEBUG for all services during the incident." },
          { id: "c", text: "Increase CPU allocation for every service because averages look healthy." },
          { id: "d", text: "Disable sampling entirely for one hour and store all spans." },
        ],
        correctOptionId: "a",
        explanation:
          "Tail sampling keeps exactly the slow traces that contain the regression, making the critical path visible without the cost of storing all traffic. Aggregate dashboards cannot attribute a p99 change to a specific downstream call.",
        wrongExplanations: {
          b: "DEBUG logs still lack cross-service causal order and would generate enormous uncorrelated volume.",
          c: "Healthy averages do not indicate CPU starvation, and scaling blindly does not identify the offending call.",
          d: "Disabling sampling at this scale overwhelms storage and budgets while adding no attribution that threshold sampling lacks.",
        },
      },
      {
        id: "grab-q2",
        articleId: "grab-distributed-tracing",
        concept: "Trace context across asynchronous boundaries",
        domain: "Observability",
        scenario:
          "A ride booking flows through Kafka before a driver-matching consumer processes it. Traces end at the publish call, and the consumer's spans appear as separate unrelated traces, so engineers cannot see end-to-end latency.",
        options: [
          {
            id: "a",
            text: "Copy trace and span context into Kafka message headers and extract it in the consumer before creating child spans.",
          },
          { id: "b", text: "Log the booking ID manually in both services and join logs by timestamp." },
          { id: "c", text: "Sample only at the publisher and let the consumer generate fresh trace IDs." },
          { id: "d", text: "Rely on Kafka offsets to infer causal ordering between spans." },
        ],
        correctOptionId: "a",
        explanation:
          "Message headers are the standard carrier for trace context across asynchronous hops, letting the consumer continue the original trace. Timestamp joins and offsets are unreliable proxies for causality under concurrency and consumer lag.",
        wrongExplanations: {
          b: "Timestamp joins are approximate and break whenever multiple bookings are processed concurrently.",
          c: "Fresh IDs create disconnected traces and defeat the purpose of end-to-end visibility.",
          d: "Offsets describe partition order, not the parent-child relationship between service operations.",
        },
      },
      {
        id: "grab-q3",
        articleId: "grab-distributed-tracing",
        concept: "Clock skew effects on span timing",
        domain: "Observability",
        scenario:
          "A trace viewer shows a child span starting 40 ms before its parent and reports a negative duration for a network call. Hosts are in different availability zones and use NTP with occasional drift.",
        options: [
          {
            id: "a",
            text: "Measure durations from monotonic clocks locally and correct wall-clock offsets at the collector before rendering the trace.",
          },
          { id: "b", text: "Discard all spans whose timestamps disagree so the UI never shows anomalies." },
          { id: "c", text: "Sort spans by trace ID instead of timestamp." },
          { id: "d", text: "Increase the sampling rate so more spans average out the error." },
        ],
        correctOptionId: "a",
        explanation:
          "Monotonic clocks give correct durations within a process, and offset correction aligns wall-clock timestamps across hosts. More samples cannot fix a systematic time error, and dropping spans loses the very trace under investigation.",
        wrongExplanations: {
          b: "Discarding disagreeing spans removes useful data and hides the underlying clock problem.",
          c: "Trace IDs carry no time information, so sorting by them cannot reconstruct a timeline.",
          d: "Sampling rate changes sample count, not clock accuracy; the negative durations would persist.",
        },
      },
    ],
    tags: ["distributed tracing", "OpenTelemetry", "sampling", "observability", "microservices"],
  },

  {
    id: "instagram-sharded-postgres",
    sourceId: "highscalability",
    sourceName: "High Scalability",
    title: "Instagram's Sharded PostgreSQL and Memcached Tier: Scaling Photo Sharing to Billions of Users",
    url: "http://highscalability.com/",
    publishedAt: "2022-05-17",
    domain: "Sharding & Partitioning",
    difficulty: "Intermediate",
    patterns: [
      {
        id: "app-level-sharding",
        label: "Application-level sharding by user ID",
        description:
          "User IDs map deterministically to logical Postgres shards, keeping a user's social graph and feed data together on one shard.",
      },
      {
        id: "read-through-cache",
        label: "Read-through memcached tier",
        description:
          "Feed lists, photo metadata, and social counters are cached with high hit rates, so relational queries are reserved for fills and writes.",
      },
      {
        id: "async-fanout",
        label: "Asynchronous social graph fan-out",
        description:
          "Likes and follows are written to follower feed lists by background workers, removing expensive fan-out from the request path.",
      },
    ],
    hook:
      "Instagram's photo feed is an extreme read-mostly workload: a small number of writes create relationships that are read millions of times. A single Postgres instance, even with read replicas, ran out of write capacity and index memory long before user growth slowed. Instagram sharded Postgres by user ID and placed a memcached tier in front, accepting eventual consistency for social counts in exchange for cheap, fast reads.",
    primaryPattern: "Application-level sharding with a read-through cache",
    readMinutes: 11,
    scaleContext: {
      summary:
        "Instagram builds feeds from follow relationships, photo metadata, and like counts stored across hundreds of logical Postgres shards. Each shard has replicas, while memcached absorbs the overwhelming majority of reads. Sharding lives in application code because key distribution and access patterns are well understood and stable.",
      metrics: [
        { label: "Photo uploads", value: "~25 million per day" },
        { label: "Logical shards", value: "100+, each with read replicas" },
        { label: "Memcached hit rate", value: "over 95%" },
        { label: "Feed read p99", value: "under 10 ms from cache" },
      ],
      failureContext:
        "Vertical scaling hits a hard ceiling: one primary cannot absorb the write volume from likes and follows, and replicas lag under heavy read load. Partitioning by photo ID would spread a single user's feed across every shard, turning one page load into dozens of queries. A shared cache cluster also becomes a contention point and a stale-data source when writes bypass invalidation.",
    },
    diagram: {
      nodes: [
        {
          id: "client",
          position: { x: 0, y: 280 },
          data: {
            label: "iOS / Android / Web Clients",
            kind: "client",
            role: "Request feeds and photo metadata; read traffic outweighs writes by orders of magnitude.",
            scalingLimit: "Millions of concurrent users with mobile network latency dominating the tail.",
            rationale: "Thin clients keep all caching and shard decisions server-side.",
            metric: "1B+ monthly users",
          },
        },
        {
          id: "django",
          position: { x: 240, y: 280 },
          data: {
            label: "Django Application Servers",
            kind: "service",
            role: "Parse requests, derive shard IDs from user IDs, and orchestrate cache and database access.",
            scalingLimit: "Stateless fleet; hot-user requests can concentrate on a few hosts.",
            rationale: "Application-level routing allows custom fan-out and batching that a proxy cannot express.",
          },
        },
        {
          id: "cache",
          position: { x: 480, y: 140 },
          data: {
            label: "Memcached Tier",
            kind: "cache",
            role: "Read-through store for user feeds, photo metadata, and social counters with a hit rate above 95%.",
            scalingLimit: "RAM capacity and hot keys; a flushed cluster drives a thundering herd into Postgres.",
            rationale: "Sub-millisecond access with no persistence is ideal when Postgres remains authoritative.",
            metric: ">95% hit rate",
          },
        },
        {
          id: "router",
          position: { x: 480, y: 320 },
          data: {
            label: "Shard Router / ID Generator",
            kind: "coordinator",
            role: "Maps user IDs to logical shards and allocates roughly time-sortable photo IDs for feed ordering.",
            scalingLimit: "Routing table changes require careful backfill before a hot user can be moved.",
            rationale: "Deterministic mapping avoids a database lookup just to locate the right database.",
          },
        },
        {
          id: "primary",
          position: { x: 720, y: 140 },
          data: {
            label: "Postgres Primary (per shard)",
            kind: "database",
            role: "Stores authoritative rows for a subset of users and accepts writes for likes, follows, and uploads.",
            scalingLimit: "Roughly 5-10k writes/sec per primary before replication lag becomes painful.",
            rationale: "Relational transactions make social graph updates simple and durable.",
          },
        },
        {
          id: "replica",
          position: { x: 960, y: 140 },
          data: {
            label: "Postgres Read Replicas",
            kind: "database",
            role: "Serve cache-refill reads and analytics queries, isolating the primary from read volume.",
            scalingLimit: "Replica lag of tens to hundreds of milliseconds under burst load.",
            rationale: "Cheap read scale without changing the application data model.",
          },
        },
        {
          id: "fanout",
          position: { x: 720, y: 320 },
          data: {
            label: "Async Fan-out Workers",
            kind: "worker",
            role: "Write like and follow events into each follower's feed cache and update denormalized counters in batches.",
            scalingLimit: "Celebrity accounts cause fan-out storms, bounded by queue depth and rate caps.",
            rationale: "Moves expensive write amplification off the synchronous request path.",
          },
        },
      ],
      edges: [
        { id: "ig-e1", from: "client", to: "django", label: "feed / photo request", protocol: "HTTPS" },
        {
          id: "ig-e2",
          from: "django",
          to: "cache",
          label: "read-through GET",
          protocol: "memcached",
          bottleneck: true,
        },
        { id: "ig-e3", from: "django", to: "router", label: "resolve shard for user ID", protocol: "in-process" },
        { id: "ig-e4", from: "router", to: "primary", label: "authoritative read/write", protocol: "SQL" },
        { id: "ig-e5", from: "primary", to: "replica", label: "streaming replication", protocol: "WAL" },
        {
          id: "ig-e6",
          from: "django",
          to: "replica",
          label: "cache-miss refill",
          protocol: "SQL",
          bottleneck: true,
        },
        { id: "ig-e7", from: "django", to: "fanout", label: "like / follow event", protocol: "queue" },
        { id: "ig-e8", from: "fanout", to: "cache", label: "populate feed lists", protocol: "memcached" },
      ],
      steps: [
        {
          id: "ig-step-1",
          title: "Feed read hits memcached",
          narration:
            "The app computes cache keys for the user's feed list and photo metadata. With a hit rate above 95%, the page is assembled without touching a database.",
          edgeIds: ["ig-e1", "ig-e2"],
          nodeIds: ["client", "django", "cache"],
        },
        {
          id: "ig-step-2",
          title: "A miss resolves the correct shard",
          narration:
            "On a miss the router maps the user ID to a logical shard, and the app queries a read replica to refill the cache. The primary stays insulated from read volume.",
          edgeIds: ["ig-e3", "ig-e4", "ig-e6"],
          nodeIds: ["django", "router", "primary", "replica"],
        },
        {
          id: "ig-step-3",
          title: "Writes commit on one primary",
          narration:
            "Likes and follows are transactional updates on the owning shard, then streamed to replicas via write-ahead log replication.",
          edgeIds: ["ig-e4", "ig-e5"],
          nodeIds: ["router", "primary", "replica"],
        },
        {
          id: "ig-step-4",
          title: "Fan-out updates follower feeds",
          narration:
            "A worker consumes the event and inserts the new item into each follower's cached feed list, amortizing the cost of a celebrity post over time instead of charging it to the request.",
          edgeIds: ["ig-e7", "ig-e8"],
          nodeIds: ["django", "fanout", "cache"],
        },
      ],
    },
    sections: [
      {
        id: "mechanics",
        title: "How It Actually Works",
        body: [
          "Sharding is keyed by user ID through a deterministic mapping to logical shards. Each logical shard is a Postgres primary with replicas, and a mapping table allows a user to be moved without changing the hash function. Photo IDs are roughly time-sortable, which lets a feed be assembled by reading a small number of per-user lists rather than querying a global timeline table.",
          "Reads are served through memcached. The application computes keys for the follow graph, feed lists, photo metadata, and counters, then reads them directly. A miss falls through to a read replica and repopulates the cache, keeping the primary focused on writes. Because memcached is not persistent, a cold cluster is a performance event, not a data-loss event.",
          "Writes go to the owning shard's primary inside a transaction. A like or follow also produces an event consumed by fan-out workers, which insert entries into cached feeds for the relevant followers. This denormalization is what makes a feed read a handful of cache GETs instead of a large join across the social graph.",
          "Consistency is deliberately split. The writer's own action is updated in the cache synchronously, while other users' feed entries and count adjustments arrive shortly afterward. That is acceptable for a like count, but follow relationships are treated more carefully because a stale follow list is much more visible to users.",
        ],
        bullets: [
          "User ID determines the logical shard; a mapping table permits movement.",
          "Memcached holds feed lists, metadata, and counters with over 95% hits.",
          "Misses read replicas so primaries stay focused on writes.",
          "Async fan-out denormalizes social events into follower feed lists.",
        ],
      },
      {
        id: "tradeoffs",
        title: "Key Trade-offs",
        body: [
          "Application-level sharding gives precise control over fan-out and batching, but the application owns rebalancing, failover, and cross-shard queries. Managed distributed SQL could remove some of that work, yet it would also remove the ability to tailor placement to a social graph whose shape is well known in advance.",
          "Denormalizing feeds into cache lists makes reads extremely cheap and writes expensive. That is the right trade for a read-dominated product, but it means a single celebrity post can generate millions of cache writes. Queue depth and fan-out rate become capacity dimensions as important as database QPS.",
          "Eventual consistency for counters is harmless; eventual consistency for social relationships is not. Teams classify data by user visibility: a like count may lag a second, while a newly followed account should appear immediately in the follower's own view. Different fields therefore take different write paths.",
          "Memcached's simplicity is also a limitation. There is no persistence, no query language, and no strong invalidation across a large cluster. The design compensates with short TTLs, explicit invalidation on writes, and the fact that Postgres can always rebuild cached values.",
        ],
        bullets: [
          "Control over placement in exchange for owning rebalancing logic.",
          "Cheap denormalized reads paid for by expensive write fan-out.",
          "Tolerance for stale counters but not stale follow relationships.",
          "Simple volatile cache backed by a durable, rebuildable source of truth.",
        ],
      },
      {
        id: "failures",
        title: "Failure Modes & Bottlenecks",
        body: [
          "A memcached restart or network blip produces a stampede: millions of keys are missed at once and every request falls through to Postgres. Request coalescing, stale-while-revalidate, and gradual cache warming are needed so a cache event does not become a database outage.",
          "Hot keys are a persistent problem. A celebrity profile or a trending photo is read far more often than the average object, and a single cache host can saturate. Replicating hot keys and adding local in-process caches reduces the pressure, but the fan-out workers can still lag when a celebrity posts.",
          "Replica lag leads to stale cache refills: a miss is filled from a replica that has not yet received the latest write, overwriting a fresher cached value. Reading critical fields from the primary, or attaching versions to cached entries, prevents a stale refill from regressing state.",
          "Shard movement is risky. Moving a hot user requires copying data, replaying changes, and switching the mapping atomically. A mistake can leave two primaries accepting writes for the same user, which is a split-brain condition that must be detected and repaired with care.",
        ],
        bullets: [
          "Cache flush stampedes can overwhelm Postgres with refill traffic.",
          "Celebrity keys saturate cache hosts and saturate fan-out queues.",
          "Lagging replicas can refill caches with stale values.",
          "Incorrect shard migration can create dual primaries for one user.",
        ],
      },
      {
        id: "patterns",
        title: "Reusable System Design Patterns",
        body: [
          "Partition by the entity whose data is accessed together. Choosing user ID kept a person's social graph and feed on one shard, avoiding cross-shard joins for the most common operation. Partitioning by the wrong key is the hardest mistake to fix later.",
          "Denormalize along the read path, not the write path. Store a precomputed feed list so reads are cheap, and pay the amplification cost asynchronously in workers where it can be queued, retried, and rate-limited.",
          "Separate consistency by field. Not all data deserves the same treatment; classifying values by how obvious staleness is to a user lets the system be fast where it is safe and correct where it matters.",
          "Treat the cache as rebuildable, not authoritative. That mental model simplifies recovery, encourages short TTLs, and keeps the durable database as the single place where correctness is enforced.",
        ],
        bullets: [
          "Shard by the entity that is read together, not by an arbitrary ID.",
          "Precompute read models asynchronously at write time.",
          "Classify consistency requirements per field, not per database.",
          "Keep the cache disposable and the database authoritative.",
        ],
      },
    ],
    quizzes: [
      {
        id: "ig-q1",
        articleId: "instagram-sharded-postgres",
        concept: "Choosing a shard key for feed workloads",
        domain: "Sharding & Partitioning",
        scenario:
          "A feed page must show photos from hundreds of followed users. An engineer proposes sharding the photo table by photo ID, which spreads writes evenly, but each feed read would then query many shards.",
        options: [
          {
            id: "a",
            text: "Shard by user ID and store per-user feed lists as a cached read model so a feed page needs only a few local lookups.",
          },
          { id: "b", text: "Shard by photo ID and accept a scatter-gather query for every feed request." },
          { id: "c", text: "Keep one unsharded global timeline table with many read replicas." },
          { id: "d", text: "Shard by like count so the most popular photos are isolated." },
        ],
        correctOptionId: "a",
        explanation:
          "Sharding by user ID keeps the data needed for a user's feed together and enables a precomputed per-user read model. Even write distribution is less valuable than avoiding a hundred-shard fan-out on the dominant read path.",
        wrongExplanations: {
          b: "Scatter-gather across shards makes the most common operation slow and fragile, with tail latency set by the slowest shard.",
          c: "A single global table retains the write ceiling that sharding was introduced to remove.",
          d: "Sharding by like count creates severe skew and does not align with how feeds are read.",
        },
      },
      {
        id: "ig-q2",
        articleId: "instagram-sharded-postgres",
        concept: "Cache stampede after a cluster flush",
        domain: "Sharding & Partitioning",
        scenario:
          "A memcached cluster restart wipes all cached feed and metadata keys. Within seconds Postgres connection pools are saturated by refill queries and feed latency climbs from 10 ms to several seconds.",
        options: [
          {
            id: "a",
            text: "Add request coalescing, stale-while-revalidate, and gradual cache warmup so one refill serves many requests.",
          },
          { id: "b", text: "Increase the maximum Postgres connection count so more refills can run in parallel." },
          { id: "c", text: "Disable the cache until the database recovers from the load spike." },
          { id: "d", text: "Raise cache TTLs so entries live longer after the next flush." },
        ],
        correctOptionId: "a",
        explanation:
          "Coalescing collapses duplicate misses into one query, stale-while-revalidate serves slightly old data during recovery, and warmup spreads load over time. Raising connection limits only lets the stampede do more damage in parallel.",
        wrongExplanations: {
          b: "More connections increase database pressure and can exhaust memory or CPU rather than relieve it.",
          c: "Disabling the cache removes the protection entirely and leaves every request hitting Postgres.",
          d: "Longer TTLs do nothing about the immediate cold-start wave after a flush.",
        },
      },
      {
        id: "ig-q3",
        articleId: "instagram-sharded-postgres",
        concept: "Safe shard migration",
        domain: "Sharding & Partitioning",
        scenario:
          "A single user's data has outgrown its shard and must move to another one while likes and follows continue to arrive at high rate. The team cannot pause writes for the user.",
        options: [
          {
            id: "a",
            text: "Use an indirection mapping, backfill a copy on the target shard, replay changes, then flip the mapping atomically with a short dual-read window.",
          },
          { id: "b", text: "Recompute the modulo hash with one more shard and move all users at once." },
          { id: "c", text: "Point both shards at the user simultaneously and let last-writer-wins resolve conflicts." },
          { id: "d", text: "Move only the largest table and leave the user's graph on the original shard." },
        ],
        correctOptionId: "a",
        explanation:
          "An indirection layer decouples identity from physical placement, and backfill plus change replay keeps the copy current until an atomic cutover. A brief dual-read period catches in-flight requests without allowing dual writes.",
        wrongExplanations: {
          b: "Changing the modulo remaps nearly every user, turning one hot-user move into a fleet-wide migration.",
          c: "Allowing two writers for the same user creates split-brain state and silent data loss.",
          d: "Splitting the user's related data across shards recreates the cross-shard joins the design was meant to avoid.",
        },
      },
    ],
    tags: ["Instagram", "sharding", "memcached", "PostgreSQL", "feed fan-out"],
  },

  {
    id: "url-shortener-consistent-hash",
    sourceId: "bytebytego",
    sourceName: "ByteByteGo",
    title: "Designing a URL Shortener with Consistent Hashing and Virtual Nodes",
    url: "https://blog.bytebytego.com/",
    publishedAt: "2023-01-30",
    domain: "Consensus & Coordination",
    difficulty: "Foundational",
    patterns: [
      {
        id: "consistent-hashing-ring",
        label: "Consistent hashing ring",
        description:
          "Keys and nodes are placed on the same hash ring so each key maps to the next node clockwise, limiting remapping when membership changes.",
      },
      {
        id: "virtual-nodes",
        label: "Virtual nodes for load balance",
        description:
          "Each physical node owns many ring tokens, smoothing uneven key distribution and allowing capacity-weighted placement.",
      },
      {
        id: "base62-ids",
        label: "Base62 short codes",
        description:
          "Numeric IDs are encoded into compact alphanumeric codes, producing short, URL-safe identifiers without a slow random-collision loop.",
      },
    ],
    hook:
      "A URL shortener looks trivial until the key space reaches billions and the storage cluster must grow without a painful rehash. Static modulo partitioning scatters almost every key when a node is added, producing a migration storm and a cache-thundering herd. Consistent hashing with virtual nodes reduces remapping to roughly one over the node count and gives the service a stable, predictable growth path.",
    primaryPattern: "Consistent hashing ring with virtual nodes",
    readMinutes: 9,
    scaleContext: {
      summary:
        "Short links are small, immutable, and read-heavy, with a Zipfian hit distribution where a few links dominate traffic. The storage tier is a horizontally scaled key-value cluster that must expand without downtime. Consistent hashing supplies the coordination layer that agrees on key ownership without a central per-key allocator.",
      metrics: [
        { label: "Peak read QPS", value: "~100k requests/sec" },
        { label: "Write QPS", value: "~3k new links/sec" },
        { label: "p99 read latency", value: "under 20 ms" },
        { label: "Keys remapped when adding a node", value: "~8% at 12 nodes" },
      ],
      failureContext:
        "Modulo hashing tied to node count moves roughly nine out of ten keys when a tenth node is added. A naive ring with one token per node distributes load unevenly when hosts differ in capacity. Without a coordinated way to publish ring changes, different service instances can disagree about ownership and write to the wrong replica.",
    },
    diagram: {
      nodes: [
        {
          id: "client",
          position: { x: 0, y: 280 },
          data: {
            label: "Browser / API Client",
            kind: "client",
            role: "Creates short links and resolves them with a single HTTP request.",
            scalingLimit: "Global users; an edge cache can absorb the hottest links before they reach the service.",
            rationale: "A simple REST surface hides ring topology from callers.",
            metric: "100k QPS peak",
          },
        },
        {
          id: "lb",
          position: { x: 240, y: 280 },
          data: {
            label: "Load Balancer / API Gateway",
            kind: "gateway",
            role: "Terminates TLS and spreads requests across stateless shortener services.",
            scalingLimit: "Connection limits; a single viral link can concentrate traffic in one availability zone.",
            rationale: "Stateless services can be replaced without changing key ownership.",
          },
        },
        {
          id: "service",
          position: { x: 480, y: 140 },
          data: {
            label: "Shortener Service",
            kind: "service",
            role: "Generates base62 IDs on writes and hashes short codes to ring positions on reads.",
            scalingLimit: "CPU for ID generation; no local ownership state to synchronize.",
            rationale: "Keeping services stateless turns ring updates into a config change rather than a deploy.",
          },
        },
        {
          id: "ring",
          position: { x: 720, y: 140 },
          data: {
            label: "Consistent Hash Ring Coordinator",
            kind: "coordinator",
            role: "Maintains virtual-node tokens and maps each short code to a primary and replica owner.",
            scalingLimit: "A few thousand token entries; ring versions must be published atomically to all clients.",
            rationale: "Minimal key movement on membership change without a central key-master lookup per request.",
          },
        },
        {
          id: "cache",
          position: { x: 480, y: 320 },
          data: {
            label: "Redis / Edge Cache",
            kind: "cache",
            role: "Serves hot short codes from memory with TTLs and negative caching for unknown codes.",
            scalingLimit: "Hot-link skew plus TTL expiry can produce a localized stampede.",
            rationale: "A Zipfian workload makes a relatively small cache extremely effective.",
          },
        },
        {
          id: "storeA",
          position: { x: 960, y: 140 },
          data: {
            label: "KV Store Node A",
            kind: "database",
            role: "Owns a slice of the ring and stores key-to-URL mappings plus replicas for adjacent ranges.",
            scalingLimit: "Around 50k disk IOPS; each node owns roughly 200 virtual tokens.",
            rationale: "Virtual nodes smooth load and allow capacity to be weighted per host.",
          },
        },
        {
          id: "storeB",
          position: { x: 960, y: 320 },
          data: {
            label: "KV Store Node B",
            kind: "database",
            role: "Second owner holding replica ranges and taking over during a node failure.",
            scalingLimit: "Replica sync lag requires reconciliation between primary and replica reads.",
            rationale: "Replication on the ring gives availability without a quorum round trip on every read.",
          },
        },
      ],
      edges: [
        { id: "short-e1", from: "client", to: "lb", label: "create / resolve", protocol: "HTTPS" },
        { id: "short-e2", from: "lb", to: "service", label: "route", protocol: "HTTP" },
        {
          id: "short-e3",
          from: "service",
          to: "cache",
          label: "lookup by short code",
          protocol: "RESP",
          bottleneck: true,
        },
        {
          id: "short-e4",
          from: "service",
          to: "ring",
          label: "map key to owner",
          protocol: "gRPC",
          bottleneck: true,
        },
        { id: "short-e5", from: "ring", to: "storeA", label: "primary read/write", protocol: "gRPC" },
        { id: "short-e6", from: "ring", to: "storeB", label: "replica read", protocol: "gRPC" },
        { id: "short-e7", from: "service", to: "storeA", label: "cold read fills cache", protocol: "gRPC" },
        { id: "short-e8", from: "storeA", to: "storeB", label: "replicate range", protocol: "gRPC" },
      ],
      steps: [
        {
          id: "short-step-1",
          title: "Create a short link",
          narration:
            "The service allocates a numeric ID, encodes it in base62, and hashes the resulting code to a ring position. The primary owner for that position stores the mapping while a replica receives a copy.",
          edgeIds: ["short-e1", "short-e2", "short-e4", "short-e5", "short-e8"],
          nodeIds: ["client", "lb", "service", "ring", "storeA", "storeB"],
        },
        {
          id: "short-step-2",
          title: "Resolve a hot link from cache",
          narration:
            "Most resolution requests are answered by the cache using the short code as the key, avoiding both a ring lookup and a storage read.",
          edgeIds: ["short-e1", "short-e2", "short-e3"],
          nodeIds: ["client", "lb", "service", "cache"],
        },
        {
          id: "short-step-3",
          title: "Resolve a cold link through the ring",
          narration:
            "On a cache miss the service asks the ring which node owns the key, reads from the primary, and fills the cache with a TTL.",
          edgeIds: ["short-e4", "short-e5", "short-e7"],
          nodeIds: ["service", "ring", "storeA", "cache"],
        },
        {
          id: "short-step-4",
          title: "Grow the cluster without a full rehash",
          narration:
            "Adding a node inserts its virtual tokens on the ring. Only key ranges between the new tokens and their predecessors move, roughly one over the new node count.",
          edgeIds: ["short-e8"],
          nodeIds: ["ring", "storeA", "storeB"],
        },
      ],
    },
    sections: [
      {
        id: "mechanics",
        title: "How It Actually Works",
        body: [
          "On creation, the service allocates a monotonically increasing ID and encodes it with base62 to produce a short, URL-safe code. Hash the code to a 64-bit number and place it on a ring of hash positions; walking clockwise to the next token identifies the owning node. Deterministic ID encoding avoids the collision-and-retry loop of purely random codes while keeping the output compact.",
          "Each physical node owns multiple virtual tokens, typically a couple of hundred, placed at pseudorandom ring positions. More tokens mean a smoother share of keyspace and the ability to give a larger host more tokens. Replication maps each range to the next distinct physical nodes, so a single host failure has a predictable, bounded blast radius.",
          "Ring membership is configuration published by a coordination service with a version number. Service instances load the ring at startup and refresh on change, and each request can include or check the ring version so a stale client retries instead of writing to the wrong owner. Data movement happens before a new node starts receiving traffic for its ranges.",
          "Reads follow a cache-aside path. Hot codes are answered from an in-memory cache with a TTL, and misses consult the ring and the owning store before filling the cache. Negative caching for unknown codes prevents repeated lookups for scanners and typo storms, while an edge cache can absorb the Zipfian head of traffic entirely.",
        ],
        bullets: [
          "Base62 encoding of sequential IDs yields compact collision-free codes.",
          "Hash the code to a ring token and walk clockwise to find the owner.",
          "Virtual nodes smooth distribution and support capacity weighting.",
          "Ring versions prevent stale clients from writing to the wrong owner.",
        ],
      },
      {
        id: "tradeoffs",
        title: "Key Trade-offs",
        body: [
          "Consistent hashing minimizes movement but does not eliminate it; roughly one over N of keys still change owner when a node joins. That data has to be copied or re-fetched, so cluster growth remains an operational event even though it is no longer a full rehash.",
          "The number of virtual nodes is a tuning knob. Too few tokens produce uneven load, especially with heterogeneous hardware; too many enlarge the routing table and make membership changes more expensive. Around a couple of hundred per physical node is a practical starting point.",
          "Sequential base62 IDs are compact and collision-free but expose creation order, which leaks volume information and makes codes guessable. Random codes avoid enumeration but need collision checks. Teams choose based on whether links are security-sensitive or merely convenient.",
          "A ring coordinator simplifies ownership decisions but is itself a dependency. Publishing ring changes atomically and tracking versions avoids split-brain ownership, whereas relying on each service to gossip membership independently invites disagreement under network partitions.",
        ],
        bullets: [
          "Minimal, not zero, key movement on cluster growth.",
          "More virtual nodes smooth load but enlarge routing state.",
          "Sequential codes are short but enumerable; random codes are opaque but need collision handling.",
          "Atomic ring publication avoids inconsistent ownership views.",
        ],
      },
      {
        id: "failures",
        title: "Failure Modes & Bottlenecks",
        body: [
          "Ring version skew is the signature failure. If one service instance still believes the old topology, it will read and write a different owner than its peers. Including the ring version in requests, rejecting mismatches, and retrying after refresh turns a silent correctness bug into a recoverable error.",
          "Adding a node before its range has been copied produces a wave of cache misses and not-found responses for keys now owned by the new host. The safe sequence is to add the node with no traffic, backfill its ranges, verify, and only then publish the new ring version.",
          "Hot links are a different bottleneck. A viral short code can saturate one cache shard, and TTL expiry then sends a stampede to the storage owner. Request coalescing, stale-while-revalidate, and edge caching protect the storage tier from the head of a Zipfian distribution.",
          "Even with virtual nodes, hardware differences and hash variance can leave one node carrying noticeably more keys. Continuous per-node load monitoring and the ability to reweight token counts are necessary; consistent hashing reduces skew but cannot guarantee perfect balance.",
        ],
        bullets: [
          "Stale ring versions send reads and writes to the wrong owner.",
          "Publishing a ring before backfill causes false not-found responses.",
          "Viral links saturate one cache shard and stampede the storage owner.",
          "Hash variance leaves residual skew that must be monitored.",
        ],
      },
      {
        id: "patterns",
        title: "Reusable System Design Patterns",
        body: [
          "Consistent hashing is the standard answer to elastic key-value ownership. It appears in distributed caches, object stores, and partitioned queues whenever membership changes are expected and full rehashing is unacceptable.",
          "Virtual nodes are the balancing layer on top. Separating physical capacity from ring position lets operators add a bigger machine and simply assign it more tokens, rather than redesigning the hash function.",
          "Version the routing configuration. Any scheme in which clients independently interpret topology needs a version, an atomic publish path, and a clear retry behavior when a client is behind.",
          "Finally, combine partitioning with caching. A cache in front of a well-partitioned store handles the popular keys cheaply, while the ring provides predictability for the long tail. Neither pattern alone is sufficient under a Zipfian workload.",
        ],
        bullets: [
          "Use a hash ring for elastic ownership with minimal remapping.",
          "Assign virtual tokens to weight hosts by real capacity.",
          "Version topology and retry safely on version mismatch.",
          "Pair partitioning with caching for Zipfian read distributions.",
        ],
      },
    ],
    quizzes: [
      {
        id: "short-q1",
        articleId: "url-shortener-consistent-hash",
        concept: "Key remapping under consistent hashing",
        domain: "Consensus & Coordination",
        scenario:
          "A key-value cluster grows from ten nodes to eleven. With modulo hashing almost every key changes owner, and the resulting migration saturates the network. The team wants growth to move only the keys that must move.",
        options: [
          {
            id: "a",
            text: "Place nodes and keys on a consistent hash ring with virtual nodes, so only ranges near the new node's tokens move.",
          },
          { id: "b", text: "Keep modulo hashing but double the replica count to spread migration traffic." },
          { id: "c", text: "Store a lookup table mapping every key to a node and update all rows on growth." },
          { id: "d", text: "Hash keys by creation date so recent keys stay on the new node." },
        ],
        correctOptionId: "a",
        explanation:
          "A hash ring changes ownership only for intervals between a new token and its predecessor, roughly one over the new node count of keys. Virtual nodes keep that redistribution reasonably even across hosts.",
        wrongExplanations: {
          b: "More replicas multiply the data copied during a modulo rehash rather than reducing the number of moved keys.",
          c: "A per-key lookup table is exactly the heavyweight coordination the ring is designed to avoid.",
          d: "Hashing by creation date does not provide balanced ownership and leaves old keys stranded on old nodes.",
        },
      },
      {
        id: "short-q2",
        articleId: "url-shortener-consistent-hash",
        concept: "Topology versioning across stateless services",
        domain: "Consensus & Coordination",
        scenario:
          "After a node is added, some service instances use the new ring while others still hold the old one. Writes for the same short code land on two different nodes, and reads intermittently return not found.",
        options: [
          {
            id: "a",
            text: "Publish the ring from a coordination service with a version number and reject or retry requests whose client ring version is stale.",
          },
          { id: "b", text: "Let each service discover nodes independently and reconcile differences lazily." },
          { id: "c", text: "Increase cache TTLs so clients keep seeing their previous values." },
          { id: "d", text: "Write every key to every node so ownership no longer matters." },
        ],
        correctOptionId: "a",
        explanation:
          "A versioned, atomically published ring gives every service a consistent view and turns a stale client into a detectable retry. Independent discovery cannot guarantee agreement during the update window.",
        wrongExplanations: {
          b: "Eventual discovery means different clients genuinely disagree about ownership, which is the root cause of the bug.",
          c: "Longer TTLs mask the problem temporarily and serve stale data without fixing divergent writes.",
          d: "Writing everywhere removes partitioning entirely and multiplies write cost by the cluster size.",
        },
      },
      {
        id: "short-q3",
        articleId: "url-shortener-consistent-hash",
        concept: "Protecting storage from hot-key stampedes",
        domain: "Consensus & Coordination",
        scenario:
          "A short link goes viral and the cache entry expires. Ten thousand requests per second miss simultaneously and all hit the single owning storage node, driving its CPU to 100%.",
        options: [
          {
            id: "a",
            text: "Use request coalescing, stale-while-revalidate, and edge caching so a single refresh serves the concurrent misses.",
          },
          { id: "b", text: "Add more storage nodes to the ring so the hot key is spread across them." },
          { id: "c", text: "Remove the cache so traffic is evenly distributed by the ring." },
          { id: "d", text: "Generate a new short code for the viral link to change its hash position." },
        ],
        correctOptionId: "a",
        explanation:
          "A single key always maps to one owner, so the fix is to collapse concurrent misses and serve slightly stale data during refresh. Edge caching removes most of the traffic before it reaches the ring at all.",
        wrongExplanations: {
          b: "Consistent hashing maps one key to one owner; adding nodes does not split a single hot key.",
          c: "Removing the cache sends every read to storage continuously and makes the problem permanently worse.",
          d: "Changing the code breaks existing links and still leaves the new code with a single owner.",
        },
      },
    ],
    tags: ["consistent hashing", "URL shortener", "virtual nodes", "key partitioning", "cache-aside"],
  },

  {
    id: "cloudflare-anycast-edge",
    sourceId: "cloudflare",
    sourceName: "The Cloudflare Blog",
    title: "Anycast and the Cloudflare Edge: Serving the Web from Hundreds of Points of Presence",
    url: "https://blog.cloudflare.com/",
    publishedAt: "2025-02-12",
    domain: "CDN & Edge",
    difficulty: "Intermediate",
    patterns: [
      {
        id: "anycast-routing",
        label: "Global anycast routing",
        description:
          "The same IP prefixes are announced from every PoP, so BGP naturally delivers each user to a nearby healthy location.",
      },
      {
        id: "edge-cache-coalescing",
        label: "Edge caching with request coalescing",
        description:
          "Content is served from the nearest PoP and concurrent misses are collapsed into one origin fetch, protecting the customer's infrastructure.",
      },
      {
        id: "health-driven-withdrawal",
        label: "Health-driven route withdrawal",
        description:
          "A degraded PoP stops announcing its prefix, so traffic automatically shifts to neighboring locations without application involvement.",
      },
    ],
    hook:
      "A single origin region makes every user pay an intercontinental round trip, and a volumetric DDoS can saturate the origin link before any autoscaling reacts. Cloudflare's answer is to announce the same IP prefixes from hundreds of points of presence so BGP routes each user to the nearest healthy edge. That turns the network edge into the primary compute and caching layer, leaving the origin to handle only what cannot be served locally.",
    primaryPattern: "Global anycast edge with health-driven route withdrawal",
    readMinutes: 10,
    scaleContext: {
      summary:
        "Cloudflare operates hundreds of interconnected PoPs that announce identical anycast prefixes. Requests terminate at the closest healthy PoP, where TLS, caching, WAF rules, and lightweight compute run before anything reaches the origin. The design simultaneously reduces latency and absorbs attacks close to their sources.",
      metrics: [
        { label: "Points of presence", value: "300+ in over 100 countries" },
        { label: "Aggregate network capacity", value: "20+ Tbps" },
        { label: "Edge TLS handshake", value: "p95 under 50 ms" },
        { label: "Peak DDoS absorbed", value: "over 50 Tbps" },
      ],
      failureContext:
        "DNS-based load balancing reacts too slowly to regional outages and still sends users across oceans. A single anycast prefix with no health coupling keeps pulling traffic into a PoP that is degraded but still announcing routes. Without request coalescing, a cache-miss stampede amplifies one hot object into thousands of identical origin requests.",
    },
    diagram: {
      nodes: [
        {
          id: "user",
          position: { x: 0, y: 280 },
          data: {
            label: "End User / Recursive Resolver",
            kind: "client",
            role: "Resolves the site to an anycast IP; BGP selects the nearest healthy PoP without any client-side configuration.",
            scalingLimit: "A resolver lookup and TCP/TLS setup precede the first byte at the edge.",
            rationale: "Routing lives in the network layer, so no application changes are needed.",
            metric: "millions of requests/sec",
          },
        },
        {
          id: "bgp",
          position: { x: 240, y: 280 },
          data: {
            label: "BGP Anycast Announcement",
            kind: "gateway",
            role: "Advertises the same prefix from every PoP and withdraws it when local health checks fail.",
            scalingLimit: "BGP convergence takes roughly 30-120 seconds after a withdrawal.",
            rationale: "Network-level failover is faster and more precise than waiting on DNS TTLs.",
          },
        },
        {
          id: "pop",
          position: { x: 480, y: 140 },
          data: {
            label: "Nearest Edge PoP",
            kind: "edge",
            role: "Terminates TCP and TLS, runs WAF and rate limiting, and performs the first cache lookup.",
            scalingLimit: "Per-PoP link capacity and CPU; local saturation affects nearby users until routes shift.",
            rationale: "Local termination removes intercontinental round trips from the hot path.",
            metric: "p95 TLS < 50 ms",
          },
        },
        {
          id: "cache",
          position: { x: 720, y: 140 },
          data: {
            label: "Edge Cache & Coalescing",
            kind: "cache",
            role: "Serves static and cacheable dynamic content and collapses concurrent misses into one upstream fetch.",
            scalingLimit: "Per-PoP cache size and TTL eviction; long-tail objects still miss locally.",
            rationale: "Coalescing stops a hot object from becoming a self-inflicted DDoS on the origin.",
          },
        },
        {
          id: "shield",
          position: { x: 480, y: 320 },
          data: {
            label: "Regional Tiered Cache / Shield",
            kind: "worker",
            role: "Aggregates misses from nearby PoPs into a single regional fetch before contacting the origin.",
            scalingLimit: "Correlated misses across many PoPs can still overwhelm a single shield.",
            rationale: "Tiering cuts origin QPS by an order of magnitude for the same traffic mix.",
          },
        },
        {
          id: "logic",
          position: { x: 720, y: 320 },
          data: {
            label: "Workers / Edge Compute",
            kind: "worker",
            role: "Runs lightweight application logic such as A/B tests, auth checks, and redirects without an origin round trip.",
            scalingLimit: "CPU time limits of tens of milliseconds per invocation on standard tiers.",
            rationale: "Moving decisions to the edge avoids backhauling every request to the origin.",
          },
        },
        {
          id: "origin",
          position: { x: 960, y: 140 },
          data: {
            label: "Customer Origin",
            kind: "database",
            role: "Serves only uncached, dynamic, or personalized requests that cannot be answered at the edge.",
            scalingLimit: "Origin bandwidth and database capacity; remaining traffic is the design's true load.",
            rationale: "Protecting the origin is both the economic and the availability goal of the architecture.",
          },
        },
      ],
      edges: [
        { id: "cf-e1", from: "user", to: "bgp", label: "DNS resolution and route", protocol: "DNS + BGP" },
        {
          id: "cf-e2",
          from: "bgp",
          to: "pop",
          label: "anycast delivery",
          protocol: "BGP",
          bottleneck: true,
        },
        { id: "cf-e3", from: "pop", to: "cache", label: "cache lookup", protocol: "HTTP/3" },
        { id: "cf-e4", from: "pop", to: "logic", label: "edge logic", protocol: "HTTP" },
        {
          id: "cf-e5",
          from: "cache",
          to: "shield",
          label: "tiered miss",
          protocol: "HTTP/2",
          bottleneck: true,
        },
        { id: "cf-e6", from: "shield", to: "origin", label: "single consolidated fetch", protocol: "HTTPS" },
        { id: "cf-e7", from: "logic", to: "cache", label: "cacheable response", protocol: "HTTP" },
        { id: "cf-e8", from: "origin", to: "cache", label: "populate caches", protocol: "HTTPS" },
      ],
      steps: [
        {
          id: "cf-step-1",
          title: "Anycast selects a nearby PoP",
          narration:
            "The user resolves the hostname to an anycast address. BGP routes packets to the topologically closest PoP still announcing that prefix.",
          edgeIds: ["cf-e1", "cf-e2"],
          nodeIds: ["user", "bgp", "pop"],
        },
        {
          id: "cf-step-2",
          title: "Terminate and protect at the edge",
          narration:
            "The PoP completes the TLS handshake, applies WAF and rate-limit rules, and runs lightweight edge logic before considering an origin request.",
          edgeIds: ["cf-e3", "cf-e4"],
          nodeIds: ["pop", "cache", "logic"],
        },
        {
          id: "cf-step-3",
          title: "Hit, coalesce, and fetch once",
          narration:
            "A cache hit returns immediately. A miss goes to a regional shield that coalesces concurrent requests so only one fetch per object reaches the origin.",
          edgeIds: ["cf-e5", "cf-e6"],
          nodeIds: ["cache", "shield", "origin"],
        },
        {
          id: "cf-step-4",
          title: "Results populate the edge",
          narration:
            "The origin response fills the shield and edge caches, so subsequent users in the region are served locally without touching the origin again.",
          edgeIds: ["cf-e7", "cf-e8"],
          nodeIds: ["logic", "cache", "origin"],
        },
      ],
    },
    sections: [
      {
        id: "mechanics",
        title: "How It Actually Works",
        body: [
          "Anycast assigns the same IP prefix to many locations. Each PoP announces that prefix over BGP, and the global routing table directs a user's packets to the topologically nearest announcer. When a PoP becomes unhealthy, it withdraws the announcement and neighboring PoPs absorb the traffic; no DNS change or application action is required.",
          "Health is coupled to routing rather than assumed. A PoP continuously probes its own dependencies and withdraws its prefix if it cannot serve traffic correctly. BGP convergence is not instantaneous, so the design relies on over-provisioned neighbors and graceful degradation during the convergence window.",
          "At the edge, TLS terminates locally, which removes intercontinental handshake latency and gives the network a place to enforce WAF rules and rate limits. Keyless SSL and similar techniques let customers keep private keys in their own infrastructure while the edge still terminates connections.",
          "Content is served from a tiered cache. A miss in a PoP goes to a regional shield, which collapses concurrent misses for the same object into one origin fetch. Workers run small pieces of application code at the edge, so decisions like redirects, authentication checks, and personalization can often complete without an origin round trip.",
        ],
        bullets: [
          "One IP prefix announced from hundreds of PoPs via BGP.",
          "Health checks drive route withdrawal, shifting traffic to neighbors.",
          "TLS termination, WAF, and rate limiting run at the nearest edge.",
          "Tiered caching and request coalescing collapse origin traffic.",
        ],
      },
      {
        id: "tradeoffs",
        title: "Key Trade-offs",
        body: [
          "Anycast wins on latency and failure response but is not a magic load balancer. Requests from the same user can land in different PoPs as routing changes, so stateful application logic must use shared edge storage or be designed stateless. BGP also operates on network timescales, so convergence after a withdrawal is slower than a local health-check decision.",
          "Compared with DNS-based geolocation, anycast avoids client resolver quirks and TTL delays, but it gives less explicit control over which user reaches which location. Traffic engineering is done by announcing or withdrawing prefixes and adjusting paths, which is a coarser instrument than an application-level routing table.",
          "Caching and edge compute trade flexibility for distance. The closer code runs to the user, the smaller the runtime and the tighter the CPU limits. Work that needs a large dataset or long computation still belongs at the origin, and a good design splits work accordingly.",
          "Security is a major benefit but also a design constraint. Absorbing a large attack requires capacity and filtering at every PoP; a centralized scrubbing center would reintroduce the bottleneck. The network is built so mitigation happens where the traffic enters, not after it has been concentrated.",
        ],
        bullets: [
          "User sessions may move between PoPs, so edge state must be shared or avoided.",
          "BGP convergence is slower than application-level health decisions.",
          "Edge compute has strict CPU and memory limits compared with origin code.",
          "Distributed mitigation is required; centralized scrubbing recreates the bottleneck.",
        ],
      },
      {
        id: "failures",
        title: "Failure Modes & Bottlenecks",
        body: [
          "A PoP that is degraded but still announcing routes continues to attract traffic. This is why health checks must test real request serving, not just a ping, and why withdrawal must be automatic. Slow convergence means the first minutes of an incident still hit the failing location, which is mitigated by over-provisioning neighboring PoPs.",
          "Route changes mid-connection can reset TCP sessions, especially during failover. Long-lived connections and protocols that assume a fixed path need retry and resume logic. Most HTTP traffic tolerates this, but streaming and websocket workloads need explicit handling.",
          "Cache stampedes remain possible when a very hot object expires across many PoPs simultaneously. Request coalescing at each PoP and tiered shields reduce the amplification, but correlated misses can still converge on the shield. Jittered TTLs and stale-while-revalidate keep the origin from seeing a synchronized spike.",
          "Health-check flapping is another hazard: a PoP that repeatedly withdraws and re-announces causes route churn and unpredictable latency. Hysteresis, minimum withdrawal durations, and gradual traffic ramping keep a transient probe failure from becoming a global routing event.",
        ],
        bullets: [
          "Degraded PoPs keep attracting traffic until routes are withdrawn.",
          "Route changes can reset long-lived TCP connections.",
          "Synchronized cache expiry can stampede the regional shield and origin.",
          "Health flapping causes BGP churn and unpredictable latency.",
        ],
      },
      {
        id: "patterns",
        title: "Reusable System Design Patterns",
        body: [
          "Anycast is the network-level version of placing a stateless service behind many identical front doors. The lesson generalizes: when every location can serve any request, failure handling becomes a routing decision rather than a data migration.",
          "Couple advertisement to readiness. A node should only announce that it can serve traffic if it can actually serve traffic, and the health signal should exercise dependencies. This applies to BGP prefixes, service registry entries, and load balancer targets alike.",
          "Collapse duplicate work close to the source. Request coalescing and tiered caches are the same idea used by read-through caches and database query deduplication: many consumers, one expensive operation, executed once.",
          "Push cheap decisions to the edge and keep expensive ones centralized. The boundary between edge compute and origin should be drawn by data locality and CPU budget, not by habit.",
        ],
        bullets: [
          "Use anycast for stateless services that can be served from anywhere.",
          "Tie route or registration advertisements to deep readiness checks.",
          "Coalesce duplicate fetches at the closest tier.",
          "Place cheap logic at the edge and data-heavy logic at the origin.",
        ],
      },
    ],
    quizzes: [
      {
        id: "cf-q1",
        articleId: "cloudflare-anycast-edge",
        concept: "Health-coupled anycast routing",
        domain: "CDN & Edge",
        scenario:
          "A PoP is overloaded and returns 5xx errors for application requests, but its BGP session is up and it still announces the anycast prefix. Users nearby keep landing there and failures persist while other PoPs have spare capacity.",
        options: [
          {
            id: "a",
            text: "Use deep health checks that exercise real request serving and automatically withdraw the PoP's prefix when health degrades.",
          },
          { id: "b", text: "Increase DNS TTL so clients stop resolving to the overloaded prefix." },
          { id: "c", text: "Scale up the customer origin to absorb the failing PoP's traffic." },
          { id: "d", text: "Raise cache TTLs globally so the PoP serves fewer origin requests." },
        ],
        correctOptionId: "a",
        explanation:
          "Anycast routing only shifts traffic when a prefix is withdrawn, so the health signal must reflect real serving capability. Withdrawing the route lets neighboring PoPs take over with no client or application change.",
        wrongExplanations: {
          b: "DNS TTL does not control anycast path selection and a longer TTL keeps clients pinned to the bad route.",
          c: "The problem is at the edge PoP, not the origin; scaling the origin does not fix failing edge responses.",
          d: "Longer TTLs may reduce origin load but do not stop the unhealthy PoP from receiving and failing user requests.",
        },
      },
      {
        id: "cf-q2",
        articleId: "cloudflare-anycast-edge",
        concept: "Request coalescing and tiered caching",
        domain: "CDN & Edge",
        scenario:
          "A popular asset expires at the same moment in dozens of PoPs, generating roughly ten thousand identical origin requests per second. The origin is healthy otherwise but cannot absorb this synchronized spike.",
        options: [
          {
            id: "a",
            text: "Coalesce concurrent misses within each PoP and route remaining misses through a regional shield so one fetch serves the whole region.",
          },
          { id: "b", text: "Add more origin servers until the spike fits within capacity." },
          { id: "c", text: "Disable caching for the asset so requests are distributed more evenly." },
          { id: "d", text: "Shard the origin by URL hash to spread the identical requests." },
        ],
        correctOptionId: "a",
        explanation:
          "Coalescing and tiered caching turn many simultaneous misses into a single upstream fetch per object per region. This removes the amplification at its source instead of paying for capacity to absorb it.",
        wrongExplanations: {
          b: "Scaling the origin treats the symptom and remains vulnerable to the next synchronized expiry at a larger scale.",
          c: "Disabling caching guarantees that every request reaches the origin and removes the protection entirely.",
          d: "Hashing identical URLs sends them all to the same shard, so sharding cannot split a single hot object.",
        },
      },
      {
        id: "cf-q3",
        articleId: "cloudflare-anycast-edge",
        concept: "Stateless edge design under anycast",
        domain: "CDN & Edge",
        scenario:
          "An application stores a user's session in a single PoP's local memory. After a routing change, the next request from the same user lands in a different PoP and the session is gone, logging the user out.",
        options: [
          {
            id: "a",
            text: "Keep session state in a shared edge key-value store or a signed client token so any PoP can serve the request.",
          },
          { id: "b", text: "Force all of a user's traffic to one PoP using DNS geolocation rules." },
          { id: "c", text: "Disable anycast for the application and route all users to one region." },
          { id: "d", text: "Increase the session cookie lifetime so the user stays logged in longer." },
        ],
        correctOptionId: "a",
        explanation:
          "Anycast deliberately does not pin users to locations, so state must be portable between PoPs. Shared edge storage or a self-contained signed token makes any PoP interchangeable.",
        wrongExplanations: {
          b: "DNS rules cannot reliably control anycast path selection and still fail during routing changes.",
          c: "Routing everyone to one region discards the latency and resilience benefits of the edge network.",
          d: "A longer cookie lifetime does not restore server-side session data that lives in another PoP.",
        },
      },
    ],
    tags: ["anycast", "CDN", "edge computing", "BGP", "DDoS"],
  },
];
