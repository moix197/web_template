#!/usr/bin/env bash
# Local-run smoke test: fresh `docker compose up` -> request a sign-in email ->
# read it from the local Mailpit inbox -> verify the OTP -> session accepted.
#
# Usage (repo root, Git Bash on Windows or any bash with curl + docker compose):
#   bash scripts/local-run-smoke.sh
#
# Refuses to run when ./.env exists (it writes a temporary one and deletes it).
# Always tears the stack down with `docker compose down -v` on exit.
# Never prints secrets or the session cookie.
set -euo pipefail

# Git Bash: never rewrite /paths passed to docker.
export MSYS_NO_PATHCONV=1

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

OWNER_EMAIL="owner@example.test"
APP_URL="http://127.0.0.1:3000"
INBOX_URL="http://127.0.0.1:8025"
export COMPOSE_PROJECT_NAME="localrun-smoke"

ENV_CREATED=0
WORK_DIR=""

log() { printf '[smoke] %s\n' "$*"; }
fail() { printf '[smoke] FAIL: %s\n' "$*" >&2; exit 1; }

cleanup() {
    local status=$?
    log "tearing down (docker compose down -v)"
    docker compose down -v --remove-orphans >/dev/null 2>&1 || true
    if [ "$ENV_CREATED" = "1" ]; then rm -f .env; fi
    if [ -n "$WORK_DIR" ]; then rm -rf "$WORK_DIR"; fi
    exit "$status"
}

random_hex() { od -An -N32 -tx1 /dev/urandom | tr -d ' \n'; }

write_temp_env() {
    [ -e .env ] && fail ".env already exists; move it away first (this script writes a temporary one)"
    ENV_CREATED=1
    {
        printf 'COMPOSE_PROJECT_NAME=%s\n' "$COMPOSE_PROJECT_NAME"
        printf 'APP_SECRET=%s\n' "$(random_hex)"
        printf 'SYSTEM_OWNER_EMAIL=%s\n' "$OWNER_EMAIL"
    } > .env
}

request_sign_in_email() {
    local code
    code=$(curl -s -o "$WORK_DIR/send.json" -w '%{http_code}' -X POST \
        -H 'Content-Type: application/json' \
        -d "{\"email\":\"$OWNER_EMAIL\"}" "$APP_URL/api/auth/send-magic-link")
    [ "$code" = "200" ] || fail "send-magic-link returned HTTP $code"
}

# Prints the Mailpit id of the newest message to the owner, waiting up to 60s.
wait_for_message_id() {
    local i id
    for i in $(seq 1 30); do
        if curl -sf "$INBOX_URL/api/v1/messages" -o "$WORK_DIR/messages.json" \
            && grep -q "\"Address\":\"$OWNER_EMAIL\"" "$WORK_DIR/messages.json"; then
            id=$(grep -o '"ID":"[^"]*"' "$WORK_DIR/messages.json" | head -1 | sed 's/"ID":"\([^"]*\)"/\1/')
            [ -n "$id" ] && { printf '%s' "$id"; return 0; }
        fi
        sleep 2
    done
    return 1
}

# Prints the 6-digit OTP from a Mailpit message JSON file (stdout empty if none).
# The code sits in the element styled color:#1e40af. Mailpit's Go JSON encoder
# escapes < and > as \u003c / \u003e, so accept both raw and escaped brackets.
extract_otp() {
    grep -o '1e40af\\\{0,1\}"\(>\|\\u003e\)[0-9]\{6\}\(<\|\\u003c\)' "$1" \
        | head -1 | sed 's/\(<\|\\u003c\)$//' | grep -o '[0-9]\{6\}$' || true
}

# Reads the message; prints the 6-digit OTP and checks the /auth/verify link.
read_otp_from_message() {
    local id=$1 otp
    curl -sf "$INBOX_URL/api/v1/message/$id" -o "$WORK_DIR/message.json" || fail "could not read message from Mailpit"
    grep -q '/auth/verify?email=' "$WORK_DIR/message.json" || fail "email has no /auth/verify link"
    otp=$(extract_otp "$WORK_DIR/message.json")
    [ -n "$otp" ] || fail "email has no 6-digit code"
    printf '%s' "$otp"
}

# Exit 0 = signed in; 2 = blocked because no system tenant exists yet.
verify_otp_and_session() {
    local otp=$1 code cookie
    code=$(curl -s -D "$WORK_DIR/verify.headers" -o "$WORK_DIR/verify.json" -w '%{http_code}' -X POST \
        -H 'Content-Type: application/json' \
        -d "{\"email\":\"$OWNER_EMAIL\",\"otpCode\":\"$otp\"}" "$APP_URL/api/auth/verify-otp")
    if [ "$code" != "200" ]; then
        grep -qi 'system tenant' "$WORK_DIR/verify.json" && return 2
        fail "verify-otp returned HTTP $code"
    fi
    grep -q '"ok":true' "$WORK_DIR/verify.json" || fail "verify-otp did not answer ok:true"
    cookie=$(grep -i '^set-cookie: [^=]*authjs\.session-token=' "$WORK_DIR/verify.headers" \
        | head -1 | sed 's/^[Ss][Ee][Tt]-[Cc][Oo][Oo][Kk][Ii][Ee]: //; s/;.*//' | tr -d '\r')
    [ -n "$cookie" ] || fail "verify-otp set no session cookie"
    assert_session_accepted "$cookie"
}

# An auth-protected API route decodes the cookie under whichever name it was
# set (getAuthToken), so the probe works with either cookie name. verify-otp
# picks the name like Auth.js: __Secure-... iff AUTH_URL ?? NEXTAUTH_URL ?? the
# request URL is https, else authjs.session-token.
# A missing or rejected session answers 401 session_invalid; a decoded one gets
# past the session check (and is then refused for the dummy tenant: 403/404).
assert_session_accepted() {
    local cookie=$1 code
    local probe="$APP_URL/api/getUserTenantForSocket?tenantId=000000000000000000000000"
    code=$(curl -s -o /dev/null -w '%{http_code}' "$probe")
    [ "$code" = "401" ] || fail "auth probe without a cookie answered HTTP $code, expected 401"
    code=$(curl -s -o "$WORK_DIR/probe.json" -w '%{http_code}' -H "Cookie: $cookie" "$probe")
    if [ "$code" = "401" ] || grep -q 'session_invalid' "$WORK_DIR/probe.json"; then
        fail "session cookie was not accepted (HTTP $code)"
    fi
    case "$code" in 2??|403|404) ;; *) fail "auth probe with the session cookie answered HTTP $code" ;; esac
}

main() {
    command -v docker >/dev/null 2>&1 || fail "docker not found"
    docker info >/dev/null 2>&1 || fail "Docker daemon not reachable (docker info failed)"
    [ -e .env ] && fail ".env already exists; move it away first (this script writes a temporary one)"
    WORK_DIR=$(mktemp -d)
    trap cleanup EXIT INT TERM

    write_temp_env
    log "starting stack (docker compose up -d --build --wait)"
    docker compose up -d --build --wait --wait-timeout 600 || fail "stack did not become healthy"

    log "requesting a sign-in email"
    request_sign_in_email
    local id otp
    id=$(wait_for_message_id) || fail "no email for $OWNER_EMAIL in Mailpit within 60s"
    log "email arrived in Mailpit"
    otp=$(read_otp_from_message "$id")

    local result=0
    verify_otp_and_session "$otp" || result=$?
    if [ "$result" = "2" ]; then
        log "mail arrived; sign-in BLOCKED(first-boot-setup): no system tenant yet"
        echo "SMOKE OK (mail only) BLOCKED(first-boot-setup)"
        return 0
    fi
    [ "$result" = "0" ] || exit "$result"
    log "signed in; session cookie accepted"
    echo "SMOKE OK"
}

# Sourcing (e.g. to test extract_otp against a fixture) defines functions only.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then main "$@"; fi
