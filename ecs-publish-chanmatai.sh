#!/bin/bash
set -e
SHA=9ed6fc2a3e3868a53a19281844bae2486e48b40d
BASE=https://gcore.jsdelivr.net/gh/joker9885y-del/jinzhao-cloud@$SHA
WEB=/var/www/audio
cd /tmp
curl -sf $BASE/chan-ma-tai-v1.0.0.ipa.b64 -o chan-ma-tai-v1.0.0.ipa.b64
base64 -d chan-ma-tai-v1.0.0.ipa.b64 > chan-ma-tai-v1.0.0.ipa
echo "618a0c80fa00bdb9c6002704eb333959cb2be247f85508993a5aa759d2bc61c6  chan-ma-tai-v1.0.0.ipa" | sha256sum -c -
test $(stat -c%s chan-ma-tai-v1.0.0.ipa) = 364564
cp $WEB/jinzhao-esign-source.json $WEB/jinzhao-esign-source.json.bak-20261229-1745
cp chan-ma-tai-v1.0.0.ipa $WEB/chan-ma-tai-v1.0.0.ipa
curl -sf $BASE/chanmatai-version.json -o $WEB/chanmatai-version.json
curl -sf $BASE/jinzhao-esign-source.json -o /tmp/new-source.json
python3 - <<'PY'
import json
cur=json.load(open('/var/www/audio/jinzhao-esign-source.json'))
new=json.load(open('/tmp/new-source.json'))
entry=[a for a in new['apps'] if a['bundleIdentifier']=='com.kit.chanmatai'][0]
apps=[a for a in cur['apps'] if a['bundleIdentifier']!='com.kit.chanmatai']+[entry]
cur['apps']=apps
json.dump(cur,open('/var/www/audio/jinzhao-esign-source.json','w'),ensure_ascii=False,indent=2)
for a in apps: print(a['name'],a['version'],a['versionDate'],a['size'])
PY
ls $WEB/chan-ma-tai-v*.ipa | grep -v v1.0.0 | xargs -r rm -f
curl -s -o /dev/null -w 'source HTTP:%{http_code}\n' http://127.0.0.1/jinzhao-esign-source.json
curl -s -o /dev/null -w 'ipa HTTP:%{http_code} size:%{size_download}\n' http://127.0.0.1/chan-ma-tai-v1.0.0.ipa
curl -s -o /dev/null -w 'version HTTP:%{http_code}\n' http://127.0.0.1/chanmatai-version.json
ls -l $WEB/chan-ma-tai-v*.ipa
echo PUBLISH_OK
