#!/usr/bin/env bash
# Operates the HOME instance of Placo (docs/instalacao_casa.md). Run it from the instance clone
# (e.g. ~/apps/placo-casa), never from the dev checkout.
#
#   scripts/placo-casa.sh init           # first time: creates the instance env file (random DB password)
#   scripts/placo-casa.sh up             # home Supabase + app (build, migrations) + a backup
#   scripts/placo-casa.sh down           # stops everything (data kept)
#   scripts/placo-casa.sh status         # containers and URL
#   scripts/placo-casa.sh backup         # pg_dump to PLACO_BACKUP_DIR, keeps the newest PLACO_BACKUP_KEEP
#   scripts/placo-casa.sh admin <email>  # gives the admin role to an account that already signed in once
#   scripts/placo-casa.sh relink <email> # after losing the home Supabase: lets the new account take the old data
#   scripts/placo-casa.sh update <tag>   # backup, checkout the release tag, up
#   scripts/placo-casa.sh install-cron   # daily backup at 21:00 and 5 min after boot (user crontab)
#
# The env file lives outside the repository (PLACO_ENV_FILE, default ~/.config/placo-casa/env,
# mode 600). Containers restart by themselves when the PC boots (restart: unless-stopped).
set -euo pipefail

cd "$(dirname "$0")/.."
readonly REPO_DIR="$PWD"
readonly ENV_FILE="${PLACO_ENV_FILE:-$HOME/.config/placo-casa/env}"
readonly COMPOSE=(docker compose -p placo-casa -f infra/home/compose.yml --env-file "$ENV_FILE")
readonly SUPABASE_WORKDIR="infra/home"
# Services the app does not use; skipping them saves RAM.
readonly SUPABASE_SKIP="studio,vector,realtime,imgproxy,supavisor,edge-runtime"
readonly DB_CONTAINER_NAME="placo-casa-db"
readonly HEALTH_TIMEOUT_SECONDS=180

die() { echo "placo-casa: $*" >&2; exit 1; }

# supabase — the newest Supabase CLI (an older Node in PATH may carry an old one).
supabase() {
  local bin
  bin="$(ls -1 "$HOME"/.nvm/versions/node/*/bin/supabase 2>/dev/null | sort -V | tail -1)"
  bin="${bin:-$(command -v supabase || true)}"
  [[ -n "$bin" ]] || die "Supabase CLI não encontrada"
  "$bin" "$@"
}

load_env() {
  [[ -f "$ENV_FILE" ]] || die "sem arquivo de ambiente em $ENV_FILE (rode: $0 init)"
  set -a
  # shellcheck source=/dev/null
  source "$ENV_FILE"
  set +a
  export PLACO_SITE_URL="http://${HOST_IP}:${PLACO_PORT:-8090}"
}

cmd_init() {
  [[ -f "$ENV_FILE" ]] && die "$ENV_FILE já existe; apague-o só se quiser recomeçar do zero"
  local ip
  ip="${HOST_IP:-$(ip -4 route get 1.1.1.1 | awk '{for (i = 1; i <= NF; i++) if ($i == "src") print $(i + 1)}')}"
  [[ -n "$ip" ]] || die "não achei o IP da rede; rode com HOST_IP=192.168.x.x $0 init"
  mkdir -p "$(dirname "$ENV_FILE")"
  umask 077
  cat > "$ENV_FILE" <<EOF
# Placo HOME instance (scripts/placo-casa.sh). Secrets: keep this file private (mode 600).
POSTGRES_USER=placo
POSTGRES_PASSWORD=$(openssl rand -hex 24)
POSTGRES_DB=placo
HOST_IP=$ip
PLACO_PORT=8090
PLACO_BACKUP_DIR=/mnt/data/backups/placo
PLACO_BACKUP_KEEP=30
EOF
  echo "Criado $ENV_FILE (IP $ip, porta 8090)."
}

wait_healthy() {
  local waited=0
  until [[ "$(docker inspect -f '{{.State.Health.Status}}' placo-casa-api 2>/dev/null)" == "healthy" ]]; do
    (( waited >= HEALTH_TIMEOUT_SECONDS )) && die "a API não ficou saudável; veja: docker logs placo-casa-api"
    sleep 5
    waited=$((waited + 5))
  done
}

cmd_up() {
  load_env
  if ! supabase status --workdir "$SUPABASE_WORKDIR" >/dev/null 2>&1; then
    supabase start --workdir "$SUPABASE_WORKDIR" -x "$SUPABASE_SKIP"
  fi
  SUPABASE_ANON_KEY="$(supabase status --workdir "$SUPABASE_WORKDIR" -o env \
    | grep -E '^(ANON_KEY|PUBLISHABLE_KEY)=' | head -1 | cut -d= -f2- | tr -d '"')"
  [[ -n "$SUPABASE_ANON_KEY" ]] || die "não consegui ler a chave pública do Supabase de casa"
  export SUPABASE_ANON_KEY
  "${COMPOSE[@]}" up -d --build
  wait_healthy
  cmd_backup
  cmd_status
}

cmd_down() {
  load_env
  "${COMPOSE[@]}" stop
  supabase stop --workdir "$SUPABASE_WORKDIR"
}

cmd_status() {
  load_env
  docker ps -a --filter "name=placo-casa" --filter "name=placo_casa" --format 'table {{.Names}}\t{{.Status}}'
  echo "Placo de casa: $PLACO_SITE_URL ($(git -C "$REPO_DIR" describe --tags --always))"
}

cmd_backup() {
  load_env
  DB_CONTAINER="$DB_CONTAINER_NAME" scripts/backup-db.sh "$PLACO_BACKUP_DIR" "${PLACO_BACKUP_KEEP:-30}"
}

cmd_admin() {
  local email="${1:?uso: $0 admin <email>}"
  load_env
  [[ "$email" =~ ^[^@[:space:]\']+@[^@[:space:]\']+$ ]] || die "e-mail inválido"
  local updated
  updated="$(docker exec -i "$DB_CONTAINER_NAME" sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -v email="$1" -f -' _ "$email" <<'SQL'
UPDATE users SET role = 'admin' WHERE lower(email) = lower(:'email') RETURNING id;
SQL
)"
  [[ -n "$updated" ]] || die "$email ainda não entrou no app: faça o primeiro login e rode de novo"
  echo "$email agora é admin."
}

cmd_relink() {
  local email="${1:?uso: $0 relink <email>}"
  load_env
  [[ "$email" =~ ^[^@[:space:]\']+@[^@[:space:]\']+$ ]] || die "e-mail inválido"
  local updated
  updated="$(docker exec -i "$DB_CONTAINER_NAME" sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -v email="$1" -f -' _ "$email" <<'SQL'
UPDATE users SET supabase_id = NULL WHERE lower(email) = lower(:'email') RETURNING id;
SQL
)"
  [[ -n "$updated" ]] || die "nenhum usuário com $email no banco do app"
  echo "$email liberado: o próximo login com esse e-mail volta a ver os dados antigos."
}

cmd_update() {
  local tag="${1:?uso: $0 update <tag, ex.: v1.0.1>}"
  load_env
  # Only tracked files count: runtime files (Supabase temp dirs, logs) must not block an update.
  [[ -z "$(git -C "$REPO_DIR" status --porcelain --untracked-files=no)" ]] || die "a pasta da instância tem mudanças locais; ela não é lugar de editar código"
  cmd_backup
  git -C "$REPO_DIR" fetch --tags --quiet origin
  git -C "$REPO_DIR" -c advice.detachedHead=false checkout --quiet "$tag"
  cmd_up
}

cmd_install_cron() {
  load_env
  local line_daily="0 21 * * * $REPO_DIR/scripts/placo-casa.sh backup >> $HOME/.config/placo-casa/backup.log 2>&1"
  local line_boot="@reboot sleep 300 && $REPO_DIR/scripts/placo-casa.sh backup >> $HOME/.config/placo-casa/backup.log 2>&1"
  { crontab -l 2>/dev/null | grep -v 'placo-casa.sh backup' || true; echo "$line_daily"; echo "$line_boot"; } | crontab -
  echo "Backup agendado: todo dia às 21:00 e 5 min depois de ligar o PC (log em ~/.config/placo-casa/backup.log)."
}

case "${1:-}" in
  init) cmd_init ;;
  up) cmd_up ;;
  down) cmd_down ;;
  status) cmd_status ;;
  backup) cmd_backup ;;
  admin) shift; cmd_admin "$@" ;;
  relink) shift; cmd_relink "$@" ;;
  update) shift; cmd_update "$@" ;;
  install-cron) cmd_install_cron ;;
  *) sed -n '2,16p' "$0"; exit 1 ;;
esac
