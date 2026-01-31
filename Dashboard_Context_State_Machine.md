# Dashboard Context State Machine - Implementation Tracker

## Overview
Fixing race condition in `DashboardDataContextProvider` where duplicate inflight requests return empty data instead of waiting for the real response.

## Problem
Multiple rapid calls to `getAllItems` for the same category/filters:
1. First call starts API request, stores key in `inflightRef` Set
2. Subsequent calls return `{ data: [] }` immediately (inflight guard)
3. Hook increments `reqIdRef` for each call
4. When real data arrives, `currentReq !== reqIdRef.current` → data rejected
5. **Result: Empty data applied, real data discarded**

## Solution
Change `inflightRef` from `Set<string>` to `Map<string, Promise<any>>`. Duplicate calls return the same Promise, so all callers receive the real data.

---

## Phase 0: Setup Tracking
- [x] Create this tracking doc
- [x] Create backup of DashboardDataContextProvider.tsx

**Status:** COMPLETE
**Notes:** Backup at `DashboardDataContextProvider.backup.tsx`

---

## Phase 1: getAllItems Promise-Based Deduplication
- [x] Change `inflightRef` from `Set<string>` to `Map<string, Promise<any>>`
- [x] Update inflight check to return existing Promise
- [x] Wrap API call in async IIFE, store Promise
- [x] Ensure `finally` block deletes from Map
- [ ] Test with `checkoutSessions` category

**Status:** IMPLEMENTED - NEEDS TESTING
**Notes:** Cache checks moved BEFORE inflight check to return cached data immediately.

---

## Phase 2: getSystemItems Promise-Based Deduplication
- [x] Change `inflightSystemRef` from `Set<string>` to `Map<string, Promise<any>>`
- [x] Update inflight check pattern
- [ ] Test system data loading (plans, merchantAccounts)

**Status:** IMPLEMENTED - NEEDS TESTING
**Notes:** Also added early return if data already exists in cache.

---

## Phase 3: getAssignedItems Promise-Based Deduplication
- [x] Apply same changes
- [ ] Test assigned items loading

**Status:** IMPLEMENTED - NEEDS TESTING
**Notes:**

---

## Phase 4: Cleanup & Finalization
- [ ] Remove debug console.log statements
- [ ] Remove backup file if all tests pass
- [ ] Update this doc with final status

**Status:** PENDING
**Notes:**

---

## Rollback Instructions

If any phase fails:
```bash
# 1. Restore from backup
cp packages/base-dashboard/src/providers/DashboardDataContextProvider.backup.tsx packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx

# 2. Clear browser cache/localStorage

# 3. Restart dev server
```

---

## Verification Checklist
- [ ] `checkoutSessions` loads correctly with rapid filter changes
- [ ] No duplicate API calls (check Network tab)
- [ ] All dashboard pages load correctly
- [ ] System data (plans, merchantAccounts) loads correctly
- [ ] Assigned items load correctly
- [ ] Cache invalidation still works
- [ ] Real-time updates still work

---

## Change Log

| Date | Phase | Change | Result |
|------|-------|--------|--------|
| 2026-01-30 | 0 | Created tracking doc | ✅ |
| 2026-01-30 | 0 | Created backup file | ✅ |
| 2026-01-30 | 1-3 | Implemented Promise Map for all fetch functions | Needs testing |
