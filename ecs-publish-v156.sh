#!/bin/bash
set -e
SHA=9a77342af0812ad3af5b6c497cc9cdfd9e5ef249
BASE=https://gcore.jsdelivr.net/gh/joker9885y-del/jinzhao-cloud@$SHA
WEB=/var/www/audio
cd /tmp
for i in 00 01 02 03; do curl -sf $BASE/movie-player-v1.5.6.b64.part$i -o v156part$i; done
cat v156part00 v156part01 v156part02 v156part03 | base64 -d > movie-player-v1.5.6.ipa
echo "afb422b49e6f992f11b14a7b5b8b36c6cf960f3ae5733f73b68cb7819815066c  movie-player-v1.5.6.ipa" | sha256sum -c -
test $(stat -c%s movie-player-v1.5.6.ipa) = 1443990
cp movie-player-v1.5.6.ipa $WEB/movie-player-v1.5.6.ipa
curl -sf $BASE/jinzhao-esign-source.json -o /tmp/v156-new-source.json
curl -sf $BASE/movie-version.json -o $WEB/movie-version.json
curl -sf $BASE/movie-sources.json -o $WEB/movie-sources.json || true
python3 - <<'PY'
import json
cur=json.load(open('/var/www/audio/jinzhao-esign-source.json'))
new=json.load(open('/tmp/v156-new-source.json'))
movie=[a for a in new['apps'] if a['bundleIdentifier']=='com.kit.movieplayer'][0]
apps=[movie if a['bundleIdentifier']=='com.kit.movieplayer' else a for a in cur['apps']]
if not any(a['bundleIdentifier']=='com.kit.movieplayer' for a in apps):
    apps.insert(0,movie)
cur['apps']=apps
json.dump(cur, open('/var/www/audio/jinzhao-esign-source.json','w'), ensure_ascii=False, indent=2)
for a in apps: print(a['name'],a['version'],a['versionDate'],a['size'])
PY
ls $WEB/movie-player-v*.ipa | grep -v v1.5.6 | xargs -r rm -f
curl -s -o /dev/null -w 'source HTTP:%{http_code}\n' http://127.0.0.1/jinzhao-esign-source.json
curl -s -o /dev/null -w 'ipa HTTP:%{http_code} size:%{size_download}\n' http://127.0.0.1/movie-player-v1.5.6.ipa
curl -s http://127.0.0.1/movie-version.json; echo
ls -l $WEB/movie-player-v*.ipa
echo PUBLISH_OK
