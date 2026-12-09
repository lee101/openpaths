#!/usr/bin/env bash
set -euo pipefail

# Load .env so cache-purge creds (CLOUDFLARE_EMAIL/_API_KEY/_ZONE_*) and R2 keys
# are present even in a non-interactive shell (cron, CI). Shell env still wins.
if [[ -f .env ]]; then
    set -a
    # shellcheck disable=SC1091
    source .env
    set +a
fi

# --- Deploy lock: serialize deploys (dist/ clean+build, R2 sync, binary swap) ---
# A second deploy waits for the first, then builds from the then-current tree.
DEPLOY_LOCK_FILE="${DEPLOY_LOCK_FILE:-/nvme0n1-disk/tmp/openpaths-deploy.lock}"
if [[ -z "${OPENPATHS_DEPLOY_LOCKED:-}" ]] && command -v flock >/dev/null 2>&1; then
    mkdir -p "$(dirname "$DEPLOY_LOCK_FILE")"
    exec 9>"$DEPLOY_LOCK_FILE"
    if ! flock -n 9; then
        echo "another openpaths deploy is running; waiting (up to ${DEPLOY_LOCK_WAIT_SECONDS:-1800}s)..."
        flock -w "${DEPLOY_LOCK_WAIT_SECONDS:-1800}" 9 || { echo "timed out waiting for deploy lock" >&2; exit 1; }
    fi
    export OPENPATHS_DEPLOY_LOCKED=1
fi

# --- Config ---
STATIC_BUCKET="${STATIC_BUCKET:-openpathsstatic}"
R2_ENDPOINT="${R2_ENDPOINT:-https://${R2_ACCOUNT_ID:-f76d25b8b86cfa5638f43016510d8f77}.r2.cloudflarestorage.com}"
STATIC_URL="${STATIC_URL:-https://openpathsstatic.openpaths.io}"
SITE_URL="${SITE_URL:-https://openpaths.io}"
DEPLOY_R2_STATE_FILE="${DEPLOY_R2_STATE_FILE:-/nvme0n1-disk/tmp/openpaths-r2-manifest.json}"
CF_SELECTIVE_PURGE_LIMIT="${CF_SELECTIVE_PURGE_LIMIT:-90}"
API_HOST="${API_HOST:-administrator@93.127.141.100}"
API_SERVICE="openpaths"
REMOTE_DIR="/nvme0n1-disk/code/openpaths"
DIST_DIR="dist"
CF_ZONE_ID="${CLOUDFLARE_ZONE_OPENPATHS:-${CLOUDFLARE_ZONE_OPENPATH:-}}"
SSH_PASS="${SSH_PASS:-}"
API_HEALTH_URL="${API_HEALTH_URL:-http://127.0.0.1:8092/health}"
API_DRAIN_TIMEOUT_SECONDS="${API_DRAIN_TIMEOUT_SECONDS:-600}"

export AWS_ACCESS_KEY_ID="${AWS_ACCESS_KEY_ID:-${CLOUDFLARE_R2_ACCESS_KEY_ID:-}}"
export AWS_SECRET_ACCESS_KEY="${AWS_SECRET_ACCESS_KEY:-${CLOUDFLARE_R2_SECRET_ACCESS_KEY:-}}"

red()    { printf '\033[0;31m%s\033[0m\n' "$*"; }
green()  { printf '\033[0;32m%s\033[0m\n' "$*"; }
yellow() { printf '\033[0;33m%s\033[0m\n' "$*"; }

require_cmd() {
    command -v "$1" >/dev/null 2>&1 || { red "missing: $1"; exit 1; }
}

require_sshpass_if_needed() {
    if [[ -n "$SSH_PASS" ]]; then
        require_cmd sshpass
    fi
}

ssh_cmd() {
    if [[ -n "$SSH_PASS" ]]; then
        require_sshpass_if_needed
        sshpass -p "${SSH_PASS}" ssh -o StrictHostKeyChecking=no "${API_HOST}" "$@"
    else
        ssh "${API_HOST}" "$@"
    fi
}

scp_cmd() {
    if [[ -n "$SSH_PASS" ]]; then
        require_sshpass_if_needed
        sshpass -p "${SSH_PASS}" scp -o StrictHostKeyChecking=no "$@"
    else
        scp "$@"
    fi
}

rsync_cmd() {
    if [[ -n "$SSH_PASS" ]]; then
        require_sshpass_if_needed
        sshpass -p "${SSH_PASS}" rsync -az \
            -e "sshpass -p ${SSH_PASS} ssh -o StrictHostKeyChecking=no" "$@"
    else
        rsync -az "$@"
    fi
}

is_local_api_host() {
    local host="${API_HOST#*@}"
    if command -v ssh >/dev/null 2>&1; then
        local ssh_host
        ssh_host=$(ssh -G "${API_HOST}" 2>/dev/null | awk '$1 == "hostname" { print $2; exit }' || true)
        if [[ -n "$ssh_host" ]]; then
            host="$ssh_host"
        fi
    fi
    case "$host" in
        localhost|127.0.0.1|::1|"$(hostname)"|"$(hostname -f 2>/dev/null || true)")
            return 0
            ;;
    esac

    local local_ips
    local_ips=" $(hostname -I 2>/dev/null || true) "
    if [[ -n "$host" && "$local_ips" == *" ${host} "* ]]; then
        return 0
    fi

    if command -v getent >/dev/null 2>&1; then
        local ip
        while read -r ip _; do
            [[ -n "$ip" ]] || continue
            if ip route get "$ip" 2>/dev/null | grep -q " dev lo "; then
                return 0
            fi
        done < <(getent ahostsv4 "$host" 2>/dev/null || true)
    fi

    return 1
}

restart_api_local() {
    wait_for_local_api_idle
    cd "${REMOTE_DIR}"
    mv openpaths-api.new openpaths-api
    chmod +x openpaths-api
    if sudo supervisorctl status "${API_SERVICE}" >/dev/null 2>&1; then
        sudo supervisorctl restart "${API_SERVICE}"
    else
        kill "$(pgrep -x openpaths-api)" 2>/dev/null || true
        sleep 1
        nohup ./openpaths-api > "/var/log/supervisor/${API_SERVICE}.log" 2>&1 &
    fi
    echo "api deployed"
}

wait_for_local_api_idle() {
    local deadline=$((SECONDS + API_DRAIN_TIMEOUT_SECONDS))
    while true; do
        local response active
        response=$(curl -fsS "${API_HEALTH_URL}" 2>/dev/null || true)
        active=$(python3 -c 'import json,sys; d=json.loads(sys.stdin.read() or "{}"); print(int(d.get("active_long_requests", 0)))' <<<"$response" 2>/dev/null || echo 0)
        if [[ "$active" -eq 0 ]]; then
            return
        fi
        if (( SECONDS >= deadline )); then
            yellow "continuing deploy with ${active} long request(s) still active after ${API_DRAIN_TIMEOUT_SECONDS}s"
            return
        fi
        yellow "waiting for ${active} active video/3d request(s) before restart..."
        sleep 5
    done
}

FRONTEND_BUILT=false

build_frontend() {
    if [[ "$FRONTEND_BUILT" == true ]]; then
        return
    fi

    green "cleaning frontend output..."
    npm run clean

    green "building frontend..."
    npm run build

    green "verifying stable asset names..."
    npm run verify:assets

    FRONTEND_BUILT=true
}

PURGE_URLS_FILE=""
DEFER_CF_PURGE=false

record_purge_urls() {
    if [[ -z "$PURGE_URLS_FILE" ]]; then
        PURGE_URLS_FILE=$(mktemp)
        trap 'rm -f "$PURGE_URLS_FILE"' EXIT
    fi
    for u in "$@"; do
        [[ -n "$u" ]] && printf '%s\n' "$u" >> "$PURGE_URLS_FILE"
    done
}

purge_cf_cache() {
    local mode="${1:-selective}"
    local email="${CLOUDFLARE_EMAIL:-}"
    local key="${CLOUDFLARE_API_KEY:-}"
    local zone="${CF_ZONE_ID:-}"
    if [[ -z "$email" || -z "$key" ]]; then
        yellow "cloudflare cache purge skipped (missing CLOUDFLARE_EMAIL / CLOUDFLARE_API_KEY)"
        return
    fi
    # Auto-resolve the zone id from the API when CLOUDFLARE_ZONE_OPENPATHS is unset,
    # so a missing env var never silently skips the purge (the cause of stale
    # sitemaps/bundles lingering after a deploy).
    if [[ -z "$zone" ]]; then
        green "resolving cloudflare zone id for openpaths.io..."
        zone=$(curl -fsS "https://api.cloudflare.com/client/v4/zones?name=openpaths.io" \
            -H "X-Auth-Email: ${email}" -H "X-Auth-Key: ${key}" \
            | grep -oE '"id":"[a-f0-9]{32}"' | head -1 | cut -d'"' -f4)
    fi
    if [[ -z "$zone" ]]; then
        red "cloudflare cache purge FAILED: could not resolve zone id for openpaths.io"
        exit 1
    fi

    if [[ "$mode" == "--all" || "${PURGE_ALL:-0}" == "1" ]]; then
        green "purging entire cloudflare cache (zone ${zone})..."
        local response
        response=$(curl -fsS -X POST \
            "https://api.cloudflare.com/client/v4/zones/${zone}/purge_cache" \
            -H "X-Auth-Email: ${email}" \
            -H "X-Auth-Key: ${key}" \
            -H "Content-Type: application/json" \
            --data '{"purge_everything":true}')
        if ! grep -q '"success":true' <<<"$response"; then
            red "cloudflare cache purge failed: $response"
            exit 1
        fi
        return
    fi

    local -a urls=()
    if [[ -n "$PURGE_URLS_FILE" && -s "$PURGE_URLS_FILE" ]]; then
        mapfile -t urls < <(sort -u "$PURGE_URLS_FILE")
    fi

    local count="${#urls[@]}"
    if [[ "$count" -eq 0 ]]; then
        green "cloudflare cache purge skipped (0 changed URLs)"
        return
    fi

    if (( count > CF_SELECTIVE_PURGE_LIMIT )); then
        yellow "${count} URLs changed (> ${CF_SELECTIVE_PURGE_LIMIT}); falling back to full cloudflare cache purge..."
        purge_cf_cache --all
        return
    fi

    green "selectively purging ${count} changed URL(s) from cloudflare cache (zone ${zone})..."
    python3 - "$zone" "$email" "$key" "${urls[@]}" <<'PY'
import json, sys, urllib.request

zone, email, key, *urls = sys.argv[1:]
endpoint = f"https://api.cloudflare.com/client/v4/zones/{zone}/purge_cache"
for i in range(0, len(urls), 30):
    batch = urls[i:i+30]
    payload = json.dumps({"files": batch}).encode("utf-8")
    req = urllib.request.Request(
        endpoint,
        data=payload,
        method="POST",
        headers={
            "X-Auth-Email": email,
            "X-Auth-Key": key,
            "Content-Type": "application/json",
        },
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        body = json.loads(resp.read().decode("utf-8"))
        if not body.get("success"):
            sys.stderr.write(f"cloudflare selective purge failed: {body}\n")
            sys.exit(1)
print(f"purged {len(urls)} URL(s) in {(len(urls) + 29) // 30} batch(es)")
PY
}

verify_site_health() {
    local base="${SITE_URL:-https://openpaths.io}" bad=0 code path
    sleep 3
    for path in / /models /pricing; do
        code=$(curl -s -o /dev/null -m 20 -w '%{http_code}' "${base}${path}" || echo 000)
        if [[ "$code" != "200" ]]; then
            red "health check ${path} -> ${code}"
            bad=1
        fi
    done
    if [[ "$bad" == 1 ]]; then
        red "site unhealthy after deploy"
        exit 1
    fi
    green "site healthy"
}

# --- Site deploy: build frontend + diff-sync changed files to R2 ---
scan_dist_secrets() {
    require_cmd gitleaks
    green "gitleaks scan of ${DIST_DIR}..."
    gitleaks dir "${DIST_DIR}" --config .gitleaks.toml --no-banner --redact --log-level error \
        || { red "secrets found in ${DIST_DIR}; aborting"; exit 1; }
}

deploy_site() {
    build_frontend

    scan_dist_secrets

    green "diff-syncing changed files to R2 (${STATIC_BUCKET})..."
    require_cmd python3

    local changed_tmp
    changed_tmp=$(mktemp)
    local -a sync_args=(
        scripts/r2_deploy_sync.py
        --dist "${DIST_DIR}"
        --bucket "${STATIC_BUCKET}"
        --endpoint "${R2_ENDPOINT}"
        --state-file "${DEPLOY_R2_STATE_FILE}"
        --site-url "${SITE_URL}"
        --static-url "${STATIC_URL}"
        --changed-urls-out "${changed_tmp}"
    )
    if [[ "${R2_REFRESH_REMOTE:-0}" == "1" ]]; then
        sync_args+=(--refresh-remote)
    fi

    python3 "${sync_args[@]}"

    if [[ -s "$changed_tmp" ]]; then
        if [[ -z "$PURGE_URLS_FILE" ]]; then
            PURGE_URLS_FILE=$(mktemp)
            trap 'rm -f "$PURGE_URLS_FILE"' EXIT
        fi
        cat "$changed_tmp" >> "$PURGE_URLS_FILE"
    fi
    rm -f "$changed_tmp"

    if [[ "$DEFER_CF_PURGE" != true ]]; then
        purge_cf_cache
    fi
    verify_site_health
    green "site deployed to ${STATIC_URL}"
}

# --- Emails: git is source of truth, prod-only files and entries are kept ---
sync_emails() {
    green "syncing emails (no deletes)..."
    local tmp
    tmp=$(mktemp -d)
    ssh_cmd "cat ${REMOTE_DIR}/emails/drip_config.json" > "${tmp}/prod.json"
    python3 scripts/merge_drip_config.py "${tmp}/prod.json" emails/drip_config.json "${tmp}/merged.json"
    rsync_cmd --chmod=Du=rwx,Dgo=rx,Fu=rw,Fgo=r --exclude='drip_config.json' emails/ "${API_HOST}:${REMOTE_DIR}/emails/"
    scp_cmd "${tmp}/merged.json" "${API_HOST}:${REMOTE_DIR}/emails/drip_config.json.new"
    ssh_cmd "cd ${REMOTE_DIR}/emails && cp drip_config.json drip_config.json.bak && mv drip_config.json.new drip_config.json && chmod 644 drip_config.json"
    rm -rf "${tmp}"
}

deploy_emails() {
    sync_emails
    ssh_cmd "sudo supervisorctl restart ${API_SERVICE}"
    green "emails synced, ${API_SERVICE} restarted (drip config is read at startup)"
}

# --- Config: prod config.yaml drifts (OpenRouter sync), so only add git-only non-openrouter models to it ---
sync_config() {
    if [[ "${CONFIG_MODE:-merge}" == "git" ]]; then
        green "syncing config (git overwrites prod)..."
        scp_cmd config.yaml "${API_HOST}:${REMOTE_DIR}/config.yaml"
        return
    fi
    green "merging config into prod's live config.yaml..."
    local tmp
    tmp=$(mktemp -d)
    ssh_cmd "cat ${REMOTE_DIR}/config.yaml" > "${tmp}/prod.yaml"
    uv run --with pyyaml python scripts/merge_config.py "${tmp}/prod.yaml" config.yaml "${tmp}/merged.yaml"
    scp_cmd "${tmp}/merged.yaml" "${API_HOST}:${REMOTE_DIR}/config.yaml.new"
    ssh_cmd "cd ${REMOTE_DIR} && cp config.yaml config.yaml.bak-deploy && mv config.yaml.new config.yaml"
    rm -rf "${tmp}"
}

# --- API deploy: build Go binary + deploy to server ---
deploy_api() {
    build_frontend

    green "building api..."
    CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o dist/openpaths-api ./cmd/openpaths/

    green "deploying api to ${API_HOST}..."

    if is_local_api_host && [[ "$(pwd -P)" == "${REMOTE_DIR}" ]]; then
        green "api host is local; installing without ssh/scp..."
        cp dist/openpaths-api "${REMOTE_DIR}/openpaths-api.new"
        green "config already local: ${REMOTE_DIR}/config.yaml"
        green "swapping binary + restarting locally..."
        restart_api_local
        green "api deployed locally"
        record_purge_urls \
            "${SITE_URL}/sitemap.xml" \
            "${SITE_URL}/sitemap-static.xml" \
            "${SITE_URL}/llms.txt" \
            "${SITE_URL}/llms-full.txt" \
            "${SITE_URL}/v1/models"
        purge_cf_cache
        return
    fi

    scp_cmd dist/openpaths-api "${API_HOST}:${REMOTE_DIR}/openpaths-api.new"

    green "syncing frontend dist..."
    rsync_cmd --exclude='openpaths-api*' dist/ "${API_HOST}:${REMOTE_DIR}/dist/"

    sync_emails

    sync_config

    green "swapping binary + restarting..."
    ssh_cmd bash -s <<REMOTE
        set -euo pipefail
        cd ${REMOTE_DIR}
        mv openpaths-api.new openpaths-api
        chmod +x openpaths-api
        if sudo supervisorctl status ${API_SERVICE} >/dev/null 2>&1; then
            sudo supervisorctl restart ${API_SERVICE}
        else
            kill \$(pgrep -x openpaths-api) 2>/dev/null || true
            sleep 1
            nohup ./openpaths-api > /var/log/supervisor/${API_SERVICE}.log 2>&1 &
        fi
        echo "api deployed"
REMOTE

    green "api deployed to ${API_HOST}"
    # The API serves dynamic content (sitemaps, /v1/models, llms.txt) that
    # Cloudflare caches, so selectively purge those after the new binary is live.
    record_purge_urls \
        "${SITE_URL}/sitemap.xml" \
        "${SITE_URL}/sitemap-static.xml" \
        "${SITE_URL}/llms.txt" \
        "${SITE_URL}/llms-full.txt" \
        "${SITE_URL}/v1/models"
    purge_cf_cache
}

# --- Deploy env file ---
deploy_env() {
    green "syncing .env to server..."
    scp_cmd .env "${API_HOST}:${REMOTE_DIR}/.env"
    green ".env deployed"
}

# --- Server setup: create dirs + supervisor config ---
deploy_setup() {
    green "setting up server..."

    ssh_cmd bash -s <<REMOTE
        set -euo pipefail
        mkdir -p ${REMOTE_DIR}/dist
        echo "directory created: ${REMOTE_DIR}"

        if ! sudo test -f /etc/supervisor/conf.d/${API_SERVICE}.conf; then
            sudo tee /etc/supervisor/conf.d/${API_SERVICE}.conf > /dev/null <<'CONF'
[program:${API_SERVICE}]
command=${REMOTE_DIR}/openpaths-api
directory=${REMOTE_DIR}
user=administrator
autostart=true
autorestart=true
stderr_logfile=/var/log/supervisor/${API_SERVICE}-error.log
stdout_logfile=/var/log/supervisor/${API_SERVICE}.log
stdout_logfile_maxbytes=10MB
stdout_logfile_backups=3
CONF
            sudo supervisorctl reread
            sudo supervisorctl update
            echo "supervisor config created"
        else
            echo "supervisor config already exists"
        fi
REMOTE
    green "server setup complete"
}

# --- Main ---
CMD="${1:-all}"

case "$CMD" in
    site)    deploy_site ;;
    api)     deploy_api ;;
    env)     deploy_env ;;
    emails)  deploy_emails ;;
    setup)   deploy_setup ;;
    cache)   purge_cf_cache --all; green "cloudflare cache purged" ;;
    all)
        DEFER_CF_PURGE=true
        deploy_site
        deploy_api
        ;;
    *)
        echo "usage: $0 {site|api|env|setup|cache|all}"
        exit 1
        ;;
esac
