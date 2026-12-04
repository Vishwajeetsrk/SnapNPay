# 03 — Performance Report

| Operation | Before Optimization (Legacy Monolithic Bootstrap) | After Hardening (`v2.4.1`) | Notes |
| :--- | :--- | :--- | :--- |
| **Initial Load (`getAppBootstrap`)** | Full dashboard + all registry/audit rows | Lazy minimal payload (auth, branding, active lists, 5 latest submissions) | Deferred Admin loading |
| **Admin Load (`getLazyAdminData`)** | Loaded all sections eagerly | `OVERVIEW` loads health/stats only; tabs load on demand | `USERS`, `LISTS`, `ORG`, `TEMPLATES`, `ENTRIES`, `HEALTH` |
| **My Submissions** | Full list | Server-side paginated (default 5, configurable 20/50/100) | Verified in Test 33 |
| **Entries & Audit (`1,000` rows)** | Unbounded array | Server-side paginated (`20` items/page, `50` pages) | Test 45 completed in `64.92 ms` (mocked GAS harness) |
| **20 Simultaneous Submissions** | Sequential/unverified | `withScriptLock_` + batch writes | Test 44 completed in `95.41 ms` (mocked GAS harness) |
| **Dropdown Reads** | Sheet read on every request | `CacheService` (`SNAPNPAY_LISTS_V1`, TTL `300s`) + backup fallback | Invalidated via `bumpConfigVersion_` |

**Remaining Bottleneck**: Live Google Sheets / Drive API network latency inside Google Apps Script cannot be measured locally in Node; live timings should be captured from the deployed Apps Script execution log in DEV/STAGING.
