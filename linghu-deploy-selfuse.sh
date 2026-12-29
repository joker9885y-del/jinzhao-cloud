#!/usr/bin/env bash
# 灵狐分流自用版一键部署（ECS 上 root 执行）
# 服务端自用模式 + 安卓/Windows 包上 /var/www/audio；env/db 只备份不动
set -euo pipefail
TS=$(date +%Y%m%d-%H%M%S)
BK=/root/linghu-backup-$TS
mkdir -p "$BK" /var/www/audio /opt/linghu-fenliu /var/lib/linghu-fenliu
echo "== 备份到 $BK"
[ -d /opt/linghu-fenliu/server ] && cp -a /opt/linghu-fenliu/server "$BK/server-old" || true
[ -f /etc/linghu-fenliu.env ] && cp -a /etc/linghu-fenliu.env "$BK/linghu-fenliu.env.bak" || true
[ -f /var/lib/linghu-fenliu/db.json ] && cp -a /var/lib/linghu-fenliu/db.json "$BK/db.json.bak" || true
if [ -f /etc/linghu-fenliu.env ] && grep -q '^SELF_USE=0' /etc/linghu-fenliu.env; then
  echo "!! env 里 SELF_USE=0 是售卖模式，自用版需改掉这一行再跑（脚本不动 env）"; exit 1
fi
BASE=https://gcore.jsdelivr.net/gh/joker9885y-del/jinzhao-cloud@main/linghu-mirror
fetch(){ # name parts outfile sha256
  echo "== 下载拼装 $3"
  : > "/tmp/$3.b64"
  i=0; while [ $i -lt $2 ]; do
    printf -v part "%02d" $i
    curl -fL --retry 3 -o "/tmp/$1.$part.b64" "$BASE/$1.$part.b64"
    cat "/tmp/$1.$part.b64" >> "/tmp/$3.b64"; rm -f "/tmp/$1.$part.b64"
    i=$((i+1))
  done
  base64 -d "/tmp/$3.b64" > "/tmp/$3"; rm -f "/tmp/$3.b64"
  echo "$4  /tmp/$3" | sha256sum -c -
}
fetch server 1 linghu-server.tar.gz 969ecabb3cde90e5f7a4560af08a381d9a05b1aad13ef0ff255663dd28cccd1d
fetch apk 3 linghu-fenliu-android-v1.0.0.apk b6bb34020a2c1dc573e5f91f7992dc087d9dc19d20c646dd264ad50b69d500a7
fetch exe 31 linghu-fenliu-windows-v1.0.0.exe 9901f882610e2d8afceaf5be03817c197b166d8dcf8f91283dc73b8f5d15ce90
echo "== 部署服务端（env/db 不动）"
tar xzf /tmp/linghu-server.tar.gz -C /opt/linghu-fenliu
id linghu >/dev/null 2>&1 && chown -R linghu:linghu /opt/linghu-fenliu /var/lib/linghu-fenliu || true
systemctl restart linghu-fenliu
sleep 2
echo "== healthz 本地"
H=$(curl -fsS http://127.0.0.1:8787/healthz); echo "$H"
echo "$H" | grep -q '"selfUse":true' || { echo "!! selfUse 不是 true，查 journalctl -u linghu-fenliu -n 50"; exit 1; }
echo "== 安卓/Windows 包 + 版本清单上 /var/www/audio"
install -m 644 /tmp/linghu-fenliu-android-v1.0.0.apk /var/www/audio/linghu-fenliu-android-v1.0.0.apk
install -m 644 /tmp/linghu-fenliu-windows-v1.0.0.exe /var/www/audio/linghu-fenliu-windows-v1.0.0.exe
cat > /var/www/audio/linghu-android-version.json <<'JSON'
{"version":"1.0.0","build":1,"notes":"灵狐分流安卓自用版：打开直接用不用激活码、全量541软件分流、安卓5客户端。","apkUrl":"http://39.97.44.244/linghu-fenliu-android-v1.0.0.apk"}
JSON
cat > /var/www/audio/linghu-windows-version.json <<'JSON'
{"version":"1.0.0","build":1,"notes":"灵狐分流Windows自用版：打开直接用不用激活码、宽版双栏、全量541软件分流、Windows4客户端。","exeUrl":"http://39.97.44.244/linghu-fenliu-windows-v1.0.0.exe"}
JSON
echo "== 公网验收"
curl -fsS http://39.97.44.244/linghu-api/healthz; echo
curl -fsSI http://39.97.44.244/linghu-fenliu-android-v1.0.0.apk | head -n 1
curl -fsSI http://39.97.44.244/linghu-fenliu-windows-v1.0.0.exe | head -n 1
curl -fsS http://39.97.44.244/linghu-android-version.json; echo
curl -fsS http://39.97.44.244/linghu-windows-version.json; echo
echo "== 自用无码 state 验收"
curl -fsS -X POST http://39.97.44.244/linghu-api/api/state -H 'Content-Type: application/json' -d '{"deviceId":"deploy-check-20261229"}' | head -c 300; echo
echo "OK 灵狐自用版部署完成 备份在 $BK"
