# 产码台服务端接口清单（iOS 对接契约，2026-12-29 核）

基址（iOS 现值）：`http://39.97.44.244/code-issuer`，下表路径均接在基址后
（nginx `/code-issuer/` 反代剥前缀；服务端亦认带前缀直达）。
鉴权：除 `POST /api/activate` 与 `/api/auth/*`、`/login`、`/healthz` 外，
`/api/*` 需主人鉴权，二选一：`Authorization: Bearer <token>`（iOS 用）或 cookie。
token 有效期 8 小时。错误统一 `{ok:false,error:"..."}`。

## iOS 已在用（服务端已补齐对齐，不改 iOS）
| 方法 路径 | 请求 | 成功响应 |
|---|---|---|
| POST /api/auth/master | `{code:"万能码"}` | 200 `{ok:true,token}`；错 401，未配哈希 503，限流 429 |
| POST /api/auth/login | `{password}` | 200 `{ok:true,token}`（备用） |
| POST /api/feedback | Bearer，`{text,contact}` | 200 `{ok:true,id,at}`，落库进反馈中心 chanmatai |
| GET /api/feedback-center | Bearer | 200 `{ok,total,categories:[{software,name,count,connected,items:[{id,text,contact,at}]}]}`，software=party/zhiliu/yingshi/zhumian/chanmatai；影视/助眠 connected:false 明说未接通；直流 items 另带 images |
| GET /healthz | 无 | 200 `{ok:true,service,version}` |

## 产码 / 仓库 / 取码
| 方法 路径 | 请求 | 说明 |
|---|---|---|
| POST /api/issue/linghu | `{plan:trial\|year\|lifetime,count:1-100,note?}` | 转调直流上游；无基址本地生成且 `local:true` |
| POST /api/issue/party | `{days:7\|30\|365\|0,count,note?}` | 转调派对上游，PD 前缀 |
| GET /api/records?type=all\|linghu\|party | | 产码记录（码打码） |
| DELETE /api/records/:id | | 删记录 |
| POST /api/warehouse/import | `{project,plan/days,codes[],customerIds?}` | 存量入仓，直流带平行 customerIds |
| GET /api/warehouse/stock | | 分仓库存 remaining/issued/void/low/price/devices |
| POST /api/warehouse/take | `{project,plan/days,count,channel?,nickname?,email?}` | 取码 `{codes,items:[{code,note}]}`，自动备注+记账；空仓按开关自动补仓，关时 409 out_of_stock |
| POST /api/warehouse/void | `{code}` 或 `{batch}` | 作废未发码 |
| GET /api/warehouse/list?project=&status= | | 打码列表 |
| POST /api/settings/auto-replenish | `{enabled}` | 自动补仓开关 |

## 激活 / 售后 / 补时
| 方法 路径 | 请求 | 说明 |
|---|---|---|
| POST /api/activate | 公开 `{code,platform,deviceId,email?}` | 到期自激活起算；设备上限直流 1/2/3、派对 1；409 device_limit / 403 revoked / 404 |
| POST /api/support/query | `{code}` | 查码：customer（打码/档位/到期/设备/换绑额度/券/赠送码/异常）或 gift 或 warehouse |
| POST /api/support/unbind | `{code,deviceId?}` | 先同步上游成功才改本地；失败 502/503 本地不动 |
| POST /api/support/revoke | `{code,revoke?,reason?}` | 封/解封，同步上游 |
| POST /api/support/renew | `{code,days?,plan?}` | 补时/续期：直流同步上游；派对配基址时 501 upstream_renew_not_supported 本地不动；未激活记 pendingRenewDays |
| POST /api/support/allow-rebind | `{code,reason?}` | 手动放行换绑 |
| POST /api/support/rebind | `{code,newDeviceId,platform?}` | 按定版规则免费/扣天/冷却，409 带 reason |
| GET /api/support/logs | | 最近 200 条 |
| POST /api/compensate/preview | `{project}` | 补时预览 affected/byTier/skipped/邮箱数 |
| POST /api/compensate/execute | `{project,batchId}` | 按补偿表发券/赠送码/延期，批次防重 409，grants 明细 |
| POST /api/upgrade/quote | `{project,from,to,remainingDays,coupons}` | 升级计算器 quote{pay,giftDays,totalDays} |
| GET /api/party/feedback | | 派对反馈代理 `{total,items}` 新到旧 |
| GET /api/coupons/ledger?q= | GET /api/bills / GET /api/emails | 券账本 / 账单 / 邮箱队列 |
| POST /api/coupons/redeem / POST /api/emails/process | | 核销 / 处理邮件队列（SMTP 未接为 mock 标记） |
| POST /api/anomaly/event / GET /api/anomaly/list / POST /api/anomaly/scan | | 异常黄红 |
| GET /api/backup/export / POST /api/backup/import{confirm:true,data} | | 全量备份导出/导入 |
| POST /login {password\|masterCode} / POST /logout | | 网页 cookie 登录（与 Bearer 并存） |

## 上游同步口径
- 直流：`POST {LINGHU_API_BASE}/api/admin/{codes,unbind,revoke,renew}`，body 带 adminToken，售后以 customerId 定位；反馈 `GET /api/admin/feedback?adminToken=`。
- 派对：`POST {PARTY_API_BASE}/party-api/admin/{codes,unbind,revoke}`，header x-admin-token，以 code 定位；反馈 `GET /party-api/admin/feedback`。
- 上游失败 502 upstream_fail（带 upstreamStatus）/未配令牌 503，本地状态不改、不假成功。
- 缺口：rebind、异常自动封、补时批次直流延期仍只改本地；SMTP 真发未接；真上游联调未做（mock 已过）。
