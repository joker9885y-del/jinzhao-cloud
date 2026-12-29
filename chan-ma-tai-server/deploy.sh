#!/usr/bin/env bash
# 产码台服务端部署脚本（在 ECS 上以 root 运行；本脚本不含任何令牌，令牌只在 /opt/code-issuer/.env）
# 用法：
#   SERVER_NAME=issuer.example.com bash deploy.sh            # 正式部署（HTTP 反代）
#   SERVER_NAME=issuer.example.com TLS_CERT=/path/fullchain.pem TLS_KEY=/path/privkey.pem bash deploy.sh
#   DRY_RUN=1 SERVER_NAME=issuer.example.com bash deploy.sh  # 只打印计划，不改任何东西
# 可选：ALLOW_LOCAL_UPSTREAM=1 允许上游基址/令牌未配齐时部署（本地模式，售后不同步，慎用）
set -euo pipefail
umask 027

APP_DIR="${APP_DIR:-/opt/code-issuer}"
BACKUP_ROOT="${BACKUP_ROOT:-/opt/code-issuer-backups}"
SERVICE="code-issuer"
SERVICE_USER="code-issuer"
NGINX_CONF="${NGINX_CONF:-/etc/nginx/conf.d/code-issuer.conf}"
UNIT_FILE="/etc/systemd/system/${SERVICE}.service"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DRY_RUN="${DRY_RUN:-0}"
SERVER_NAME="${SERVER_NAME:-}"
TLS_CERT="${TLS_CERT:-}"
TLS_KEY="${TLS_KEY:-}"

log(){ printf '[deploy] %s\n' "$*"; }
die(){ printf '[deploy] ERROR: %s\n' "$*" >&2; exit 1; }

if [ "${1:-}" = "--help" ] || [ "${1:-}" = "-h" ]; then
  sed -n '2,7p' "${BASH_SOURCE[0]}"; exit 0
fi
[ -n "$SERVER_NAME" ] || die "SERVER_NAME 未设置（例：SERVER_NAME=issuer.example.com bash deploy.sh）"
case "$SERVER_NAME" in *[!A-Za-z0-9._-]*) die "SERVER_NAME 含非法字符";; esac
[ -f "$SRC_DIR/server.js" ] || die "源目录缺 server.js：$SRC_DIR"
[ -f "$SRC_DIR/.env.example" ] || die "源目录缺 .env.example：$SRC_DIR"

if [ "$DRY_RUN" = "1" ]; then
  log "DRY_RUN 计划（不执行）："
  log " 1) 备份现有 $APP_DIR 代码与 data/state.json 到 $BACKUP_ROOT/<时间戳>/（保留最近 10 份）"
  log " 2) 安装 server.js/.env.example/README.md 到 $APP_DIR（不覆盖 .env 与 data/）"
  log " 3) 校验 $APP_DIR/.env 必填键齐全且无占位（只查键名与长度，不回显值）"
  log " 4) 写 systemd 单元 $UNIT_FILE（User=$SERVICE_USER，EnvironmentFile=$APP_DIR/.env）"
  log " 5) 写 nginx 反代 $NGINX_CONF（$SERVER_NAME -> 127.0.0.1:<.env 中 PORT，默认 3200>${TLS_CERT:+，含 TLS 443}），nginx -t 后 reload"
  log " 6) systemctl enable + restart $SERVICE，curl /healthz 健康检查（本机直连 + 经 nginx），失败回滚代码并报错"
  exit 0
fi

[ "$(id -u)" = "0" ] || die "请在 ECS 上以 root 运行"
command -v node >/dev/null || die "未找到 node（需 >=18）"
NODE_BIN="$(command -v node)"
NODE_MAJOR="$("$NODE_BIN" -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 18 ] || die "node 版本过低：$("$NODE_BIN" --version)，需 >=18"
command -v systemctl >/dev/null || die "未找到 systemctl"
command -v nginx >/dev/null || die "未找到 nginx"
command -v curl >/dev/null || die "未找到 curl"
if [ -n "$TLS_CERT" ] || [ -n "$TLS_KEY" ]; then
  [ -f "$TLS_CERT" ] || die "TLS_CERT 文件不存在"
  [ -f "$TLS_KEY" ] || die "TLS_KEY 文件不存在"
fi

# ---- .env 准备与校验（只查键名/长度/占位，绝不回显值）----
mkdir -p "$APP_DIR/data"
if [ ! -f "$APP_DIR/.env" ]; then
  install -m 600 "$SRC_DIR/.env.example" "$APP_DIR/.env"
  die "已生成 $APP_DIR/.env 模板，请填入真实值（替换全部 __CHANGE_ME__）后重跑本脚本"
fi
chmod 600 "$APP_DIR/.env"
env_get(){ sed -n "s/^$1=//p" "$APP_DIR/.env" | head -n1; }
env_filled(){ local v; v="$(env_get "$1")"; [ -n "$v" ] && [ "$v" != "__CHANGE_ME__" ]; }
PORT="$(env_get PORT)"; PORT="${PORT:-3200}"
case "$PORT" in *[!0-9]*) die ".env 中 PORT 不是数字";; esac
if [ -z "$(env_get ADMIN_PASSWORD)" ] || [ "$(env_get ADMIN_PASSWORD)" = "__CHANGE_ME__" ]; then
  env_filled MASTER_ENTRY_CODE_HASH || die ".env 需填 ADMIN_PASSWORD 或 MASTER_ENTRY_CODE_HASH（当前为占位/空）"
fi
SECRET_LEN="$(env_get SESSION_SECRET | wc -c)"; SECRET_LEN=$((SECRET_LEN-1))
{ env_filled SESSION_SECRET && [ "$SECRET_LEN" -ge 16 ]; } || die ".env 中 SESSION_SECRET 未填或不足 16 位"
if [ "${ALLOW_LOCAL_UPSTREAM:-0}" != "1" ]; then
  for k in LINGHU_API_BASE LINGHU_ADMIN_TOKEN PARTY_API_BASE PARTY_ADMIN_TOKEN; do
    env_filled "$k" || die ".env 中 $k 未填（上游未配齐拒绝部署；确需本地模式设 ALLOW_LOCAL_UPSTREAM=1）"
  done
fi
DATA_DIR_ENV="$(env_get DATA_DIR)"
if [ -n "$DATA_DIR_ENV" ] && [ "$DATA_DIR_ENV" != "$APP_DIR/data" ]; then
  die ".env 中 DATA_DIR 与部署目录不一致（systemd 沙箱只放行 $APP_DIR/data），请改齐后重跑"
fi
if [ "$(env_get COOKIE_SECURE)" = "1" ] && [ -z "$TLS_CERT" ]; then
  log "WARN: COOKIE_SECURE=1 但未配 TLS，HTTP 下登录 cookie 不会回传；请配 TLS_CERT/TLS_KEY 或先改 COOKIE_SECURE=0"
fi

# ---- 部署前备份（代码 + 数据，不备份 .env 避免多一份密钥副本）----
TS="$(date +%Y%m%d-%H%M%S)"
BACKUP_DIR="$BACKUP_ROOT/$TS"
mkdir -p "$BACKUP_DIR"; chmod 700 "$BACKUP_ROOT" "$BACKUP_DIR"
for f in server.js .env.example README.md deploy.sh; do
  [ -f "$APP_DIR/$f" ] && cp -p "$APP_DIR/$f" "$BACKUP_DIR/" || true
done
[ -f "$APP_DIR/data/state.json" ] && cp -p "$APP_DIR/data/state.json" "$BACKUP_DIR/state.json" || true
log "部署前备份：$BACKUP_DIR"
# 只留最近 10 份备份
ls -1dt "$BACKUP_ROOT"/*/ 2>/dev/null | tail -n +11 | while read -r old; do rm -rf "$old"; done || true

# ---- 安装代码（不覆盖 .env / data）----
id "$SERVICE_USER" >/dev/null 2>&1 || useradd --system --home-dir "$APP_DIR" --shell /usr/sbin/nologin "$SERVICE_USER"
install -m 644 "$SRC_DIR/server.js" "$APP_DIR/server.js"
install -m 644 "$SRC_DIR/.env.example" "$APP_DIR/.env.example"
[ -f "$SRC_DIR/README.md" ] && install -m 644 "$SRC_DIR/README.md" "$APP_DIR/README.md" || true
install -m 750 "$SRC_DIR/deploy.sh" "$APP_DIR/deploy.sh" 2>/dev/null || true
chown -R "$SERVICE_USER:$SERVICE_USER" "$APP_DIR"
chmod 750 "$APP_DIR"; chmod 700 "$APP_DIR/data"; chmod 600 "$APP_DIR/.env"

# ---- systemd ----
cat > "$UNIT_FILE" <<EOF
[Unit]
Description=Chan Ma Tai code issuer server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$SERVICE_USER
Group=$SERVICE_USER
WorkingDirectory=$APP_DIR
EnvironmentFile=$APP_DIR/.env
Environment=DATA_DIR=$APP_DIR/data
ExecStart=$NODE_BIN $APP_DIR/server.js
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectHome=true
ProtectSystem=strict
ReadWritePaths=$APP_DIR/data
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
EOF
chmod 644 "$UNIT_FILE"

# ---- nginx 反代 ----
mkdir -p "$(dirname "$NGINX_CONF")"
{
  if [ -n "$TLS_CERT" ]; then
    cat <<EOF
server {
    listen 80;
    server_name $SERVER_NAME;
    return 301 https://\$host\$request_uri;
}
server {
    listen 443 ssl;
    server_name $SERVER_NAME;
    ssl_certificate $TLS_CERT;
    ssl_certificate_key $TLS_KEY;
EOF
  else
    cat <<EOF
server {
    listen 80;
    server_name $SERVER_NAME;
EOF
  fi
  cat <<EOF
    client_max_body_size 1m;
    location / {
        proxy_pass http://127.0.0.1:$PORT;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_connect_timeout 5s;
        proxy_read_timeout 30s;
    }
}
EOF
} > "$NGINX_CONF"
chmod 644 "$NGINX_CONF"
nginx -t

# ---- 启动 + 健康检查，失败回滚代码 ----
systemctl daemon-reload
systemctl enable "$SERVICE" >/dev/null
systemctl restart "$SERVICE"
healthy=0
for i in $(seq 1 15); do
  if curl -fsS --max-time 3 "http://127.0.0.1:$PORT/healthz" 2>/dev/null | grep -q '"ok":true'; then healthy=1; break; fi
  sleep 2
done
if [ "$healthy" != "1" ]; then
  log "健康检查失败，回滚代码到 $BACKUP_DIR（数据不动）"
  [ -f "$BACKUP_DIR/server.js" ] && install -m 644 "$BACKUP_DIR/server.js" "$APP_DIR/server.js" || true
  systemctl restart "$SERVICE" || true
  die "部署失败：/healthz 未通过，查 journalctl -u $SERVICE -n 100"
fi
systemctl reload nginx || systemctl start nginx
if [ -n "$TLS_CERT" ]; then
  NGINX_HEALTH=(curl -fsSk --max-time 3 --resolve "$SERVER_NAME:443:127.0.0.1" "https://$SERVER_NAME/healthz")
else
  NGINX_HEALTH=(curl -fsS --max-time 3 -H "Host: $SERVER_NAME" "http://127.0.0.1/healthz")
fi
if "${NGINX_HEALTH[@]}" 2>/dev/null | grep -q '"ok":true'; then
  log "nginx 反代健康检查通过（Host: $SERVER_NAME）"
else
  log "WARN: 经 nginx 的 /healthz 未通过（TLS/域名解析未就绪时可忽略），本机直连已通过"
fi
log "部署完成：$SERVICE 已启动，端口 $PORT，备份在 $BACKUP_DIR"
