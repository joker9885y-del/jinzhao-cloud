#!/bin/bash
# 填入 jinzhao-cloud commit SHA 与 IPA sha256/size 后，在 ECS 终端整段粘贴执行（或一行版见汇报）
set -e
SHA=f66001fe96458c14499c36a33c0ea98406effb17
BASE=https://gcore.jsdelivr.net/gh/joker9885y-del/jinzhao-cloud@$SHA
WEB=/var/www/audio
cd /tmp
curl -sf $BASE/chan-ma-tai-v1.0.2.ipa.b64 -o chan-ma-tai-v1.0.2.ipa.b64
base64 -d chan-ma-tai-v1.0.2.ipa.b64 > chan-ma-tai-v1.0.2.ipa
echo "b8898052457cf8b4bf2a88ed81083b689caef8e6368f96d1a86025ae0634a17b  chan-ma-tai-v1.0.2.ipa" | sha256sum -c -
test $(stat -c%s chan-ma-tai-v1.0.2.ipa) = 866458
cp $WEB/jinzhao-esign-source.json $WEB/jinzhao-esign-source.json.bak-$(date +%Y%m%d-%H%M)
cp chan-ma-tai-v1.0.2.ipa $WEB/chan-ma-tai-v1.0.2.ipa
curl -sf $BASE/chanmatai-version.json -o $WEB/chanmatai-version.json
curl -sf $BASE/jinzhao-esign-source.json -o /tmp/new-source.json
python3 - <<'PY'
import json
cur=json.load(open('/var/www/audio/jinzhao-esign-source.json'))
new=json.load(open('/tmp/new-source.json'))
entry=[a for a in new['apps'] if a['bundleIdentifier']=='com.kit.chanmatai'][0]
cur['apps']=[a for a in cur['apps'] if a['bundleIdentifier']!='com.kit.chanmatai']+[entry]
json.dump(cur,open('/var/www/audio/jinzhao-esign-source.json','w'),ensure_ascii=False,indent=2)
for a in cur['apps']: print(a['name'],a['version'],a['versionDate'],a['size'])
PY
ls $WEB/chan-ma-tai-v*.ipa | grep -v v1.0.2 | xargs -r rm -f
curl -s -o /dev/null -w 'source HTTP:%{http_code}\n' http://127.0.0.1/jinzhao-esign-source.json
curl -s -o /dev/null -w 'ipa HTTP:%{http_code} size:%{size_download}\n' http://127.0.0.1/chan-ma-tai-v1.0.2.ipa
curl -s http://127.0.0.1/chanmatai-version.json; echo
echo PUBLISH_OK
