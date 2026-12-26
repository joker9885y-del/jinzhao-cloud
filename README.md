# jinzhao-cloud

无唱助眠相声云端仓库（原 sleep-crosstalk-catalog 更名），供助眠相声安卓 APK 拉取目录、歌单与软件更新。

- `catalog.json`：节目目录（episodes 数组，含标题、音频直链、日期、时长），仅公开节目目录信息，不含账号、密钥或个人数据。
- `music.json`：内置歌单（Beyond/哈狗帮）。
- `version.json` + `sleep-crosstalk-v<版本号>.apk`：软件内更新（APK 定时页「检查更新」拉取比对，下载覆盖安装）。
- 更新方式：新版 APK 以带版本号文件名上传本仓库，改 `version.json` 的 versionCode/versionName/apkUrl，推送即可；APK 经 jsDelivr/Statically/ghproxy/raw 多路镜像拉取。
