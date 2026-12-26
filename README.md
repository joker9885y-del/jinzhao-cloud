# sleep-crosstalk-catalog

无唱助眠相声节目目录，供助眠相声安卓 APK 拉取更新。

- `catalog.json`：节目目录（episodes 数组，含标题、音频直链、日期、时长）。
- 仅包含公开节目目录信息，不含任何账号、密钥或个人数据。
- `music.json`：内置歌单（Beyond/哈狗帮）。
- `version.json` + `sleep-crosstalk.apk`：软件内更新（APK 定时页「检查更新」拉取比对，下载覆盖安装）。
- 更新方式：新版 APK 覆盖 `sleep-crosstalk.apk` 并改 `version.json` 的 versionCode/versionName，推送本仓库即可；APK 经 jsDelivr/Statically/ghproxy/raw 多路镜像拉取。
