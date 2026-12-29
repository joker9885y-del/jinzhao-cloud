'use strict';
/* 本地 mock 上游全链路自测，假占位值，失败退出非0 */
const http=require('http'),fs=require('fs'),os=require('os'),path=require('path'),crypto=require('crypto'),assert=require('assert');
let passed=0;function ok(c,m){assert(c,m);passed++;console.log('ok',passed,m);}
const upstreamCalls=[];let failNextAdmin=false,failLinghuFeedback=false,failPartyFeedback=false,seq=0;
const mock=http.createServer((req,res)=>{let d='';req.on('data',c=>d+=c);req.on('end',()=>{const b=JSON.parse(d||'{}');
 upstreamCalls.push({url:req.url,method:req.method,body:b,adminHeader:req.headers['x-admin-token']||null});
 if(req.method==='GET'&&req.url==='/party-api/admin/feedback'){if(failPartyFeedback){res.writeHead(500,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false}));}
  res.writeHead(200,{'Content-Type':'application/json'});
  return res.end(JSON.stringify({ok:true,total:2,items:[
   {id:'pf-old',text:'旧反馈',contact:'wx-old',at:'2026-12-28T10:00:00.000Z',ua:'mock-ua-old'},
   {id:'pf-new',text:'新反馈',contact:'wx-new',at:'2026-12-29T10:00:00.000Z',ua:'mock-ua-new'}]}));}
 if(req.method==='GET'&&req.url.startsWith('/api/admin/feedback')){res.writeHead(200,{'Content-Type':'application/json'});
  if(failLinghuFeedback)return res.end(JSON.stringify({ok:false,error:'mock_linghu_feedback_down'}));
  return res.end(JSON.stringify({ok:true,feedback:[
   {id:'lf-old',content:'直流旧反馈',createdAt:'2026-12-27T10:00:00.000Z',images:[]},
   {id:'lf-new',content:'直流新反馈',createdAt:'2026-12-29T09:00:00.000Z',images:['mock-img']}]}));}
 const isCodes=req.url.endsWith('/codes');
 if(!isCodes&&failNextAdmin){failNextAdmin=false;res.writeHead(500,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'mock_upstream_down'}));}
 if(!isCodes){res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:true}));}
 const prefix=req.url.includes('party')?'PD':'LH';seq++;
 const codes=Array.from({length:b.count},(_,i)=>`${prefix}-MOCK-${String(seq).padStart(4,'0')}-${String(i).padStart(4,'0')}`);
 const customerIds=codes.map((_,i)=>`cust-mock-${seq}-${i}`);
 res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true,codes,customerIds}));});});
(async()=>{
 await new Promise(r=>mock.listen(0,r));const mp=mock.address().port;
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cmt-'));
 process.env.PORT='0';process.env.DATA_DIR=dir;process.env.ADMIN_PASSWORD='test-password';
 process.env.SESSION_SECRET='test-session-secret-16+';process.env.LINGHU_API_BASE=`http://127.0.0.1:${mp}`;
 process.env.PARTY_API_BASE=`http://127.0.0.1:${mp}`;process.env.LINGHU_ADMIN_TOKEN='mock';process.env.PARTY_ADMIN_TOKEN='mock';
 process.env.APP_SECRET='app-secret-test';
 process.env.MASTER_ENTRY_CODE_HASH=crypto.createHash('sha256').update('MASTER-TEST').digest('hex');
 const {server}=require('./server.js');await new Promise(r=>server.listen(0,r));const base=`http://127.0.0.1:${server.address().port}`;
 let cookie='';
 async function call(m,p,b,auth=true){const r=await fetch(base+p,{method:m,headers:{'Content-Type':'application/json',...(auth&&cookie?{Cookie:cookie}:{})},body:b?JSON.stringify(b):undefined});
  const sc=r.headers.get('set-cookie');if(sc)cookie=sc.split(';')[0];return{status:r.status,j:await r.json().catch(()=>({}))};}
 let r=await call('GET','/api/records',null,false);ok(r.status===401,'未登录401主人鉴权');
 r=await call('POST','/login',{masterCode:'MASTER-TEST'},false);ok(r.status===200&&r.j.via==='master','万能码哈希校验登录');
 r=await call('POST','/api/issue/linghu',{plan:'year',count:2});ok(r.j.codes.length===2,'直流产码转调mock上游');
 const lhYear=r.j.codes[0];
 r=await call('POST','/api/issue/party',{days:365,count:1});const pd365=r.j.codes[0];ok(pd365.startsWith('PD-'),'派对PD前缀产码');
 r=await call('POST','/api/warehouse/import',{project:'party',days:30,codes:['JH-OLD1-OLD2-OLD3']});ok(r.j.imported===1,'已发JH自用码入仓兼容');
 r=await call('POST','/api/activate',{code:'JH-OLD1-OLD2-OLD3',platform:'ios',deviceId:'dev-a'},false);
 ok(r.status===200&&r.j.platform==='ios','JH码激活三端平台字段');
 r=await call('POST','/api/activate',{code:lhYear,platform:'android',deviceId:'d1',email:'a@test.local'},false);ok(r.j.expiresAt,'直流激活到期起算');
 r=await call('POST','/api/activate',{code:pd365,platform:'desktop',deviceId:'pc1',email:'b@test.local'},false);ok(r.j.platform==='desktop','派对电脑端激活');
 r=await call('POST','/api/warehouse/take',{project:'party',days:7,count:3,channel:'闲鱼',nickname:'小明'});
 ok(r.j.codes.length===3&&r.j.items[0].note.includes('闲鱼'),'空仓自动补仓取码自动备注');
 r=await call('POST','/api/settings/auto-replenish',{enabled:false});
 r=await call('POST','/api/warehouse/take',{project:'party',days:7,count:99});ok(r.status===409,'关自动补仓库存不足拦截');
 await call('POST','/api/settings/auto-replenish',{enabled:true});
 // 换绑新规则：直流年付免费2次第3次扣15
 await call('POST','/api/support/rebind',{code:lhYear,newDeviceId:'d2'});
 await call('POST','/api/support/rebind',{code:lhYear,newDeviceId:'d3'});
 r=await call('POST','/api/support/rebind',{code:lhYear,newDeviceId:'d4'});ok(r.j.type==='deduct'&&r.j.deductDays===15,'直流年付超限扣15天真执行');
 // 补时补偿表
 r=await call('POST','/api/compensate/preview',{project:'party'});ok(r.j.affected>=2,'补时预览只扫派对');
 r=await call('POST','/api/compensate/execute',{project:'party',batchId:'b1'});
 const g365=r.j.grants.find(g=>g.tier==='365');ok(g365.coupons===5&&g365.gifts[0].days===30,'派对365补5券+30朋友码');
 ok(r.j.emailsQueued>=1,'有邮箱排邮件');
 r=await call('POST','/api/compensate/execute',{project:'party',batchId:'b1'});ok(r.status===409,'补时批次防重');
 r=await call('POST','/api/compensate/execute',{project:'linghu',batchId:'b2'});
 const gy=r.j.grants.find(g=>g.tier==='year');ok(gy.coupons===2&&gy.gifts[0].days===15,'直流年付派对15赠送+2券');
 r=await call('POST','/api/support/query',{code:pd365});ok(r.j.customer.coupons===5&&r.j.customer.gifts.length===1,'查码券余额朋友码状态');
 r=await call('POST','/api/coupons/redeem',{code:pd365,count:5});ok(r.j.balance===0,'券核销归零账本同步');
 r=await call('POST','/api/upgrade/quote',{project:'party',from:365,to:0,remainingDays:364,coupons:5});
 ok(r.j.quote.pay===19.1,'计算器派对365升永久用5券实补19.1');
 // 异常黄红
 await call('POST','/api/anomaly/event',{code:pd365,type:'overLimit'});
 r=await call('POST','/api/anomaly/event',{code:pd365,type:'overLimit'});ok(r.j.level==='yellow','异常2次标黄');
 r=await call('POST','/api/anomaly/event',{code:pd365,type:'overLimit'});ok(r.j.level==='red','异常3次标红');
 r=await call('POST','/api/anomaly/scan',{});ok(r.j.scanned>0,'30分钟扫描手动触发');
 r=await call('GET','/api/bills');ok(r.j.count>=3&&r.j.total>0,'账单自动记账');
 r=await call('GET','/api/backup/export');ok(r.j.summary.customers>0&&r.j.summary.coupons>0,'备份全量导出');
 r=await call('GET','/api/emails');ok(r.j.queued>=0,'邮箱排期总览');
 r=await call('POST','/api/emails/process',{});ok(r.j.sent>=1,'邮箱队列处理');
 // 真上游售后同步：直流 unbind/revoke/renew(adminToken+customerId)，派对 unbind/revoke(x-admin-token+code)
 r=await call('POST','/api/support/query',{code:lhYear});
 const lhCustId=r.j.customer.upstreamCustomerId, lhExpBefore=Date.parse(r.j.customer.expiresAt);
 ok(!!lhCustId,'直流产码保存上游customerId');
 r=await call('POST','/api/support/unbind',{code:lhYear,deviceId:'d4'});
 let callRec=upstreamCalls[upstreamCalls.length-1];
 ok(r.j.upstream.synced===true&&callRec.url==='/api/admin/unbind'&&callRec.body.adminToken==='mock'&&callRec.body.customerId===lhCustId&&r.j.customer.devices.length===0,'直流unbind同步上游adminToken+customerId');
 r=await call('POST','/api/support/renew',{code:lhYear,days:30});
 callRec=upstreamCalls[upstreamCalls.length-1];
 ok(r.j.upstream.synced===true&&callRec.url==='/api/admin/renew'&&callRec.body.customerId===lhCustId&&callRec.body.days===30&&Math.abs(Date.parse(r.j.customer.expiresAt)-lhExpBefore-30*864e5)<5000,'直流renew同步上游并本地延30天');
 r=await call('POST','/api/support/unbind',{code:pd365,deviceId:'pc1'});
 callRec=upstreamCalls[upstreamCalls.length-1];
 ok(r.j.upstream.synced===true&&callRec.url==='/party-api/admin/unbind'&&callRec.adminHeader==='mock'&&callRec.body.code===pd365,'派对unbind同步x-admin-token+code');
 r=await call('POST','/api/support/revoke',{code:pd365,reason:'test'});
 callRec=upstreamCalls[upstreamCalls.length-1];
 ok(r.j.upstream.synced===true&&callRec.url==='/party-api/admin/revoke'&&callRec.body.code===pd365&&r.j.customer.revoked===true,'派对revoke同步上游');
 r=await call('POST','/api/support/revoke',{code:pd365,revoke:false});ok(r.j.customer.revoked===false,'派对解封同步恢复');
 // 上游失败如实报错、本地不动（不假成功）
 failNextAdmin=true;
 r=await call('POST','/api/support/revoke',{code:lhYear,reason:'should-fail'});
 ok(r.status===502&&r.j.error==='upstream_fail'&&r.j.upstreamStatus===500,'直流revoke上游500如实502');
 r=await call('POST','/api/support/query',{code:lhYear});ok(r.j.customer.revoked===false,'上游失败本地revoked未改');
 await call('POST','/api/activate',{code:pd365,platform:'desktop',deviceId:'pc2'},false);
 failNextAdmin=true;
 r=await call('POST','/api/support/unbind',{code:pd365,deviceId:'pc2'});
 ok(r.status===502&&r.j.error==='upstream_fail','派对unbind上游失败如实502');
 r=await call('POST','/api/support/query',{code:pd365});
 ok(r.j.customer.devices.includes('pc2'),'上游失败本地设备未解绑');
 const pdExpBefore=r.j.customer.expiresAt;
 r=await call('POST','/api/support/renew',{code:pd365,days:30});
 ok(r.status===501&&r.j.error==='upstream_renew_not_supported','派对renew无上游接口如实501');
 r=await call('POST','/api/support/query',{code:pd365});ok(r.j.customer.expiresAt===pdExpBefore,'派对renew失败本地到期未改');
 // 存量导入缺 customerId：报错且本地不动
 await call('POST','/api/warehouse/import',{project:'linghu',plan:'year',codes:['LH-IMPORT-0001-0002']});
 await call('POST','/api/activate',{code:'LH-IMPORT-0001-0002',platform:'ios',deviceId:'dx'},false);
 r=await call('POST','/api/support/unbind',{code:'LH-IMPORT-0001-0002',deviceId:'dx'});
 ok(r.status===503&&r.j.error==='upstream_customer_id_missing','直流缺customerId如实503');
 r=await call('POST','/api/support/query',{code:'LH-IMPORT-0001-0002'});
 ok(r.j.customer.devices.includes('dx'),'缺customerId本地设备未解绑');
 // 反馈代理：未登录401（主人鉴权门），登录后排序新到旧、剥离ua、只回id/text/contact/at
 r=await call('GET','/api/party/feedback',null,false);ok(r.status===401,'派对反馈未登录401');
 r=await call('GET','/api/feedback-center',null,false);ok(r.status===401,'反馈中心未登录401');
 r=await call('GET','/api/party/feedback');
 let fbCall=upstreamCalls[upstreamCalls.length-1];
 ok(r.status===200&&r.j.total===2&&fbCall.method==='GET'&&fbCall.url==='/party-api/admin/feedback'&&fbCall.adminHeader==='mock','派对反馈代理GET上游x-admin-token');
 ok(r.j.items.map(i=>i.id).join(',')==='pf-new,pf-old','派对反馈按at新到旧排序');
 ok(r.j.items.every(i=>!('ua'in i)&&Object.keys(i).sort().join(',')==='at,contact,id,text'),'派对反馈剥离ua只回id/text/contact/at');
 // 反馈中心：总汇总+按软件分类，直流真代理成功才connected:true，其余未接通明说
 r=await call('GET','/api/feedback-center');
 const cats=Object.fromEntries(r.j.categories.map(c=>[c.software,c]));
 ok(r.j.total===4&&cats.party.connected===true&&cats.party.count===2&&cats.party.name==='派对','反馈中心总汇总含派对2条');
 ok(cats.zhiliu.connected===true&&cats.zhiliu.count===2&&cats.zhiliu.items[0].id==='lf-new'&&cats.zhiliu.items[0].text==='直流新反馈'&&cats.zhiliu.items[0].at==='2026-12-29T09:00:00.000Z','直流反馈代理content/createdAt映射并排序');
 fbCall=upstreamCalls.find(c=>c.url.startsWith('/api/admin/feedback'));
 ok(!!fbCall&&fbCall.method==='GET'&&fbCall.url==='/api/admin/feedback?adminToken=mock','直流反馈代理GET上游adminToken参数');
 ok(['yingshi','zhumian'].every(k=>cats[k].connected===false&&cats[k].count===0&&cats[k].items.length===0&&/未接通/.test(cats[k].note))&&cats.chanmatai.connected===true&&cats.chanmatai.count===0,'影视/助眠未接通明说，产码台自有反馈已接通');
 ok(!('unread'in r.j),'上游无已读字段不回unread不冒充');
 // 直流上游ok:false（如实测令牌/部署待核）：connected:false+note，不假成功，派对不受影响
 failLinghuFeedback=true;
 r=await call('GET','/api/feedback-center');
 const cats2=Object.fromEntries(r.j.categories.map(c=>[c.software,c]));
 ok(cats2.zhiliu.connected===false&&cats2.zhiliu.count===0&&cats2.zhiliu.items.length===0&&cats2.zhiliu.note==='直流通道未接通','直流上游失败connected:false明说未接通');
 ok(r.j.total===2&&cats2.party.connected===true&&cats2.party.count===2,'直流失败总汇总只算已接通派对');
 failLinghuFeedback=false;
 // 派对无基址如实503、上游失败502，不假成功
 const partyBase=process.env.PARTY_API_BASE;process.env.PARTY_API_BASE='';
 r=await call('GET','/api/party/feedback');ok(r.status===503&&r.j.error==='upstream_not_configured','派对无基址如实503');
 process.env.PARTY_API_BASE=partyBase;failPartyFeedback=true;
 r=await call('GET','/api/party/feedback');ok(r.status===502&&r.j.error==='upstream_fail','派对上游失败如实502');
 failPartyFeedback=false;
 // iOS 契约：/code-issuer 前缀 + POST /api/auth/master 回 token + Bearer 鉴权 + POST /api/feedback 落库进反馈中心
 r=await call('POST','/code-issuer/api/auth/master',{code:'WRONG'},false);ok(r.status===401,'iOS万能码错401');
 r=await call('POST','/code-issuer/api/auth/master',{code:'MASTER-TEST'},false);
 ok(r.status===200&&typeof r.j.token==='string'&&r.j.token.includes('.'),'iOS万能码对回Bearer token');
 const bearer=r.j.token;
 const raw=async(m,p2,b2,tok)=>{const rr=await fetch(base+p2,{method:m,headers:{'Content-Type':'application/json',...(tok?{Authorization:'Bearer '+tok}:{})},body:b2?JSON.stringify(b2):undefined});return{status:rr.status,j:await rr.json().catch(()=>({}))};};
 r=await raw('GET','/code-issuer/api/feedback-center',null,bearer);ok(r.status===200,'iOS Bearer无cookie读反馈中心');
 r=await raw('GET','/api/feedback-center',null,'bad.token');ok(r.status===401,'坏Bearer401');
 r=await raw('POST','/code-issuer/api/feedback',{text:'产码台自有反馈测试',contact:'wx-test'},bearer);ok(r.status===200&&!!r.j.id,'iOS提交产码台反馈落库');
 r=await raw('GET','/api/feedback-center',null,bearer);
 const cm=r.j.categories.find(c=>c.software==='chanmatai');
 ok(cm.connected===true&&cm.count===1&&cm.items[0].text==='产码台自有反馈测试'&&cm.items[0].contact==='wx-test'&&r.j.total===5,'反馈中心chanmatai含自有反馈总汇总5');
 // V1.0.2 设备自动会话：签名对回token、签名错401、时间戳过期400
 const devTs=Date.now();const devSig=crypto.createHmac('sha256','app-secret-test').update('dev-test-1.'+devTs).digest('hex');
 r=await call('POST','/api/auth/device',{deviceId:'dev-test-1',ts:devTs,sig:'bad'},false);ok(r.status===401,'设备会话签名错401');
 r=await call('POST','/api/auth/device',{deviceId:'dev-test-1',ts:devTs-10*6e4,sig:devSig},false);ok(r.status===400,'设备会话时间戳过期400');
 r=await call('POST','/api/auth/device',{deviceId:'dev-test-1',ts:devTs,sig:devSig},false);
 ok(r.status===200&&typeof r.j.token==='string','设备自动会话签名对回token零输入');
 const devToken=r.j.token;
 // V1.0.2 全部码状态 + 存量回填导入幂等
 r=await raw('POST','/api/codes/import',{items:[
  {code:'JH-BACK-0001-AAAA',project:'party',days:0,note:'存量永久',activated:true,devices:2},
  {code:'JH-BACK-0002-BBBB',project:'party',days:7,note:'存量体验',activated:true,expiresAt:Date.now()-864e5},
  {code:'LH-BACK-0003-CCCC',project:'linghu',plan:'year',note:'存量年付'}]},devToken);
 ok(r.status===200&&r.j.imported===3,'存量码回填导入3张');
 r=await raw('POST','/api/codes/import',{items:[{code:'JH-BACK-0001-AAAA',project:'party',days:0}]},devToken);
 ok(r.j.imported===0&&r.j.updated===1,'存量回填幂等不重复');
 r=await raw('GET','/api/codes/status?refresh=1',null,devToken);
 const pg=r.j.groups.find(g=>g.project==='party'),lg=r.j.groups.find(g=>g.project==='linghu');
 ok(r.status===200&&r.j.refreshed===true&&!!r.j.checkedAt,'全部码状态刷新回checkedAt');
 ok(pg.counts.total>=3&&pg.items.some(i=>i.code.startsWith('JH-BA')&&i.status==='active'&&i.devices===2),'派对存量永久码已激活绑2台');
 ok(pg.items.some(i=>i.status==='expired'),'派对存量过期码标已过期');
 ok(lg.items.some(i=>i.source==='backfill'&&i.status==='unactivated'),'直流存量码未激活回填标记');
 ok(r.j.upstream.party===false&&/无单码查询/.test(r.j.upstream.partyNote),'派对上游无单码查询如实标注');
 ok(!JSON.stringify(r.j).includes('JH-BACK-0001-AAAA'),'状态接口码脱敏不回明文');
 console.log(`ALL PASS ${passed} assertions`);server.close();mock.close();process.exit(0);
})().catch(e=>{console.error('FAIL',e);process.exit(1);});
