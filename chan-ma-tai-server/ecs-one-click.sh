#!/usr/bin/env bash
# 产码台服务端 ECS 一键部署/更新（root 运行，Workbench 粘贴一行即可）：
#   curl -fsSL https://cdn.jsdelivr.net/gh/joker9885y-del/jinzhao-cloud@main/chan-ma-tai-server/ecs-one-click.sh | bash
# 令牌绝不进仓库：已有 /opt/code-issuer/.env 原样保留；首次部署从环境变量取，
# 缺失且有终端时逐项隐藏输入提示（万能码只存 sha256 哈希）。可预置环境变量：
#   MASTER_ENTRY_CODE 或 MASTER_ENTRY_CODE_HASH / ADMIN_PASSWORD
#   LINGHU_API_BASE LINGHU_ADMIN_TOKEN PARTY_API_BASE PARTY_ADMIN_TOKEN
# 上游未配齐仍部署但明说本地模式（产码为本地生成、反馈中心对应分类 connected:false），
# 配齐后重跑本脚本即切换真上游（.env/data 不丢，旧代码备份留最近 5 份）。
# nginx：只往现有 80 端口 server 块加一行 include 片段做 /code-issuer/ 反代，
# 不动现有轻松签源等静态文件；nginx -t 失败自动回滚配置。DRY_RUN=1 只打印计划。
set -euo pipefail
umask 027
APP_DIR=/opt/code-issuer; SERVICE=code-issuer; SVC_USER=code-issuer; PORT="${PORT:-3200}"
REPO_RAW="https://cdn.jsdelivr.net/gh/joker9885y-del/jinzhao-cloud@main/chan-ma-tai-server"
REPO_RAW2="https://raw.githubusercontent.com/joker9885y-del/jinzhao-cloud/main/chan-ma-tai-server"
log(){ printf '[chan-ma-tai] %s\n' "$*"; }; die(){ printf '[chan-ma-tai] ERROR: %s\n' "$*" >&2; exit 1; }
if [ "${DRY_RUN:-0}" = "1" ]; then
  log "DRY_RUN: 拉 server.js/.env.example -> $APP_DIR（备份旧版，保留 .env/data）"
  log "DRY_RUN: systemd $SERVICE 监听 127.0.0.1:$PORT；nginx 现有 server 加 include 片段反代 /code-issuer/"
  log "DRY_RUN: 健康检查本机直连 + 经 nginx，失败回滚代码与 nginx 配置"; exit 0
fi
[ "$(id -u)" = "0" ] || die "请以 root 运行"
command -v curl >/dev/null || die "缺 curl"
command -v nginx >/dev/null || die "缺 nginx"
# Node >=18，缺失则装官方 tarball 到 /opt/node（不改系统包）
NODE_BIN="$(command -v node || true)"
if [ -z "$NODE_BIN" ] || [ "$("$NODE_BIN" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -lt 18 ]; then
  if [ -x /opt/node/bin/node ]; then NODE_BIN=/opt/node/bin/node; else
    arch="$(uname -m)"; case "$arch" in x86_64) na=x64;; aarch64|arm64) na=arm64;; *) die "未知架构 $arch，请先手动装 Node>=18";; esac
    log "安装 Node 20 到 /opt/node ($na)"
    curl -fsSL "https://nodejs.org/dist/v20.18.1/node-v20.18.1-linux-$na.tar.xz" -o /tmp/node.tar.xz
    mkdir -p /opt/node && tar -xJf /tmp/node.tar.xz -C /opt/node --strip-components=1 && rm -f /tmp/node.tar.xz
    NODE_BIN=/opt/node/bin/node
  fi
fi
log "node $("$NODE_BIN" --version)"
# 拉代码（jsDelivr 优先，GitHub raw 兜底）
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
fetch(){ curl -fsSL "$REPO_RAW/$1" -o "$TMP/$1" || curl -fsSL "$REPO_RAW2/$1" -o "$TMP/$1" || die "拉取 $1 失败"; }
fetch server.js; fetch .env.example
"$NODE_BIN" --check "$TMP/server.js" || die "server.js 语法校验失败，未部署"
# 备份旧版（代码+数据，不备份 .env），留最近 5 份
TS="$(date +%Y%m%d-%H%M%S)"; BK="/opt/code-issuer-backups/$TS"
mkdir -p "$APP_DIR/data" "$BK"; chmod 700 /opt/code-issuer-backups "$BK"
[ -f "$APP_DIR/server.js" ] && cp -p "$APP_DIR/server.js" "$BK/" || true
[ -f "$APP_DIR/data/state.json" ] && cp -p "$APP_DIR/data/state.json" "$BK/state.json" || true
ls -1dt /opt/code-issuer-backups/*/ 2>/dev/null | tail -n +6 | while read -r o; do rm -rf "$o"; done || true
id "$SVC_USER" >/dev/null 2>&1 || useradd --system --home-dir "$APP_DIR" --shell /usr/sbin/nologin "$SVC_USER"
install -m 644 "$TMP/server.js" "$APP_DIR/server.js"
install -m 644 "$TMP/.env.example" "$APP_DIR/.env.example"
# .env：已有保留；环境变量覆盖；缺失项终端隐藏输入；SESSION_SECRET 自动生成
ENVF="$APP_DIR/.env"; touch "$ENVF"; chmod 600 "$ENVF"
env_get(){ sed -n "s/^$1=//p" "$ENVF" | head -n1; }
env_set(){ if grep -q "^$1=" "$ENVF"; then sed -i "s|^$1=.*|$1=$2|" "$ENVF"; else printf '%s=%s\n' "$1" "$2" >> "$ENVF"; fi; }
ask(){ # ask KEY 提示 是否隐藏
  local cur; cur="$(env_get "$1")"
  if [ -n "${!1:-}" ]; then env_set "$1" "${!1}"; return; fi
  if [ -n "$cur" ] && [ "$cur" != "__CHANGE_ME__" ]; then return; fi
  if [ -r /dev/tty ]; then local v=""; if [ "${3:-}" = "s" ]; then read -r -s -p "$2: " v </dev/tty; echo >/dev/tty; else read -r -p "$2: " v </dev/tty; fi
    [ -n "$v" ] && env_set "$1" "$v" || true; fi
}
if [ -n "${MASTER_ENTRY_CODE:-}" ] && [ -z "${MASTER_ENTRY_CODE_HASH:-}" ]; then
  MASTER_ENTRY_CODE_HASH="$(printf %s "$MASTER_ENTRY_CODE" | sha256sum | cut -d' ' -f1)"
fi
ask MASTER_ENTRY_CODE_HASH "万能码 sha256 哈希(没有可回车跳过,之后补)" s
ask ADMIN_PASSWORD "管理员密码(没有可回车跳过)" s
[ -n "$(env_get MASTER_ENTRY_CODE_HASH)" ] || [ -n "$(env_get ADMIN_PASSWORD)" ] || die "MASTER_ENTRY_CODE_HASH 与 ADMIN_PASSWORD 至少填一个（.env 已保留，补齐后重跑）"
cur="$(env_get SESSION_SECRET)"; if [ -z "$cur" ] || [ "$cur" = "__CHANGE_ME__" ] || [ "${#cur}" -lt 16 ]; then
  env_set SESSION_SECRET "$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"; log "SESSION_SECRET 已自动生成"; fi
ask LINGHU_API_BASE "直流上游基址(可跳过=本地模式)"
ask LINGHU_ADMIN_TOKEN "直流管理员令牌(可跳过)" s
ask PARTY_API_BASE "派对上游基址(可跳过=本地模式)"
ask PARTY_ADMIN_TOKEN "派对管理员令牌(可跳过)" s
env_set PORT "$PORT"; env_set DATA_DIR "$APP_DIR/data"; env_set COOKIE_SECURE 0
for k in LINGHU_API_BASE LINGHU_ADMIN_TOKEN PARTY_API_BASE PARTY_ADMIN_TOKEN; do
  v="$(env_get "$k")"; if [ -z "$v" ] || [ "$v" = "__CHANGE_ME__" ]; then log "WARN: $k 未配，对应上游为本地模式/未接通（明说不假成功）"; fi
done
chown -R "$SVC_USER:$SVC_USER" "$APP_DIR"; chmod 750 "$APP_DIR"; chmod 700 "$APP_DIR/data"; chmod 600 "$ENVF"
# systemd（只监听本机，公网走 nginx /code-issuer/）
cat > "/etc/systemd/system/$SERVICE.service" <<EOF
[Unit]
Description=Chan Ma Tai code issuer server
After=network-online.target
Wants=network-online.target
[Service]
Type=simple
User=$SVC_USER
Group=$SVC_USER
WorkingDirectory=$APP_DIR
EnvironmentFile=$ENVF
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
# nginx 片段 + 往现有 server 块加 include（备份、-t 校验、失败回滚）
mkdir -p /etc/nginx/snippets
cat > /etc/nginx/snippets/code-issuer.conf <<EOF
location = /code-issuer { return 301 /code-issuer/; }
location /code-issuer/ {
    client_max_body_size 1m;
    proxy_pass http://127.0.0.1:$PORT/;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_connect_timeout 5s;
    proxy_read_timeout 30s;
}
EOF
if ! grep -Rqs "snippets/code-issuer.conf" /etc/nginx/sites-enabled /etc/nginx/conf.d /etc/nginx/nginx.conf 2>/dev/null; then
  target="$(grep -RlsE 'listen[[:space:]]+80' /etc/nginx/sites-enabled /etc/nginx/conf.d 2>/dev/null | head -n1 || true)"
  [ -n "$target" ] || die "找不到现有 nginx 80 端口 server 配置，未改 nginx（服务已装，可手动 include /etc/nginx/snippets/code-issuer.conf）"
  cp -p "$target" "$BK/nginx-$(basename "$target")"
  python3 - "$target" <<'PY' || die "nginx include 注入失败，已保留备份 $BK"
import sys
p=sys.argv[1]; s=open(p).read()
i=s.find('server'); j=s.find('{',i)
assert i>=0 and j>=0
s=s[:j+1]+"\n    include /etc/nginx/snippets/code-issuer.conf;\n"+s[j+1:]
open(p,'w').write(s)
PY
  if ! nginx -t; then cp -p "$BK/nginx-$(basename "$target")" "$target"; die "nginx -t 失败，已回滚 $target"; fi
  log "nginx 已加 /code-issuer/ 反代（原配置备份在 $BK）"
fi
systemctl daemon-reload; systemctl enable "$SERVICE" >/dev/null; systemctl restart "$SERVICE"
ok=0; for i in $(seq 1 15); do curl -fsS --max-time 3 "http://127.0.0.1:$PORT/healthz" 2>/dev/null | grep -q '"ok":true' && { ok=1; break; }; sleep 2; done
if [ "$ok" != "1" ]; then
  [ -f "$BK/server.js" ] && install -m 644 "$BK/server.js" "$APP_DIR/server.js" && systemctl restart "$SERVICE" || true
  die "健康检查失败，已回滚代码；查 journalctl -u $SERVICE -n 100"
fi
nginx -t && { systemctl reload nginx || nginx -s reload; }
if curl -fsS --max-time 3 "http://127.0.0.1/code-issuer/healthz" 2>/dev/null | grep -q '"ok":true'; then
  log "DEPLOY_OK http://39.97.44.244/code-issuer/healthz 应返回 ok:true"
else
  log "WARN: 本机直连健康，经 nginx 未通，查 nginx 配置；服务本身已启动"
fi
log "完成：备份 $BK（留最近5份），.env/data 保留，令牌未回显"
