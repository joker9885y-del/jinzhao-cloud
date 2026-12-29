#!/usr/bin/env bash
# 灵狐分流 iOS 1.0.5 上源（ECS root 执行）：jsDelivr 拉 base64 分片拼装 IPA，
# sha256 校验后装到 /var/www/audio，更新轻松签源里灵狐条目，删 1.0.4 旧包。
# 其他软件条目原样保留（只改 com.kit.linghufenliu 一条）。
set -euo pipefail
BASE=https://gcore.jsdelivr.net/gh/joker9885y-del/jinzhao-cloud@main/linghu-mirror
SHA=d2def35ed1c71a0a892ec335c4a220a700a7110c9c897691921adfeb8dbc0024
SIZE=6305778
TS=$(TZ=Asia/Shanghai date +%Y%m%d-%H%M%S)
SRC=/var/www/audio/jinzhao-esign-source.json
mkdir -p /var/www/audio /root/linghu-backup-$TS
[ -f "$SRC" ] && cp -a "$SRC" /root/linghu-backup-$TS/jinzhao-esign-source.json.bak
echo "== 下载拼装 ipa105 分片 x4"
: > /tmp/ipa105.b64
for i in 00 01 02 03; do
  curl -fL --retry 3 -o /tmp/ipa105.$i.b64 "$BASE/ipa105.$i.b64"
  cat /tmp/ipa105.$i.b64 >> /tmp/ipa105.b64; rm -f /tmp/ipa105.$i.b64
done
base64 -d /tmp/ipa105.b64 > /tmp/linghu-fenliu-v1.0.5.ipa; rm -f /tmp/ipa105.b64
echo "$SHA  /tmp/linghu-fenliu-v1.0.5.ipa" | sha256sum -c -
[ "$(stat -c%s /tmp/linghu-fenliu-v1.0.5.ipa)" = "$SIZE" ] || { echo "!! size 不对"; exit 1; }
install -m 644 /tmp/linghu-fenliu-v1.0.5.ipa /var/www/audio/linghu-fenliu-v1.0.5.ipa
echo "== 更新轻松签源（只改灵狐条目）"
python3 - "$SRC" "$SIZE" <<'PY'
import json, sys, datetime
from zoneinfo import ZoneInfo
path, size = sys.argv[1], int(sys.argv[2])
with open(path, encoding="utf-8") as f:
    data = json.load(f)
now = datetime.datetime.now(ZoneInfo("Asia/Shanghai")).strftime("%Y-%m-%d %H:%M")
hit = 0
for app in data.get("apps", []):
    if app.get("bundleIdentifier") == "com.kit.linghufenliu":
        app.update({
            "name": "灵狐分流（iOS版）",
            "version": "1.0.5",
            "versionDate": now,
            "versionDescription": "自用版：打开直接用不用激活码、删意见反馈、配置页只留iOS客户端",
            "downloadURL": "http://39.97.44.244/linghu-fenliu-v1.0.5.ipa",
            "size": size,
        })
        hit += 1
assert hit == 1, f"灵狐条目数={hit}，中止"
with open(path, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
print("source updated", now, [a["name"] + " " + a["version"] for a in data["apps"]])
PY
cat > /var/www/audio/linghu-fenliu-version.json <<'JSON'
{"version":"1.0.5","build":6,"notes":"自用版：打开直接用不用激活码、删意见反馈、配置页只留iOS客户端。","ipaUrl":"http://39.97.44.244/linghu-fenliu-v1.0.5.ipa"}
JSON
echo "== 删旧版 1.0.4"
rm -f /var/www/audio/linghu-fenliu-v1.0.4.ipa
echo "== 公网验收"
curl -fsSI http://39.97.44.244/linghu-fenliu-v1.0.5.ipa | head -n 1
curl -fsS http://39.97.44.244/jinzhao-esign-source.json | grep -A3 'linghufenliu'
curl -fsS http://39.97.44.244/linghu-fenliu-version.json; echo
echo "OK 灵狐 1.0.5 已上源，1.0.4 已删，源备份在 /root/linghu-backup-$TS"
