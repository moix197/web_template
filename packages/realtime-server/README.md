# @moix197/realtime-server

Standalone Socket.io + Express process for live dashboard updates (Docker mode only; with `NEXT_PUBLIC_REALTIME_DRIVER=none` it is not deployed). Security model, env vars and deploy rules: root README, "Realtime server security".

## Process (`src/index.ts`)

- Socket handshake: cookie session forwarded to the app's `/api/getUserTenantForSocket` (full auth guard); the socket joins `tenant:<tenantId>`, `user:<userTenantId>` and `uid:<userId>`.
- Starts the session re-checker (`sessionRecheck.ts`) and re-checks each new connection ~2s after connect.
- Env: `WS_SECRET` (required, >= 32 chars), `REALTIME_ALLOWED_ORIGINS` / `NEXTAUTH_URL`, `NEXT_PUBLIC_API_URL` (app base URL), `REALTIME_SESSION_RECHECK_MS` (default 60000, 15000..3600000), `WS_PORT`, `DEBUG_WS`. Refuses to start on an invalid value.

## API / Available Methods

### `httpApp.ts`

- `createHttpApp({ getIo, wsSecret, corsOrigin, debug? })`: Express app with `GET /health`, `POST /broadcast` and `POST /disconnect` (both `x-ws-secret`, constant-time; 401 on a missing/wrong secret, 400 on a malformed body, JSON errors only). `/disconnect` takes exactly one of `{ userId }`, `{ userTenantId }`, `{ tenantId }`.

### `security.ts`

- `requireWsSecret(raw)`, `resolveAllowedOrigins(env)`, `isOriginAllowed(origin, allowed)`, `isBroadcastAuthorized(header, secret)`, `safeEqual(a, b)`, `isObjectIdString(value)`.
- `parseBroadcastRequest(body)`, `parseDisconnectRequest(body)`, `disconnectRoomFor(request)`.
- Rooms: `tenantRoomFor(tenantId)`, `userTenantRoomFor(userTenantId)`, `userIdRoomFor(userId)`.

### `sessionRecheck.ts`

- `parseRecheckIntervalMs(raw)`: validates `REALTIME_SESSION_RECHECK_MS`.
- `toTrackedSession(socket.data)`: the handshake identity, or `null` unless all three ids are ObjectIds.
- `createAppSessionChecker({ apiUrl, wsSecret, fetchImpl? })`: POSTs one batch to the app's `/api/realtime/sessions` (5s timeout); never throws, any non-200 / malformed answer is `{ ok: false }` (no verdict).
- `createSessionRechecker({ intervalMs, listSessions, checkSessions, disconnectMembership, random?, now?, logger? })`: `start()` / `stop()`, `recheckSoon(session)` (records the connect time, batched post-connect check), `recheckAll()`. Dedupes by membership, batches of `RECHECK_BATCH_SIZE` (100) with `RECHECK_CONCURRENCY` (2), jittered interval. One runner: periodic passes and connect-time flushes never overlap (a flush due during a pass runs right after it). Disconnects only memberships the app reported invalid, and skips (re-queues) a verdict requested before one of the membership's sockets connected. App outage: one warn per pass with counts (batches failed, memberships kept, last error class), repeated once per `OUTAGE_LOG_EVERY_PASSES` (10) failing passes, plus one recovery line.
- The app answers with the same admission rule the handshake applies (`isRealtimeSessionAdmissible`, `@moix197/auth` `realtimeSessions.ts`): banned/deleted user, non-active membership, deleted tenant, or a system/tenant role outside `REALTIME_SYSTEM_ROLES` / `REALTIME_TENANT_ROLES` is invalid.

## Tests

`src/__tests__/`: `security.test.ts`, `sessionRecheck.test.ts` (fake timers), `httpApp.test.ts` (real Socket.io server + client against `/disconnect`).
