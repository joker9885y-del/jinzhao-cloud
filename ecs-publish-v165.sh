#!/bin/bash
set -e
SHA=4243a77ee4e33ec0b42a3990cd0b7eb3dfa29461
BASE=https://gcore.jsdelivr.net/gh/joker9885y-del/jinzhao-cloud@$SHA
WEB=/var/www/audio
cd /tmp
for i in 00 01 02 03; do curl -sf $BASE/movie-player-v1.6.5.b64.part$i -o v165part$i; done
cat v165part00 v165part01 v165part02 v165part03 | base64 -d > movie-player-v1.6.5.ipa
echo "94209132cfde73b565e34ae12f171fc65f62b41e9bd24e6e14d145b66e2a3cb8  movie-player-v1.6.5.ipa" | sha256sum -c -
test $(stat -c%s movie-player-v1.6.5.ipa) = 1603752
cp movie-player-v1.6.5.ipa $WEB/movie-player-v1.6.5.ipa
curl -sf $BASE/jinzhao-esign-source.json -o /tmp/v165-new-source.json
curl -sf $BASE/movie-version.json -o $WEB/movie-version.json
curl -sf $BASE/movie-sources.json -o $WEB/movie-sources.json || true
python3 - <<'PY'
import json
cur=json.load(open('/var/www/audio/jinzhao-esign-source.json'))
new=json.load(open('/tmp/v165-new-source.json'))
movie=[a for a in new['apps'] if a['bundleIdentifier']=='com.kit.movieplayer'][0]
apps=[movie if a['bundleIdentifier']=='com.kit.movieplayer' else a for a in cur['apps']]
if not any(a['bundleIdentifier']=='com.kit.movieplayer' for a in apps):
    apps.insert(0,movie)
cur['apps']=apps
json.dump(cur, open('/var/www/audio/jinzhao-esign-source.json','w'), ensure_ascii=False, indent=2)
for a in apps: print(a['name'],a['version'],a['versionDate'],a['size'])
PY
ls $WEB/movie-player-v*.ipa | grep -v v1.6.5 | xargs -r rm -f
curl -s -o /dev/null -w 'source HTTP:%{http_code}\n' http://127.0.0.1/jinzhao-esign-source.json
curl -s -o /dev/null -w 'ipa HTTP:%{http_code} size:%{size_download}\n' http://127.0.0.1/movie-player-v1.6.5.ipa
curl -s http://127.0.0.1/movie-version.json; echo
ls -l $WEB/movie-player-v*.ipa
echo PUBLISH_OK
