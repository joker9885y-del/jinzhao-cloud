# 产码台正式服务端（合并终审版）

合并 Bich 两件（`bich-server.js`/`bich-server-ext.js` 为原稿留底），正式入口 `server.js`，
Node≥18 标准库零依赖，单实例 JSON 原子写。未部署上线，令牌只读环境变量。

## 环境变量（占位，真实值部署时注入，勿写进代码）
清单见 `.env.example`（只键名+占位）：`PORT` `DATA_DIR` `ADMIN_PASSWORD` `SESSION_SECRET`(≥16)
`MASTER_ENTRY_CODE_HASH`(万能码 sha256 hex，服务端只存哈希) `LINGHU_API_BASE` `LINGHU_ADMIN_TOKEN`
`PARTY_API_BASE` `PARTY_ADMIN_TOKEN` `COOKIE_SECURE=1` `SMTP_HOST`(可选)

## 上游售后同步（先调上游、成功才改本地，失败如实报错不假成功）
- 直流：`POST {LINGHU_API_BASE}/api/admin/{unbind,revoke,renew}`，body `adminToken`+`customerId`
  （产码回的 `customerIds` 已按码保存为 `upstreamCustomerId`；存量导入可带平行 `customerIds` 数组，
  缺失时售后回 503 `upstream_customer_id_missing` 且本地不动）。本地入口
  `POST /api/support/{unbind,revoke,renew}`，renew 收 `days` 和/或 `plan`，未激活先记 `pendingRenewDays`。
- 派对：`POST {PARTY_API_BASE}/party-api/admin/{unbind,revoke}`，header `x-admin-token`、body `code`。
  派对无 renew 上游：配了基址时 renew 回 501 `upstream_renew_not_supported`，本地到期不动。
- 上游非 2xx / `ok:false` / 超时回 502 `upstream_fail`（带 `upstreamStatus`），本地状态不改；
  基址未配为本地模式，响应标 `upstream:{synced:false,local:true}`，不假称已同步；配基址缺令牌回 503。
- 尚未同步（缺口）：换绑 rebind、异常自动封码、补时批次的直流延期仍只改本地，联调时需定上游语义后补。

## 部署（脚本已备，未真部署）
ECS 一键（Workbench 粘一行，令牌终端隐藏输入/环境变量，不进仓库）：
`curl -fsSL https://cdn.jsdelivr.net/gh/joker9885y-del/jinzhao-cloud@main/chan-ma-tai-server/ecs-one-click.sh | bash`
装到 /opt/code-issuer、systemd、nginx 现有 server 加 /code-issuer/ 反代（不动轻松签源），健康检查失败回滚。

原 deploy.sh（独立域名场景）：
ECS 上 root 运行 `SERVER_NAME=<域名> bash deploy.sh`（可选 `TLS_CERT`/`TLS_KEY`）：
装到 `/opt/code-issuer`、systemd `code-issuer` 服务、nginx 反代、部署前备份到
`/opt/code-issuer-backups/<时间戳>`（留最近 10 份，不备份 .env）、`/healthz` 健康检查失败回滚代码。
`DRY_RUN=1` 只打印计划。脚本校验 .env 占位/必填键（只查键名与长度，不回显令牌），上游未配齐默认拒绝部署。

## 定版实现
- 登录：密码或万能码（哈希校验），HMAC cookie 8h，失败限流；除客户激活外 `/api/*` 主人鉴权
- 产码：转调直流/派对上游（无基址本地生成仅开发），PD 前缀，兼容已发 JH 自用码查/激活
- 三端通用：激活记录 platform/deviceId，设备上限直流1/2/3、派对1，到期自激活起算
- 仓库：分仓/低库存/取码自动备注/自动补仓开关/作废/打码列表；账单自动记账
- 换绑新规则真执行：直流体验0/年付月2超扣15/永久月3超冷却5；派对7天0/30月1超扣7/365月2超扣15/永久月3超冷却5；手动放行例外
- 补时补偿表：派对7天1券/30天2券+7朋友/365天5券+30朋友/永久30+90；直流体验延期1/年付派对15+2券/永久派对30+60；只扫本项目已激活未过期，批次防重
- 券账本1元/张90天同步核销；朋友/赠送码激活窗口一半、绑定原客户、查码状态
- 异常黄红：超限/多设备/拉配置/激活失败阈值累计，黄3次升红，红7天内再犯自动封，30分钟独立扫描+手动触发，客户无提示
- 邮箱排期独立队列（SMTP 真发部署时接）；升级计算器双产品；备份全量导出/确认导入

## 自测
`node test.js` 本地 mock 上游全链路 60 项断言（见 TEST-OUTPUT.txt），含售后同步成功/失败本地不动、iOS 万能码 Bearer/反馈提交/反馈中心。接口清单见 API-CONTRACT.md。

## 剩余缺口（部署前）
真实上游联调（mock 已过，真基址/令牌下核对 unbind/revoke/renew 字段与派对 PD 前缀服务端切换）、
rebind/异常自动封/补时批次上游同步、SMTP 真发信、订单带邮箱自动发货接入、
HTTPS 证书与反代限流 IP、备份加密与恢复演练、主人态端到端实测、ECS 真部署（deploy.sh 仅 dry-run 验证）。
