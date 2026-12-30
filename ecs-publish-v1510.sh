#!/bin/bash
set -e
SHA=47e97c46c8116e0d505ce72c65ed3496c131b0a3
BASE=https://gcore.jsdelivr.net/gh/joker9885y-del/jinzhao-cloud@$SHA
WEB=/var/www/audio
cd /tmp
for i in 00 01 02 03; do curl -sf $BASE/movie-player-v1.5.10.b64.part$i -o v1510part$i; done
cat v1510part00 v1510part01 v1510part02 v1510part03 | base64 -d > movie-player-v1.5.10.ipa
echo "e40a67dc7feb0f2d8d0894c8a00c34379ddda13615eb934e6c9e20d1f3dd01b2  movie-player-v1.5.10.ipa" | sha256sum -c -
test $(stat -c%s movie-player-v1.5.10.ipa) = 1523616
cp movie-player-v1.5.10.ipa $WEB/movie-player-v1.5.10.ipa
curl -sf $BASE/jinzhao-esign-source.json -o /tmp/v1510-new-source.json
curl -sf $BASE/movie-version.json -o $WEB/movie-version.json
curl -sf $BASE/movie-sources.json -o $WEB/movie-sources.json || true
python3 - <<'PY'
import json
cur=json.load(open('/var/www/audio/jinzhao-esign-source.json'))
new=json.load(open('/tmp/v1510-new-source.json'))
movie=[a for a in new['apps'] if a['bundleIdentifier']=='com.kit.movieplayer'][0]
apps=[movie if a['bundleIdentifier']=='com.kit.movieplayer' else a for a in cur['apps']]
if not any(a['bundleIdentifier']=='com.kit.movieplayer' for a in apps):
    apps.insert(0,movie)
cur['apps']=apps
json.dump(cur, open('/var/www/audio/jinzhao-esign-source.json','w'), ensure_ascii=False, indent=2)
for a in apps: print(a['name'],a['version'],a['versionDate'],a['size'])
PY
ls $WEB/movie-player-v*.ipa | grep -v v1.5.10 | xargs -r rm -f
curl -s -o /dev/null -w 'source HTTP:%{http_code}\n' http://127.0.0.1/jinzhao-esign-source.json
curl -s -o /dev/null -w 'ipa HTTP:%{http_code} size:%{size_download}\n' http://127.0.0.1/movie-player-v1.5.10.ipa
curl -s http://127.0.0.1/movie-version.json; echo
ls -l $WEB/movie-player-v*.ipa
echo PUBLISH_OK
