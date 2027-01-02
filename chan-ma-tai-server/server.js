'use strict';
/* 产码台正式服务端（合并版）Node>=18 标准库零依赖。
   合并 Bich 两件：产码转调上游 + 仓库/补时/售后/计算器/异常/备份，
   按 2026-12-28 定版更新。令牌只读环境变量，不回显、不部署由部署方注入。 */
const http=require('http'),https=require('https'),fs=require('fs'),path=require('path'),crypto=require('crypto'),{execFileSync}=require('child_process');
const PORT=+(process.env.PORT||3200), DATA_DIR=process.env.DATA_DIR||path.join(__dirname,'data');
const ADMIN_PASSWORD=process.env.ADMIN_PASSWORD||'', SESSION_SECRET=process.env.SESSION_SECRET||'';
const MASTER_HASH=(process.env.MASTER_ENTRY_CODE_HASH||'').toLowerCase(); // sha256 hex, 服务端只存哈希
const APP_SECRET=process.env.APP_SECRET||''; // iOS 设备自动会话签名密钥（App 内置可被提取，仅抬高滥用门槛，非强鉴权）
if(!ADMIN_PASSWORD&&!MASTER_HASH) {console.error('missing ADMIN_PASSWORD or MASTER_ENTRY_CODE_HASH');process.exit(1);}
if(SESSION_SECRET.length<16){console.error('SESSION_SECRET >=16 required');process.exit(1);}
fs.mkdirSync(DATA_DIR,{recursive:true});
const DB=path.join(DATA_DIR,'state.json');
let S={records:[],inventory:[],customers:[],coupons:[],giftCodes:[],emails:[],bills:[],logs:[],anomalies:[],batches:[],feedbacks:[],seq:0,settings:{autoReplenish:true}};
try{if(fs.existsSync(DB))S={...S,...JSON.parse(fs.readFileSync(DB,'utf8'))};}catch(e){console.error('state load fail');process.exit(1);}
let chain=Promise.resolve();
function save(){const t=DB+'.tmp';fs.writeFileSync(t,JSON.stringify(S));fs.renameSync(t,DB);}
function mutate(fn){const run=()=>{const r=fn();save();return r;};chain=chain.then(run,run);return chain;}
const now=()=>Date.now(), DAY=864e5, iso=t=>new Date(t).toISOString();
const uid=()=>crypto.randomBytes(8).toString('hex');
const sha=s=>crypto.createHash('sha256').update(String(s)).digest('hex');
function eq(a,b){const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&crypto.timingSafeEqual(x,y);}
function mask(c){c=String(c||'');return c.length>6?c.slice(0,5)+'****'+c.slice(-2):'****';}
function log(type,detail){S.logs.push({id:uid(),at:iso(now()),type,detail});if(S.logs.length>2000)S.logs=S.logs.slice(-2000);}
// 定版档位
const LINGHU={trial:{days:7,price:2.9,devices:1,label:'体验'},year:{days:365,price:29.9,devices:2,label:'年付'},lifetime:{days:0,price:59.9,devices:3,label:'永久'}};
const PARTY_PRICE={7:2.9,30:9.9,365:29.9,0:59.9};
const REBIND={ // 每月免费次数, 超出扣天(0=冷却), 冷却天
 linghu:{trial:{free:0},year:{free:2,deduct:15},lifetime:{free:3,cooldown:5}},
 party:{7:{free:0},30:{free:1,deduct:7},365:{free:2,deduct:15},0:{free:3,cooldown:5}}};
const COMP={ // 补时补偿表定版
 party:{7:{coupons:1},30:{coupons:2,gifts:[7]},365:{coupons:5,gifts:[30]},0:{gifts:[30,90]}},
 linghu:{trial:{extend:1},year:{coupons:2,gifts:[15]},lifetime:{gifts:[30,60]}}};
const ANOM={overLimit:{win:DAY,yellow:2,red:3},multiDevice:{win:DAY,yellow:2,red:3},configFetch:{win:36e5,yellow:30,red:60},activationFail:{win:DAY,yellow:5,red:10}};
const CH='ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function genCode(prefix){const g=n=>Array.from({length:n},()=>CH[crypto.randomInt(CH.length)]).join('');return `${prefix}-${g(4)}-${g(4)}-${g(4)}`;}
function tierOf(c){return c.project==='linghu'?c.plan:String(c.days);}
function priceOf(project,tier){return project==='linghu'?LINGHU[tier].price:(PARTY_PRICE[tier]??0);}
function findCustomer(code){return S.customers.find(c=>c.code===code)||null;}
function findGift(code){return S.giftCodes.find(g=>g.code===code)||null;}
function couponBalance(customerId){const t=now();return S.coupons.filter(c=>c.customerId===customerId&&c.status==='unused'&&c.expiresAt>t).length;}
function addCoupons(cust,n){for(let i=0;i<n;i++)S.coupons.push({id:uid(),customerId:cust.id,code:cust.code,value:1,status:'unused',issuedAt:now(),expiresAt:now()+90*DAY});}
function addGift(cust,days,kind){const g={id:uid(),code:genCode('PD'),customerId:cust.id,ownerCode:cust.code,kind,days,status:'unused',issuedAt:now(),activateBy:now()+Math.floor(days/2)*DAY,activatedAt:null,expiresAt:null,platform:null,deviceId:null};S.giftCodes.push(g);return g;}
function queueEmail(cust,subject,text){if(!cust.email)return null;const e={id:uid(),customerId:cust.id,to:cust.email,subject,text,status:'queued',at:now()};S.emails.push(e);return e;}
// 会话
function sign(p){return crypto.createHmac('sha256',SESSION_SECRET).update(p).digest('base64url');}
function makeToken(){const p=Buffer.from(JSON.stringify({exp:now()+8*36e5})).toString('base64url');return p+'.'+sign(p);}
function makeCookie(){return `issuer_session=${makeToken()}; HttpOnly; SameSite=Lax; Path=/${process.env.COOKIE_SECURE==='1'?'; Secure':''}`;}
function tokenOk(t){const[p,s]=String(t||'').split('.');if(!p||!eq(s||'',sign(p)))return false;try{return JSON.parse(Buffer.from(p,'base64url')).exp>now();}catch{return false;}}
function authed(req){const m=/(?:^|;\s*)issuer_session=([^;]+)/.exec(req.headers.cookie||'');if(m&&tokenOk(m[1]))return true;const a=/^Bearer\s+(.+)$/.exec(req.headers.authorization||'');return !!(a&&tokenOk(a[1]));}
const fails=new Map();
function send(res,code,obj,headers={}){const b=JSON.stringify(obj);res.writeHead(code,{'Content-Type':'application/json',...headers});res.end(b);}
function body(req){return new Promise((res,rej)=>{let d='',n=0;req.on('data',c=>{n+=c.length;if(n>1048576)rej(Object.assign(new Error('too large'),{code:413}));else d+=c;});req.on('end',()=>{try{res(d?JSON.parse(d):{});}catch{rej(Object.assign(new Error('bad json'),{code:400}));}});});}
// 上游对接：有基址真转调，无基址本地模式（仅开发/自测，响应标 local、synced:false，不假称已同步）
// 直流：POST {LINGHU_API_BASE}/api/admin/{codes,unbind,revoke,renew}，body 带 adminToken，售后以 customerId 定位
// 派对：POST {PARTY_API_BASE}/party-api/admin/{codes,unbind,revoke}，header x-admin-token，售后以 code 定位（派对无 renew 上游）
function upstreamConfig(project){
 return project==='linghu'
  ?{base:process.env.LINGHU_API_BASE||'',token:process.env.LINGHU_ADMIN_TOKEN||'',prefix:'/api/admin'}
  :{base:process.env.PARTY_API_BASE||'',token:process.env.PARTY_ADMIN_TOKEN||'',prefix:'/party-api/admin'};
}
function upstreamError(error,status,extra={}){return Object.assign(new Error(error),{upstreamError:error,httpStatus:status,...extra});}
async function upstreamPost(project,action,payload){
 const{base,token,prefix}=upstreamConfig(project);
 if(!base)return{local:true,synced:false};
 if(!token)throw upstreamError('upstream_not_configured',503,{action,project});
 const headers={'Content-Type':'application/json'};
 const body={...payload};
 if(project==='linghu')body.adminToken=token;else headers['x-admin-token']=token;
 let r;
 try{r=await fetch(base.replace(/\/+$/,'')+prefix+'/'+action,{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});}
 catch{throw upstreamError('upstream_fail',502,{action,project});}
 const j=await r.json().catch(()=>({}));
 if(!r.ok||j.ok===false)throw upstreamError('upstream_fail',502,{action,project,upstreamStatus:r.status});
 return{synced:true,upstreamStatus:r.status,data:j};
}
// 反馈代理：派对 GET {PARTY_API_BASE}/party-api/admin/feedback（header x-admin-token）
//          直流 GET {LINGHU_API_BASE}/api/admin/feedback?adminToken=（令牌只进上游请求，不回显/不记日志）
// 无基址/无令牌如实 503、上游失败 502，不假成功；统一回 id/text/contact/at（直流另带 images），按 at 新到旧，剥离 ua 等多余字段
const byAtDesc=(a,b)=>(Date.parse(b.at)||0)-(Date.parse(a.at)||0);
async function fetchFeedback(project){
 const{base,token,prefix}=upstreamConfig(project);
 if(!base||!token)throw upstreamError('upstream_not_configured',503,{action:'feedback',project});
 const root=base.replace(/\/+$/,'');
 const url=project==='linghu'?root+prefix+'/feedback?adminToken='+encodeURIComponent(token):root+prefix+'/feedback';
 let r;
 try{r=await fetch(url,{method:'GET',headers:project==='linghu'?{}:{'x-admin-token':token},signal:AbortSignal.timeout(10000)});}
 catch{throw upstreamError('upstream_fail',502,{action:'feedback',project});}
 const j=await r.json().catch(()=>({}));
 if(!r.ok||j.ok===false)throw upstreamError('upstream_fail',502,{action:'feedback',project,upstreamStatus:r.status});
 if(project==='party'){
  if(!Array.isArray(j.items))throw upstreamError('upstream_fail',502,{action:'feedback',project,upstreamStatus:r.status});
  // Kit测试条过滤（2027-01-02纪检驳回）：联系方式Kit/Kit实测，或已知测试文案，不当客户反馈
  const isKitTest=x=>{const t=String(x.text||'').trim(),c=String(x.contact||'').trim();return (/^(Kit|Kit实测)$/.test(c)&&/^(线上复验反馈测试|派对反馈中心同步已接通)$/.test(t))||/^Kit反馈通道/.test(t)||(t==='测试'&&(c===''||c==='未留'));};
  const items=j.items.map(x=>({id:x.id??null,text:x.text??'',contact:x.contact??'',at:x.at??null})).filter(x=>!isKitTest(x)).sort(byAtDesc);
  return{total:items.length,items};
 }
 if(!Array.isArray(j.feedback))throw upstreamError('upstream_fail',502,{action:'feedback',project,upstreamStatus:r.status});
 const items=j.feedback.map(x=>({id:x.id??null,text:x.content??'',contact:'',at:x.createdAt??null,images:Array.isArray(x.images)?x.images:[]})).sort(byAtDesc);
 return{total:Number.isFinite(j.total)?j.total:items.length,items};
}
async function upstreamIssue(project,tier,count,note){
 const{base}=upstreamConfig(project);
 if(!base){const p=project==='linghu'?'LH':'PD';return{codes:Array.from({length:count},()=>genCode(p)),local:true};}
 const payload=project==='linghu'?{count,plan:tier}:{days:+tier,count,note:note||''};
 const r=await upstreamPost(project,'codes',payload);
 const j=r.data;
 if(!Array.isArray(j.codes)||j.codes.length!==count)throw upstreamError('upstream_fail',502,{action:'codes',project});
 return{codes:j.codes,customerIds:Array.isArray(j.customerIds)?j.customerIds:null};
}
// 售后同步：先调上游、成功才改本地；上游失败抛错，调用方如实回 502/503 且本地不动
async function upstreamSupport(c,action,extra={}){
 const{base}=upstreamConfig(c.project);
 if(!base)return{local:true,synced:false};
 if(c.project==='linghu'){
  if(!c.upstreamCustomerId)throw upstreamError('upstream_customer_id_missing',503,{action,project:c.project});
  return upstreamPost('linghu',action,{customerId:c.upstreamCustomerId,...extra});
 }
 if(action==='renew')throw upstreamError('upstream_renew_not_supported',501,{action,project:c.project});
 return upstreamPost('party',action,{code:c.code,...extra});
}
function sendUpstreamError(res,e){
 if(e&&e.upstreamError)return send(res,e.httpStatus||502,{ok:false,error:e.upstreamError,action:e.action||null,project:e.project||null,...(e.upstreamStatus?{upstreamStatus:e.upstreamStatus}:{})});
 return send(res,502,{ok:false,error:'upstream_fail'});
}
function registerCodes(project,tier,codes,note,channel,customerIds){
 const rec={id:uid(),at:iso(now()),project,tier,count:codes.length,note:note||'',codes:codes.map(mask)};
 S.records.unshift(rec);
 codes.forEach((code,idx)=>{
  if(!S.inventory.find(i=>i.code===code))S.inventory.push({id:uid(),code,project,tier,status:'unissued',batch:rec.id,note:'',at:now()});
  const upstreamCustomerId=customerIds&&customerIds[idx]!=null?String(customerIds[idx]):null;
  const exist=findCustomer(code);
  if(!exist)S.customers.push({id:uid(),code,upstreamCustomerId,project,plan:project==='linghu'?tier:null,days:project==='party'?+tier:null,activated:false,revoked:false,expiresAt:null,pendingRenewDays:0,devices:[],platform:null,deviceId:null,email:'',nickname:'',rebindHistory:[],manualAllowRebind:false,anomaly:{level:'none',yellowCount:0,redAt:null,lastAt:null}});
  else if(upstreamCustomerId)exist.upstreamCustomerId=upstreamCustomerId;
 });
 return rec;
}
function publicCustomer(c){
 const gifts=S.giftCodes.filter(g=>g.customerId===c.id).map(g=>({code:mask(g.code),kind:g.kind,days:g.days,status:g.status,activateBy:iso(g.activateBy),expiresAt:g.expiresAt?iso(g.expiresAt):null}));
 const rule=(REBIND[c.project]||{})[tierOf(c)]||{free:0};
 const month=new Date(now()).toISOString().slice(0,7);
 const used=c.rebindHistory.filter(h=>h.at&&new Date(h.at).toISOString().slice(0,7)===month&&h.type!=='manual').length;
 return{code:mask(c.code),project:c.project,tier:tierOf(c),upstreamCustomerId:c.upstreamCustomerId||null,pendingRenewDays:c.pendingRenewDays||0,activated:c.activated,revoked:c.revoked,expiresAt:c.expiresAt?iso(c.expiresAt):null,
  platform:c.platform,deviceId:c.deviceId,devices:c.devices,deviceLimit:c.project==='linghu'?LINGHU[c.plan].devices:1,
  email:c.email||'',rebind:{freePerMonth:rule.free,usedThisMonth:used,remaining:Math.max(0,rule.free-used),deduct:rule.deduct||0,cooldown:rule.cooldown||0},
  coupons:couponBalance(c.id),gifts,anomaly:c.anomaly};
}
function decideRebind(c){
 if(c.manualAllowRebind)return{allow:true,type:'manual',deduct:0};
 const rule=(REBIND[c.project]||{})[tierOf(c)];if(!rule||rule.free===0)return{allow:false,reason:'no_rebind'};
 const month=new Date(now()).toISOString().slice(0,7);
 const used=c.rebindHistory.filter(h=>new Date(h.at).toISOString().slice(0,7)===month&&h.type!=='manual').length;
 if(used<rule.free)return{allow:true,type:'free',deduct:0};
 if(rule.deduct)return{allow:true,type:'deduct',deduct:rule.deduct};
 const last=[...c.rebindHistory].reverse().find(h=>h.type!=='manual');
 if(last&&now()-last.at<rule.cooldown*DAY)return{allow:false,reason:'cooldown',retryAt:iso(last.at+rule.cooldown*DAY)};
 return{allow:true,type:'cooldown_passed',deduct:0};
}
function quoteUpgrade(project,from,to,remainingDays=0,coupons=0){
 const r1=v=>Math.round(v*10)/10;let pay=null,gift=0;
 if(project==='linghu'){
  if(from==='trial'&&to==='year'){pay=27;gift=30;}else if(from==='trial'&&to==='lifetime')pay=57;
  else if(from==='year'&&to==='lifetime')pay=Math.max(0,r1(59.9-r1(29.9*remainingDays/365*1.2)));
  else if(from==='year'&&to==='year'){pay=29.9;gift=30;}
 }else{
  const P=PARTY_PRICE;
  if(+from===7&&+to===365){pay=27;gift=30;}
  else if(+from===365&&+to===0)pay=Math.max(0,r1(59.9-r1(29.9*remainingDays/365*1.2)));
  else if(P[from]!=null&&P[to]!=null&&+to!==0&&+from!==0)pay=Math.max(0,r1(P[to]-r1(P[from]*remainingDays/(+from))));
  else if(P[from]!=null&&+to===0)pay=Math.max(0,r1(59.9-P[from]));
 }
 if(pay==null)return null;
 const use=Math.min(coupons,Math.floor(pay));const totalDays=(+to===0||to==='lifetime')?null:remainingDays+(project==='linghu'?LINGHU[to].days:+to)+gift;
 return{project,from,to,pay:r1(pay-use),beforeCoupons:pay,couponsUsed:use,giftDays:gift,totalDays,newExpiresAt:totalDays?iso(now()+totalDays*DAY):null};
}
function runAnomalyScan(){
 let cleared=0,autoRevoked=0;
 for(const c of S.customers){
  const a=c.anomaly;if(!a)continue;
  if(a.level==='yellow'&&a.lastAt&&now()-a.lastAt>7*DAY){a.level='none';a.yellowCount=0;cleared++;}
  if(a.level==='red'&&a.redAt&&a.lastAt>a.redAt&&a.lastAt-a.redAt<=7*DAY&&!c.revoked){c.revoked=true;autoRevoked++;log('anomaly_auto_revoke',{code:mask(c.code)});}
 }
 return{cleared,autoRevoked,scanned:S.customers.length,at:iso(now())};
}
const scanTimer=setInterval(()=>mutate(()=>runAnomalyScan()).catch(()=>{}),30*60*1000);scanTimer.unref();

const routes={};
function route(m,p,fn){routes[m+' '+p]=fn;}
route('POST','/login',async(req,res,b)=>{
 const ip=req.socket.remoteAddress||'';const f=(fails.get(ip)||[]).filter(t=>now()-t<6e5);
 if(f.length>=10)return send(res,429,{ok:false,error:'rate_limited'});
 const okPw=ADMIN_PASSWORD&&b.password&&eq(b.password,ADMIN_PASSWORD);
 const okMaster=MASTER_HASH&&b.masterCode&&eq(sha(b.masterCode),MASTER_HASH);
 if(!okPw&&!okMaster){f.push(now());fails.set(ip,f);return send(res,401,{ok:false,error:'bad_credentials'});}
 fails.delete(ip);send(res,200,{ok:true,via:okMaster?'master':'password'},{'Set-Cookie':makeCookie()});
});
// iOS 契约：POST /api/auth/master {code} -> {ok,token}，后续 Authorization: Bearer <token>（8h，与 cookie 同签名）
route('POST','/api/auth/master',async(req,res,b)=>{
 const ip=req.socket.remoteAddress||'';const f=(fails.get(ip)||[]).filter(t=>now()-t<6e5);
 if(f.length>=10)return send(res,429,{ok:false,error:'rate_limited'});
 if(!MASTER_HASH)return send(res,503,{ok:false,error:'master_not_configured'});
 if(!b.code||!eq(sha(b.code),MASTER_HASH)){f.push(now());fails.set(ip,f);return send(res,401,{ok:false,error:'bad_credentials'});}
 fails.delete(ip);send(res,200,{ok:true,token:makeToken()});
});
route('POST','/api/auth/login',async(req,res,b)=>{
 const ip=req.socket.remoteAddress||'';const f=(fails.get(ip)||[]).filter(t=>now()-t<6e5);
 if(f.length>=10)return send(res,429,{ok:false,error:'rate_limited'});
 if(!ADMIN_PASSWORD)return send(res,503,{ok:false,error:'password_not_configured'});
 if(!b.password||!eq(b.password,ADMIN_PASSWORD)){f.push(now());fails.set(ip,f);return send(res,401,{ok:false,error:'bad_credentials'});}
 fails.delete(ip);send(res,200,{ok:true,token:makeToken()});
});
// iOS 打开直接用：设备自动会话。App 以内置密钥对 deviceId+时间戳做 HMAC 签名换 8h 令牌，用户零输入。
// 风险明说：内置密钥可从 IPA 提取，拿到的人可冒充 App 产码；靠限流+可轮换 APP_SECRET 兜底，不是强鉴权。
route('POST','/api/auth/device',async(req,res,b)=>{
 const ip=req.socket.remoteAddress||'';const f=(fails.get(ip)||[]).filter(t=>now()-t<6e5);
 if(f.length>=30)return send(res,429,{ok:false,error:'rate_limited'});
 if(!APP_SECRET)return send(res,503,{ok:false,error:'app_not_configured'});
 const deviceId=String(b.deviceId||'').slice(0,64),ts=+b.ts||0;
 if(!deviceId||Math.abs(now()-ts)>5*6e4)return send(res,400,{ok:false,error:'bad_device_request'});
 const expect=crypto.createHmac('sha256',APP_SECRET).update(deviceId+'.'+ts).digest('hex');
 if(!eq(String(b.sig||''),expect)){f.push(now());fails.set(ip,f);return send(res,401,{ok:false,error:'bad_signature'});}
 fails.delete(ip);send(res,200,{ok:true,token:makeToken()},{'Set-Cookie':makeCookie()});
});
route('POST','/logout',async(req,res)=>send(res,200,{ok:true},{'Set-Cookie':'issuer_session=; HttpOnly; Path=/; Max-Age=0'}));
const CURRENT_VERSION='1.1.8';
route('GET','/healthz',async(req,res)=>send(res,200,{ok:true,service:'chan-ma-tai-server',version:CURRENT_VERSION}));
const ipa105=async(req,res)=>{try{const buf=fs.readFileSync(__dirname+'/chan-ma-tai-v1.0.5.ipa');res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':buf.length});res.end(req.method==='HEAD'?undefined:buf);}catch{send(res,404,{ok:false,error:'not_found'});}};
route('GET','/chan-ma-tai-v1.0.5.ipa',ipa105);route('HEAD','/chan-ma-tai-v1.0.5.ipa',ipa105);
// 服务端自更新：Kit 以 APP_SECRET 对 'self-update.'+ts+'.'+url 做 HMAC 签名触发，用户不用再粘终端。
// 只认 jinzhao-cloud 固定路径的 jsDelivr 直链；下载后验 version 标记 + node --check，备份旧文件再覆盖，
// 失败不覆盖不退出。覆盖后 exit(1)：现行 unit 是 Restart=on-failure，exit(0) 拉不起来，exit(1) 两种 unit 都能拉起。
const SELF_UPDATE_RE=/^https:\/\/gcore\.jsdelivr\.net\/gh\/joker9885y-del\/jinzhao-cloud@[0-9a-f]{7,40}\/chan-ma-tai-server\/server\.js$/;
let selfUpdating=false;const selfUpdateSeen=new Map();
function verCmp(a,b){const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<3;i++){if(x[i]!==y[i])return x[i]-y[i];}return 0;}
function selfUpdateVersion(src){const m=/CURRENT_VERSION='([0-9]+\.[0-9]+\.[0-9]+)'/.exec(src)||/service:'chan-ma-tai-server',version:'([0-9]+\.[0-9]+\.[0-9]+)'/.exec(src);return m?m[1]:null;}
function downloadText(url){return new Promise((resolve,reject)=>{
 const rq=https.get(url,{timeout:30000},rs=>{if(rs.statusCode!==200){rs.resume();return reject(new Error('http_'+rs.statusCode));}
  const chunks=[];let n=0;rs.on('data',c=>{n+=c.length;if(n>2097152){rq.destroy();reject(new Error('too_large'));}else chunks.push(c);});
  rs.on('end',()=>resolve(Buffer.concat(chunks).toString('utf8')));});
 rq.on('timeout',()=>rq.destroy(new Error('timeout')));rq.on('error',reject);});}
route('POST','/api/admin/self-update',async(req,res,b)=>{
 const ip=(req.socket.remoteAddress||'')+'#su';const f=(fails.get(ip)||[]).filter(t=>now()-t<6e5);
 if(f.length>=10)return send(res,429,{ok:false,error:'rate_limited'});
 if(!APP_SECRET)return send(res,503,{ok:false,error:'app_not_configured'});
 const ts=+b.ts||0,url=String(b.url||''),wantSha=String(b.sha256||'').toLowerCase();
 if(Math.abs(now()-ts)>5*6e4)return send(res,400,{ok:false,error:'bad_timestamp'});
 const expect=crypto.createHmac('sha256',APP_SECRET).update('self-update.'+ts+'.'+url+'.'+wantSha).digest('hex');
 if(!eq(String(b.sig||''),expect)){f.push(now());fails.set(ip,f);return send(res,401,{ok:false,error:'bad_signature'});}
 if(!SELF_UPDATE_RE.test(url))return send(res,400,{ok:false,error:'bad_url'});
 if(!/^[0-9a-f]{64}$/.test(wantSha))return send(res,400,{ok:false,error:'bad_sha256'});
 if(selfUpdateSeen.has(expect))return send(res,409,{ok:false,error:'replay'});
 if(selfUpdating)return send(res,409,{ok:false,error:'update_in_progress'});
 selfUpdating=true;selfUpdateSeen.set(expect,now());
 let src;try{src=await downloadText(url);}catch(e){selfUpdating=false;return send(res,502,{ok:false,error:'download_fail',detail:String(e.message||e)});}
 if(sha(src)!==wantSha){selfUpdating=false;return send(res,422,{ok:false,error:'sha256_mismatch'});}
 const ver=selfUpdateVersion(src);
 if(!ver||verCmp(ver,CURRENT_VERSION)<=0){selfUpdating=false;return send(res,422,{ok:false,error:'bad_version_marker'});}
 const tmp=require('os').tmpdir()+'/chan-ma-tai-update-'+process.pid+'.js';
 try{fs.writeFileSync(tmp,src);execFileSync(process.execPath,['--check',tmp],{timeout:15000});}
 catch(e){try{fs.unlinkSync(tmp);}catch{}selfUpdating=false;return send(res,422,{ok:false,error:'syntax_check_fail',detail:String(e.message||e).slice(0,200)});}
 const bak=__filename+'.bak-'+new Date(now()).toISOString().replace(/[:.]/g,'-');
 try{try{fs.copyFileSync(__filename,bak);}catch{}fs.copyFileSync(tmp,__filename);fs.unlinkSync(tmp);}
 catch(e){try{fs.unlinkSync(tmp);}catch{}selfUpdating=false;return send(res,500,{ok:false,error:'install_fail',detail:String(e.message||e).slice(0,200)});}
 await mutate(()=>log('self_update',{to:ver,url})).catch(()=>{});
 send(res,200,{ok:true,version:ver,restarting:true});
 setTimeout(()=>process.exit(1),300); // 靠 systemd Restart 拉起新版
});

route('POST','/api/admin/publish-source',async(req,res,b)=>{
 if(!APP_SECRET)return send(res,503,{ok:false,error:'app_not_configured'});
 const ts=+b.ts||0,commit=String(b.commit||'');
 if(Math.abs(now()-ts)>5*6e4)return send(res,400,{ok:false,error:'bad_timestamp'});
 const expect=crypto.createHmac('sha256',APP_SECRET).update('publish-source.'+ts+'.'+commit).digest('hex');
 if(!eq(String(b.sig||''),expect))return send(res,401,{ok:false,error:'bad_signature'});
 if(!/^[0-9a-f]{7,40}$/.test(commit))return send(res,400,{ok:false,error:'bad_commit'});
 // gcore/cdn 对 >~1MB 的 .b64 返回 403，testingcf 镜像可下；逐个镜像回退
 const bases=['testingcf','gcore','cdn','fastly'].map(h=>'https://'+h+'.jsdelivr.net/gh/joker9885y-del/jinzhao-cloud@'+commit);
 async function dl(path){let last;for(const b of bases){try{return await downloadText(b+path);}catch(e){last=e;}}throw last;}
 try{
  const b64=await dl('/chan-ma-tai-v1.0.5.ipa.b64');
  const ver=await dl('/chanmatai-version.json');
  const srcTxt=await dl('/esign-source-v105.json');
  const ipa=Buffer.from(b64.trim(),'base64');
  const vj=JSON.parse(ver); if(ipa.length!==vj.size)return send(res,422,{ok:false,error:'size_mismatch',got:ipa.length,want:vj.size});
  const WEB='/var/www/audio';
  fs.writeFileSync(__dirname+'/chan-ma-tai-v1.0.5.ipa',ipa);try{fs.unlinkSync(WEB+'/chan-ma-tai-v1.0.4.ipa');}catch{}
  fs.writeFileSync(WEB+'/chanmatai-version.json',ver);
  const cur=JSON.parse(fs.readFileSync(WEB+'/jinzhao-esign-source.json','utf8'));
  const neu=JSON.parse(srcTxt);
  const e=neu.apps.find(a=>a.bundleIdentifier==='com.kit.chanmatai');
  cur.apps=cur.apps.filter(a=>a.bundleIdentifier!=='com.kit.chanmatai').concat([e]);
  fs.writeFileSync(WEB+'/jinzhao-esign-source.json',JSON.stringify(cur,null,2));
  return send(res,200,{ok:true,apps:cur.apps.map(a=>[a.name,a.version,a.size])});
 }catch(e){return send(res,500,{ok:false,error:'publish_fail',detail:String(e.message||e).slice(0,200)});}
});

// CI 构建产物上传/发布（一次性令牌，只存哈希；令牌在私有仓 CI 配置里，发布完轮换服务端版本即失效）
const BUILD_TOKEN_HASH='8cfeb8f6ca5fe45b4f2cd4cab278adfd0831353fea4811075f93704a58e3fe02';
const BUILD_FILES=new Set(['chan-ma-tai-v1.0.5.ipa','simulator-lock.png','simulator-page1.png','simulator-page2.png','simulator-page3.png','simulator-page4.png','simulator-page5.png','info.txt']);
function buildAuthed(req){const t=String(req.headers['x-build-token']||'');return now()<Date.parse('2027-01-04T00:00:00+08:00')&&t.length>=32&&eq(sha(t),BUILD_TOKEN_HASH);}
route('POST','/api/admin/build-upload',async(req,res,b)=>{
 if(!buildAuthed(req))return send(res,401,{ok:false,error:'bad_build_token'});
 const name=String(b.name||''),part=+b.part,total=+b.total;
 if(!BUILD_FILES.has(name)||!Number.isInteger(part)||!Number.isInteger(total)||part<0||total<1||total>20||part>=total)return send(res,400,{ok:false,error:'bad_part'});
 const data=Buffer.from(String(b.data||''),'base64');
 if(!data.length||data.length>900000)return send(res,400,{ok:false,error:'bad_data'});
 const dir='/var/www/audio/build-v105';fs.mkdirSync(dir,{recursive:true});
 fs.writeFileSync(dir+'/'+name+'.part'+part,data);
 return send(res,200,{ok:true,name,part,total,bytes:data.length});
});
route('POST','/api/admin/build-assemble',async(req,res,b)=>{
 if(!buildAuthed(req))return send(res,401,{ok:false,error:'bad_build_token'});
 const dir='/var/www/audio/build-v105';const out={};
 try{
  for(const name of BUILD_FILES){
   const parts=fs.readdirSync(dir).filter(f=>f.startsWith(name+'.part')).sort((a,b2)=>+a.split('.part')[1]-+b2.split('.part')[1]);
   if(!parts.length)continue;
   const buf=Buffer.concat(parts.map(p=>fs.readFileSync(dir+'/'+p)));
   if(name.endsWith('.ipa')&&!(buf[0]===0x50&&buf[1]===0x4b))throw new Error('bad_ipa_magic');
   if(name.endsWith('.png')&&!(buf[0]===0x89&&buf[1]===0x50))throw new Error('bad_png_magic');
   fs.writeFileSync(dir+'/'+name,buf);
   out[name]={size:buf.length,sha256:crypto.createHash('sha256').update(buf).digest('hex')};
   for(const p of parts)fs.unlinkSync(dir+'/'+p);
  }
 }catch(e){return send(res,500,{ok:false,error:'assemble_fail',detail:String(e.message||e).slice(0,200)});}
 return send(res,200,{ok:true,files:out});
});
route('POST','/api/admin/build-publish',async(req,res,b)=>{
 if(!buildAuthed(req))return send(res,401,{ok:false,error:'bad_build_token'});
 const version=String(b.version||''),size=+b.size,wantSha=String(b.sha256||'').toLowerCase();
 if(version!=='1.0.5'||!/^[0-9a-f]{64}$/.test(wantSha))return send(res,400,{ok:false,error:'bad_publish'});
 const WEB='/var/www/audio',staged=WEB+'/build-v105/chan-ma-tai-v1.0.5.ipa';
 try{
  const ipa=fs.readFileSync(staged);
  if(ipa.length!==size||crypto.createHash('sha256').update(ipa).digest('hex')!==wantSha)return send(res,422,{ok:false,error:'staged_mismatch',got:ipa.length});
  fs.writeFileSync(WEB+'/chan-ma-tai-v1.0.5.ipa',ipa);
  const cur=JSON.parse(fs.readFileSync(WEB+'/jinzhao-esign-source.json','utf8'));
  const old=cur.apps.find(a=>a.bundleIdentifier==='com.kit.chanmatai')||{};
  const entry={...old,name:'产码台（iOS版）',bundleIdentifier:'com.kit.chanmatai',developerName:'Kit',version,versionDate:String(b.versionDate||''),versionDescription:String(b.versionDescription||''),downloadURL:'http://39.97.44.244/chan-ma-tai-v1.0.5.ipa',localizedDescription:old.localizedDescription||'产码台',iconURL:old.iconURL||'',size};
  cur.apps=cur.apps.filter(a=>a.bundleIdentifier!=='com.kit.chanmatai').concat([entry]);
  fs.writeFileSync(WEB+'/jinzhao-esign-source.json',JSON.stringify(cur,null,2));
  fs.writeFileSync(WEB+'/chanmatai-version.json',JSON.stringify({version,build:6,size,notes:entry.versionDescription},null,2));
  try{fs.unlinkSync(WEB+'/chan-ma-tai-v1.0.4.ipa');}catch{}
  return send(res,200,{ok:true,apps:cur.apps.map(a=>[a.name,a.version,a.size])});
 }catch(e){return send(res,500,{ok:false,error:'publish_fail',detail:String(e.message||e).slice(0,200)});}
});

async function issueHandler(project,req,res,b){
 const tier=project==='linghu'?b.plan:String(b.days);
 if(project==='linghu'&&!LINGHU[tier])return send(res,400,{ok:false,error:'bad_plan'});
 if(project==='party'&&!(tier in PARTY_PRICE))return send(res,400,{ok:false,error:'bad_days'});
 const count=b.count;if(!Number.isInteger(count)||count<1||count>100)return send(res,400,{ok:false,error:'bad_count'});
 let up;try{up=await upstreamIssue(project,tier,count,b.note);}catch(e){return sendUpstreamError(res,e);}
 await mutate(()=>{registerCodes(project,tier,up.codes,b.note,b.channel,up.customerIds);log('issue',{project,tier,count});});
 send(res,200,{ok:true,project,tier,count,codes:up.codes,local:!!up.local});
}
route('POST','/api/issue/linghu',(q,s,b)=>issueHandler('linghu',q,s,b));
route('POST','/api/issue/party',(q,s,b)=>issueHandler('party',q,s,b));
route('GET','/api/records',async(req,res,b,url)=>{const t=url.searchParams.get('type')||'all';send(res,200,{ok:true,records:S.records.filter(r=>t==='all'||r.project===t)});});
route('DELETE','/api/records/:id',async(req,res,b,url,p)=>{const r=await mutate(()=>{const i=S.records.findIndex(x=>x.id===p.id);if(i<0)return false;S.records.splice(i,1);return true;});send(res,r?200:404,{ok:r});});

route('POST','/api/warehouse/import',async(req,res,b)=>{
 const tier=b.project==='linghu'?b.plan:String(b.days);if(!Array.isArray(b.codes))return send(res,400,{ok:false});
 // 存量直流码导入可带与 codes 平行的 customerIds，否则售后同步会因缺 customerId 如实报错
 const r=await mutate(()=>{const before=S.inventory.length;registerCodes(b.project,tier,b.codes,b.note,null,Array.isArray(b.customerIds)?b.customerIds:null);return{imported:S.inventory.length-before};});
 send(res,200,{ok:true,...r});
});
route('GET','/api/warehouse/stock',async(req,res)=>{
 const map={};for(const i of S.inventory){const k=i.project+'/'+i.tier;map[k]=map[k]||{project:i.project,tier:i.tier,remaining:0,issued:0,void:0,price:priceOf(i.project,i.tier),devices:i.project==='linghu'?LINGHU[i.tier].devices:1};if(i.status==='unissued')map[k].remaining++;else if(i.status==='issued')map[k].issued++;else map[k].void++;}
 send(res,200,{ok:true,stock:Object.values(map).map(s=>({...s,low:s.remaining<5})),autoReplenish:S.settings.autoReplenish});
});
route('POST','/api/settings/auto-replenish',async(req,res,b)=>{await mutate(()=>{S.settings.autoReplenish=!!b.enabled;});send(res,200,{ok:true,autoReplenish:S.settings.autoReplenish});});
route('POST','/api/warehouse/take',async(req,res,b)=>{
 const tier=b.project==='linghu'?b.plan:String(b.days);const count=b.count||1;
 if(!Number.isInteger(count)||count<1||count>100)return send(res,400,{ok:false,error:'bad_count'});
 const avail=()=>S.inventory.filter(i=>i.project===b.project&&i.tier===tier&&i.status==='unissued');
 if(avail().length<count){
  if(!S.settings.autoReplenish)return send(res,409,{ok:false,error:'out_of_stock',remaining:avail().length});
  let up;try{up=await upstreamIssue(b.project,tier,count-avail().length,'auto-replenish');}catch(e){return sendUpstreamError(res,e);}
  await mutate(()=>registerCodes(b.project,tier,up.codes,'auto-replenish',null,up.customerIds));
 }
 const taken=await mutate(()=>{
  const items=avail().slice(0,count);const out=[];
  for(const i of items){i.status='issued';i.issuedAt=now();S.seq++;
   const d=new Date(now());const stamp=`${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
   i.note=`${stamp} ${b.project==='linghu'?'直流':'派对'}${tier} #${String(S.seq).padStart(3,'0')}${b.channel?' '+b.channel:''}${b.nickname?' '+b.nickname:''}`;
   const cust=findCustomer(i.code);if(cust){if(b.email)cust.email=b.email;if(b.nickname)cust.nickname=b.nickname;}
   S.bills.push({id:uid(),at:now(),project:b.project,tier,price:priceOf(b.project,tier),channel:b.channel||'manual',code:mask(i.code)});
   out.push({code:i.code,note:i.note});}
  log('take',{project:b.project,tier,count:out.length});return out;});
 send(res,200,{ok:true,codes:taken.map(t=>t.code),items:taken});
});
route('POST','/api/warehouse/void',async(req,res,b)=>{
 const n=await mutate(()=>{let n=0;for(const i of S.inventory){if((b.code&&i.code===b.code)||(b.batch&&i.batch===b.batch)){if(i.status==='unissued'){i.status='void';n++;}}}log('void',{n});return n;});
 send(res,200,{ok:true,voided:n});
});
route('GET','/api/warehouse/list',async(req,res,b,url)=>{
 const project=url.searchParams.get('project'),status=url.searchParams.get('status');
 send(res,200,{ok:true,items:S.inventory.filter(i=>(!project||i.project===project)&&(!status||i.status===status)).map(i=>({id:i.id,code:mask(i.code),project:i.project,tier:i.tier,status:i.status,note:i.note}))});
});
// 激活：三端通用，记录平台/设备；PD/JH 前缀都认
route('POST','/api/activate',async(req,res,b)=>{
 const code=String(b.code||'').trim().toUpperCase();
 const r=await mutate(()=>{
  const g=findGift(code);
  if(g){if(g.status!=='unused')return{code:409,error:'gift_used'};if(now()>g.activateBy){g.status='expired';return{code:410,error:'gift_expired'};}
   g.status='activated';g.activatedAt=now();g.expiresAt=now()+g.days*DAY;g.platform=b.platform||null;g.deviceId=b.deviceId||null;
   return{code:200,body:{ok:true,kind:g.kind,days:g.days,expiresAt:iso(g.expiresAt),platform:g.platform}};}
  const c=findCustomer(code);if(!c)return{code:404,error:'not_found'};
  if(c.revoked)return{code:403,error:'revoked'};
  const limit=c.project==='linghu'?LINGHU[c.plan].devices:1;
  if(b.deviceId&&!c.devices.includes(b.deviceId)){
   if(c.activated&&c.devices.length>=limit)return{code:409,error:'device_limit',limit};
   c.devices.push(b.deviceId);}
  if(!c.activated){c.activated=true;c.activatedAt=now();const days=c.project==='linghu'?LINGHU[c.plan].days:c.days;c.expiresAt=days?now()+(days+(c.pendingRenewDays||0))*DAY:null;c.pendingRenewDays=0;}
  c.platform=b.platform||c.platform;c.deviceId=b.deviceId||c.deviceId;if(b.email)c.email=b.email;
  return{code:200,body:{ok:true,project:c.project,tier:tierOf(c),expiresAt:c.expiresAt?iso(c.expiresAt):null,platform:c.platform,devices:c.devices}};
 });
 send(res,r.code,r.body||{ok:false,error:r.error,...(r.limit?{limit:r.limit}:{})});
});
route('POST','/api/support/query',async(req,res,b)=>{
 const code=String(b.code||'').trim().toUpperCase();const c=findCustomer(code);const g=findGift(code);
 if(c)return send(res,200,{ok:true,customer:publicCustomer(c)});
 if(g)return send(res,200,{ok:true,gift:{code:mask(g.code),kind:g.kind,days:g.days,status:g.status,activateBy:iso(g.activateBy),expiresAt:g.expiresAt?iso(g.expiresAt):null,platform:g.platform}});
 const inv=S.inventory.find(i=>i.code===code);
 if(inv)return send(res,200,{ok:true,warehouse:{code:mask(inv.code),project:inv.project,tier:inv.tier,status:inv.status}});
 send(res,404,{ok:false,error:'not_found'});
});
route('POST','/api/support/unbind',async(req,res,b)=>{
 const c0=findCustomer(String(b.code||'').trim().toUpperCase());if(!c0)return send(res,404,{ok:false,error:'not_found'});
 let up;try{up=await upstreamSupport(c0,'unbind',b.deviceId?{deviceId:b.deviceId}:{});}catch(e){return sendUpstreamError(res,e);}
 const r=await mutate(()=>{const c=findCustomer(c0.code);if(!c)return null;
  c.devices=b.deviceId?c.devices.filter(d=>d!==b.deviceId):[];if(!c.devices.length)c.deviceId=null;log('unbind',{code:mask(c.code),synced:!!up.synced});return publicCustomer(c);});
 send(res,r?200:404,r?{ok:true,customer:r,upstream:{synced:!!up.synced,...(up.local?{local:true}:{})}}:{ok:false});
});
route('POST','/api/support/revoke',async(req,res,b)=>{
 const c0=findCustomer(String(b.code||'').trim().toUpperCase());if(!c0)return send(res,404,{ok:false,error:'not_found'});
 const revoke=b.revoke===false?false:true;
 let up;try{up=await upstreamSupport(c0,'revoke',{revoke,reason:b.reason||''});}catch(e){return sendUpstreamError(res,e);}
 const r=await mutate(()=>{const c=findCustomer(c0.code);if(!c)return null;c.revoked=revoke;c.revokeReason=b.reason||'';log(c.revoked?'revoke':'unrevoke',{code:mask(c.code),reason:b.reason||'',synced:!!up.synced});return publicCustomer(c);});
 send(res,r?200:404,r?{ok:true,customer:r,upstream:{synced:!!up.synced,...(up.local?{local:true}:{})}}:{ok:false});
});
// 续期/补时：直流同步 POST /api/admin/renew {adminToken,customerId,days,plan}；派对无上游 renew，有基址时如实 501 不假成功
route('POST','/api/support/renew',async(req,res,b)=>{
 const c0=findCustomer(String(b.code||'').trim().toUpperCase());if(!c0)return send(res,404,{ok:false,error:'not_found'});
 let days=b.days==null?null:+b.days;const plan=b.plan||null;
 if(plan&&c0.project==='linghu'&&!LINGHU[plan])return send(res,400,{ok:false,error:'bad_plan'});
 if(days==null&&plan&&c0.project==='linghu')days=LINGHU[plan].days;
 if(days==null||!Number.isInteger(days)||days<0||days>3650||(days===0&&plan!=='lifetime'))return send(res,400,{ok:false,error:'bad_days'});
 const extra={days};if(plan)extra.plan=plan;
 let up;try{up=await upstreamSupport(c0,'renew',extra);}catch(e){return sendUpstreamError(res,e);}
 const r=await mutate(()=>{const c=findCustomer(c0.code);if(!c)return null;
  if(plan&&c.project==='linghu')c.plan=plan;
  if(plan==='lifetime'||(c.activated&&!c.expiresAt))c.expiresAt=null;
  else if(c.activated)c.expiresAt=Math.max(c.expiresAt||0,now())+days*DAY;
  else c.pendingRenewDays=(c.pendingRenewDays||0)+days;
  log('renew',{code:mask(c.code),days,plan,synced:!!up.synced});return publicCustomer(c);});
 send(res,r?200:404,r?{ok:true,customer:r,upstream:{synced:!!up.synced,...(up.local?{local:true}:{})}}:{ok:false});
});
route('POST','/api/support/allow-rebind',async(req,res,b)=>{
 const r=await mutate(()=>{const c=findCustomer(String(b.code||'').toUpperCase());if(!c)return null;c.manualAllowRebind=true;log('allow_rebind',{code:mask(c.code),reason:b.reason||''});return publicCustomer(c);});
 send(res,r?200:404,r?{ok:true,customer:r}:{ok:false});
});
route('POST','/api/support/rebind',async(req,res,b)=>{
 const r=await mutate(()=>{const c=findCustomer(String(b.code||'').toUpperCase());if(!c)return{code:404};
  const d=decideRebind(c);if(!d.allow)return{code:409,error:d.reason,retryAt:d.retryAt||null};
  if(d.deduct&&c.expiresAt)c.expiresAt-=d.deduct*DAY;
  c.devices=b.newDeviceId?[b.newDeviceId]:[];c.deviceId=b.newDeviceId||null;c.platform=b.platform||c.platform;
  c.rebindHistory.push({at:now(),type:d.type,deductDays:d.deduct||0});if(d.type==='manual')c.manualAllowRebind=false;
  log('rebind',{code:mask(c.code),type:d.type,deduct:d.deduct||0});
  return{code:200,body:{ok:true,type:d.type,deductDays:d.deduct||0,customer:publicCustomer(c)}};});
 send(res,r.code,r.body||{ok:false,error:r.error,retryAt:r.retryAt});
});
route('GET','/api/support/logs',async(req,res)=>send(res,200,{ok:true,logs:S.logs.slice(-200).reverse()}));
// 补时补偿：算哪个扫哪个，只补已激活未过期未封
function compTargets(project){return S.customers.filter(c=>c.project===project&&c.activated&&!c.revoked&&(!c.expiresAt||c.expiresAt>now()));}
route('POST','/api/compensate/preview',async(req,res,b)=>{
 const t=compTargets(b.project);const byTier={};for(const c of t)byTier[tierOf(c)]=(byTier[tierOf(c)]||0)+1;
 const skipped=S.customers.filter(c=>c.project===b.project).length-t.length;
 send(res,200,{ok:true,project:b.project,affected:t.length,byTier,skipped,withEmail:t.filter(c=>c.email).length,withoutEmail:t.filter(c=>!c.email).length});
});
route('POST','/api/compensate/execute',async(req,res,b)=>{
 if(!b.batchId)return send(res,400,{ok:false,error:'batchId_required'});
 if(S.batches.find(x=>x.id===b.batchId))return send(res,409,{ok:false,error:'batch_already_executed'});
 const r=await mutate(()=>{
  const t=compTargets(b.project);const grants=[];let emails=0;
  for(const c of t){const rule=(COMP[b.project]||{})[tierOf(c)]||{};const item={code:mask(c.code),tier:tierOf(c),coupons:rule.coupons||0,gifts:[],extended:rule.extend||0,email:!!c.email};
   if(rule.extend&&c.expiresAt)c.expiresAt+=rule.extend*DAY;
   if(rule.coupons)addCoupons(c,rule.coupons);
   for(const d of rule.gifts||[]){const g=addGift(c,d,b.project==='linghu'?'party_gift':'friend');item.gifts.push({code:g.code,days:d,activateBy:iso(g.activateBy)});}
   const text=`补偿已到账：${item.coupons?item.coupons+'张折扣券（1元/张，90天内升级自动抵扣）；':''}${item.gifts.map(g=>g.days+'天码 '+g.code+' 请在'+g.activateBy.slice(0,10)+'前激活').join('；')}${item.extended?'体验卡延期'+item.extended+'天':''}`;
   if(queueEmail(c,'补偿通知',text))emails++;
   grants.push(item);}
  S.batches.push({id:b.batchId,project:b.project,at:now(),affected:t.length});
  log('compensate',{project:b.project,affected:t.length,emails});
  return{affected:t.length,emailsQueued:emails,withoutEmail:t.filter(c=>!c.email).length,grants};});
 send(res,200,{ok:true,...r});
});
route('POST','/api/upgrade/quote',async(req,res,b)=>{
 const q=quoteUpgrade(b.project||'linghu',b.from,b.to,b.remainingDays||0,b.coupons||0);
 send(res,q?200:400,q?{ok:true,quote:q}:{ok:false,error:'bad_quote'});
});
// 券账本
route('GET','/api/coupons/ledger',async(req,res,b,url)=>{
 const q=url.searchParams.get('q')||'';
 const rows=S.customers.filter(c=>!q||c.code.includes(q.toUpperCase())||(c.nickname||'').includes(q)).map(c=>({code:mask(c.code),nickname:c.nickname||'',balance:couponBalance(c.id),
  history:S.coupons.filter(x=>x.customerId===c.id).map(x=>({value:x.value,status:x.status,issuedAt:iso(x.issuedAt),expiresAt:iso(x.expiresAt)}))}));
 send(res,200,{ok:true,ledger:rows});
});
route('POST','/api/coupons/redeem',async(req,res,b)=>{
 const r=await mutate(()=>{const c=findCustomer(String(b.code||'').toUpperCase());if(!c)return null;let n=b.count||1,done=0;
  for(const x of S.coupons){if(done>=n)break;if(x.customerId===c.id&&x.status==='unused'&&x.expiresAt>now()){x.status='used';x.usedAt=now();done++;}}
  log('coupon_redeem',{code:mask(c.code),done});return{redeemed:done,balance:couponBalance(c.id)};});
 send(res,r?200:404,r?{ok:true,...r}:{ok:false});
});
// 异常：事件采集 + 黄红累计 + 扫描
route('POST','/api/anomaly/event',async(req,res,b)=>{
 if(!ANOM[b.type])return send(res,400,{ok:false,error:'bad_type'});
 const r=await mutate(()=>{const c=findCustomer(String(b.code||'').toUpperCase());if(!c)return null;
  S.anomalies.push({id:uid(),code:c.code,type:b.type,at:now()});
  const rule=ANOM[b.type];const count=S.anomalies.filter(a=>a.code===c.code&&a.type===b.type&&now()-a.at<=rule.win).length;
  const a=c.anomaly;a.lastAt=now();
  if(count>=rule.red){if(a.level!=='red'){a.level='red';a.redAt=now();}else if(now()-a.redAt<=7*DAY&&!c.revoked){c.revoked=true;log('anomaly_auto_revoke',{code:mask(c.code)});}}
  else if(count>=rule.yellow&&a.level==='none'){a.level='yellow';a.yellowCount=(a.yellowCount||0)+1;if(a.yellowCount>=3){a.level='red';a.redAt=now();}}
  log('anomaly',{code:mask(c.code),type:b.type,count,level:a.level});
  return{count,level:a.level,yellowCount:a.yellowCount,revoked:c.revoked};});
 send(res,r?200:404,r?{ok:true,...r}:{ok:false});
});
route('GET','/api/anomaly/list',async(req,res)=>send(res,200,{ok:true,list:S.customers.filter(c=>c.anomaly&&c.anomaly.level!=='none').map(c=>({code:mask(c.code),level:c.anomaly.level,yellowCount:c.anomaly.yellowCount,lastAt:c.anomaly.lastAt?iso(c.anomaly.lastAt):null,revoked:c.revoked,
 events:S.anomalies.filter(a=>a.code===c.code).slice(-20).map(a=>({type:a.type,at:iso(a.at)}))}))}));
route('POST','/api/anomaly/scan',async(req,res)=>{const r=await mutate(()=>runAnomalyScan());send(res,200,{ok:true,...r});});
// 邮箱排期（真发信由部署方接 SMTP，独立队列处理）
route('GET','/api/emails',async(req,res)=>send(res,200,{ok:true,emails:S.emails.slice(-200).reverse(),queued:S.emails.filter(e=>e.status==='queued').length,withoutEmail:S.customers.filter(c=>c.activated&&!c.email).length}));
route('POST','/api/emails/process',async(req,res)=>{
 const r=await mutate(()=>{let sent=0;for(const e of S.emails){if(e.status==='queued'){e.status=process.env.SMTP_HOST?'queued_smtp_pending':'sent_mock';e.sentAt=now();sent++;}}return{sent};});
 send(res,200,{ok:true,...r,note:process.env.SMTP_HOST?'SMTP已配置待发送器':'未配置SMTP，mock标记'});
});
route('GET','/api/bills',async(req,res)=>{
 const today=new Date(now()).toISOString().slice(0,10);const by={};let total=0,todayTotal=0;
 for(const x of S.bills){total+=x.price;if(new Date(x.at).toISOString().slice(0,10)===today)todayTotal+=x.price;const k=x.project+'/'+x.channel;by[k]=(by[k]||0)+x.price;}
 const r1=v=>Math.round(v*10)/10;send(res,200,{ok:true,total:r1(total),today:r1(todayTotal),byProjectChannel:Object.fromEntries(Object.entries(by).map(([k,v])=>[k,r1(v)])),count:S.bills.length});
});
// 统一反馈聚合口：GET {FEEDBACK_API_BASE}/feedback/list?app=影视|助眠|派对（默认 ECS 国内直连）
// 影视/助眠真通道走聚合口；派对上游失败时回退聚合口（派对提交已同步聚合口）。
async function fetchUnified(app){
 const base=(process.env.FEEDBACK_API_BASE||'http://39.97.44.244').replace(/\/+$/,'');
 let r;try{r=await fetch(base+'/feedback/list?app='+encodeURIComponent(app),{signal:AbortSignal.timeout(10000)});}
 catch{throw upstreamError('upstream_fail',502,{action:'feedback',project:app});}
 const j=await r.json().catch(()=>({}));
 if(!r.ok||j.ok===false||!Array.isArray(j.items))throw upstreamError('upstream_fail',502,{action:'feedback',project:app,upstreamStatus:r.status});
 const items=j.items.filter(x=>!/^deploy-check/.test(x.text||'')&&!/^(check|测试|线上复验反馈测试|派对反馈中心同步已接通)$/.test(String(x.text||'').trim())&&!/^Kit反馈通道/.test(String(x.text||'').trim())).map(x=>({id:x.recv_ts,text:x.text??'',contact:'',at:x.recv_ts?new Date(x.recv_ts).toISOString():null,status:x.status||'未处理',version:x.version||''})).sort(byAtDesc);
 return{total:items.length,items};
}
// 反馈中心：总汇总+按软件分类。派对/直流真代理上游，影视/助眠走统一聚合口（失败 connected:false 明说，不造假）。
// 上游无已读状态字段，故不回 unread（不拿 total 冒充未读）。
route('GET','/api/party/feedback',async(req,res)=>{
 let r;try{r=await fetchFeedback('party');}catch(e){return sendUpstreamError(res,e);}
 send(res,200,{ok:true,total:r.total,items:r.items});
});
route('GET','/api/feedback-center',async(req,res)=>{
 const live=async(software,name,project,failNote)=>{
  try{const r=await fetchFeedback(project);return{software,name,count:r.total,connected:true,items:r.items};}
  catch(e){return{software,name,count:0,connected:false,note:failNote,error:e.upstreamError||'upstream_fail',...(e.upstreamStatus?{upstreamStatus:e.upstreamStatus}:{}),items:[]};}
 };
 const liveUnified=async(software,name,app,failNote)=>{
  try{const r=await fetchUnified(app);return{software,name,count:r.total,connected:true,items:r.items};}
  catch(e){return{software,name,count:0,connected:false,note:failNote,error:e.upstreamError||'upstream_fail',items:[]};}
 };
 let partyCat=await live('party','派对','party','派对通道未接通');
 if(!partyCat.connected)partyCat=await liveUnified('party','派对','派对','派对通道未接通');
 const categories=[
  partyCat,
  await live('zhiliu','直流','linghu','直流通道未接通'),
  await liveUnified('yingshi','影视','影视','影视通道未接通'),
  await liveUnified('zhumian','助眠','助眠','助眠通道未接通'),
  {software:'chanmatai',name:'产码台',count:(S.feedbacks||[]).length,connected:true,items:[...(S.feedbacks||[])].sort(byAtDesc).map(x=>({id:x.id,text:x.text,contact:x.contact||'',at:x.at}))},
 ];
 send(res,200,{ok:true,total:categories.reduce((n,c)=>n+(c.connected?c.count:0),0),categories});
});
// iOS 产码台自有反馈提交：POST /api/feedback {text,contact}（Bearer/cookie 主人鉴权），落库后进反馈中心 chanmatai 分类
route('POST','/api/feedback',async(req,res,b)=>{
 const text=String(b.text||'').trim(),contact=String(b.contact||'').trim().slice(0,200);
 if(!text||text.length>2000)return send(res,400,{ok:false,error:'bad_text'});
 const item=await mutate(()=>{const x={id:uid(),text,contact,at:iso(now())};(S.feedbacks=S.feedbacks||[]).push(x);if(S.feedbacks.length>1000)S.feedbacks=S.feedbacks.slice(-1000);log('feedback_submit',{});return x;});
 send(res,200,{ok:true,id:item.id,at:item.at});
});
// 全部码状态：聚合本地客户/库存/赠送码，refresh=1 时直流拉上游客户列表、派对逐码调上游 query 核状态/绑台/到期。
function codeStatus(c,inv){
 if(c&&c.revoked)return'revoked';
 if(inv&&inv.status==='void')return'void';
 const exp=c?c.expiresAt:null;
 if(exp&&exp<=now())return'expired';
 if(c&&c.activated)return'active';
 return'unactivated';
}
function tierLabel(project,tier){
 if(project==='linghu')return (LINGHU[tier]?LINGHU[tier].label:tier);
 return +tier===0?'永久':tier+'天';
}
async function refreshLinghuUpstream(){
 const{base,token,prefix}=upstreamConfig('linghu');
 if(!base||!token)return false;
 try{
  const r=await fetch(base.replace(/\/+$/,'')+prefix+'/customers?adminToken='+encodeURIComponent(token),{signal:AbortSignal.timeout(10000)});
  const j=await r.json().catch(()=>({}));
  const list=Array.isArray(j.customers)?j.customers:(Array.isArray(j.items)?j.items:null);
  if(!r.ok||!list)return false;
  await mutate(()=>{
   for(const u of list){
    const c=S.customers.find(x=>x.project==='linghu'&&x.upstreamCustomerId&&String(x.upstreamCustomerId)===String(u.customerId??u.id??''));
    if(!c)continue;
    if(typeof u.activated==='boolean')c.activated=u.activated;
    if(typeof u.revoked==='boolean')c.revoked=u.revoked;
    const exp=u.expiresAt?(typeof u.expiresAt==='number'?u.expiresAt:Date.parse(u.expiresAt)):null;
    if(exp&&Number.isFinite(exp))c.expiresAt=exp;
    if(Array.isArray(u.devices))c.devices=u.devices.map(String);
    else if(Number.isInteger(u.deviceCount))c.upstreamDeviceCount=u.deviceCount;
    c.upstreamCheckedAt=now();
   }
  });
  return true;
 }catch{return false;}
}
async function refreshPartyUpstream(){
 const{base,token,prefix}=upstreamConfig('party');
 if(!base||!token)return false;
 const codes=[...new Set([...S.customers.filter(c=>c.project==='party').map(c=>c.code),
  ...S.inventory.filter(i=>i.project==='party').map(i=>i.code)])];
 let checked=0;
 for(let i=0;i<codes.length;i+=5){
  await Promise.all(codes.slice(i,i+5).map(async code=>{
   try{
    const r=await fetch(base.replace(/\/+$/,'')+prefix+'/query',{method:'POST',
     headers:{'Content-Type':'application/json','x-admin-token':token},
     body:JSON.stringify({code}),signal:AbortSignal.timeout(10000)});
    const j=await r.json().catch(()=>({}));
    if(!r.ok||j.ok!==true)return;
    await mutate(()=>{
     let c=S.customers.find(x=>x.project==='party'&&x.code===code);
     if(!c){const inv=S.inventory.find(x=>x.code===code);
      c={id:uid(),code,upstreamCustomerId:null,project:'party',plan:null,days:j.days??(inv?+inv.tier:null),
       activated:false,revoked:false,expiresAt:null,pendingRenewDays:0,devices:[],platform:null,deviceId:null,
       email:'',nickname:'',note:(inv&&inv.note)||'',source:'upstream'};S.customers.push(c);}
     c.activated=j.status==='active'||j.status==='expired';
     c.revoked=!!j.revoked;
     if(j.activatedAt)c.activatedAt=j.activatedAt;
     c.expiresAt=j.expiresAt||null;
     if(Number.isInteger(j.deviceCount))c.upstreamDeviceCount=j.deviceCount;
     c.upstreamCheckedAt=now();checked++;
    });
   }catch{}
  }));
 }
 return checked>0;
}
route('GET','/api/codes/status',async(req,res,b,url)=>{
 const refresh=url.searchParams.get('refresh')==='1';
 const linghuChecked=refresh?await refreshLinghuUpstream():false;
 const partyChecked=refresh?await refreshPartyUpstream():false;
 const items=[];
 const seen=new Set();
 for(const c of S.customers){
  seen.add(c.code);
  const inv=S.inventory.find(i=>i.code===c.code);
  items.push({code:mask(c.code),project:c.project,tier:tierOf(c),tierLabel:tierLabel(c.project,tierOf(c)),kind:'main',
   status:codeStatus(c,inv),issued:inv?inv.status:null,
   devices:Array.isArray(c.devices)&&c.devices.length?c.devices.length:(c.upstreamDeviceCount||0),
   deviceLimit:c.project==='linghu'?LINGHU[c.plan].devices:3,
   activatedAt:c.activatedAt?iso(c.activatedAt):null,expiresAt:c.expiresAt?iso(c.expiresAt):null,
   note:(inv&&inv.note)||c.nickname||c.note||'',source:c.source||'local',
   upstreamChecked:!!c.upstreamCheckedAt});
 }
 for(const inv of S.inventory){
  if(seen.has(inv.code))continue;
  items.push({code:mask(inv.code),project:inv.project,tier:inv.tier,tierLabel:tierLabel(inv.project,inv.tier),kind:'main',
   status:codeStatus(null,inv),issued:inv.status,devices:0,
   deviceLimit:inv.project==='linghu'?(LINGHU[inv.tier]?LINGHU[inv.tier].devices:1):3,
   activatedAt:null,expiresAt:null,note:inv.note||'',source:inv.source||'local',upstreamChecked:false});
 }
 for(const g of S.giftCodes){
  items.push({code:mask(g.code),project:'party',tier:String(g.days),tierLabel:g.days+'天赠送',kind:'gift',
   status:g.status==='activated'?(g.expiresAt&&g.expiresAt<=now()?'expired':'active'):(g.status==='expired'?'expired':'unactivated'),
   issued:'issued',devices:g.deviceId?1:0,deviceLimit:1,
   activatedAt:g.activatedAt?iso(g.activatedAt):null,expiresAt:g.expiresAt?iso(g.expiresAt):null,
   note:'赠送码',source:'local',upstreamChecked:false});
 }
 const groups=['linghu','party'].map(project=>{
  const list=items.filter(i=>i.project===project);
  const counts={total:list.length,unactivated:0,active:0,expired:0,revoked:0,void:0};
  for(const i of list)counts[i.status]=(counts[i.status]||0)+1;
  return{project,name:project==='linghu'?'直流':'派对',counts,items:list};
 });
 send(res,200,{ok:true,checkedAt:iso(now()),refreshed:refresh,
  upstream:{linghu:linghuChecked,party:partyChecked,...(partyChecked?{}:{partyNote:'派对上游未核到，状态为本地记录'})},
  total:items.length,groups});
});
// 存量码回填导入（真实码只进服务端数据，不进公开仓库）：幂等，已存在只补字段
route('POST','/api/codes/import',async(req,res,b)=>{
 if(!Array.isArray(b.items)||b.items.length>500)return send(res,400,{ok:false,error:'bad_items'});
 const r=await mutate(()=>{
  let imported=0,updated=0;
  for(const it of b.items){
   const code=String(it.code||'').trim().toUpperCase();if(!code)continue;
   const project=it.project==='linghu'?'linghu':'party';
   const tier=project==='linghu'?(it.plan||it.tier||'year'):String(it.days??it.tier??30);
   let c=findCustomer(code);
   if(!c){c={id:uid(),code,upstreamCustomerId:it.upstreamCustomerId?String(it.upstreamCustomerId):null,project,
     plan:project==='linghu'?tier:null,days:project==='party'?+tier:null,activated:false,revoked:false,expiresAt:null,
     pendingRenewDays:0,devices:[],platform:null,deviceId:null,email:'',nickname:'',note:'',source:'backfill',
     rebindHistory:[],manualAllowRebind:false,anomaly:{level:'none',yellowCount:0,redAt:null,lastAt:null}};
    S.customers.push(c);imported++;}else updated++;
   if(typeof it.activated==='boolean')c.activated=it.activated;
   if(typeof it.revoked==='boolean')c.revoked=it.revoked;
   if(it.activatedAt)c.activatedAt=typeof it.activatedAt==='number'?it.activatedAt:Date.parse(it.activatedAt);
   if(it.expiresAt)c.expiresAt=typeof it.expiresAt==='number'?it.expiresAt:Date.parse(it.expiresAt);
   if(Number.isInteger(it.devices))c.upstreamDeviceCount=it.devices;
   if(it.note)c.note=String(it.note).slice(0,200);
   if(it.nickname)c.nickname=String(it.nickname).slice(0,100);
   if(it.email)c.email=String(it.email).slice(0,200);
   if(!S.inventory.find(i=>i.code===code))
    S.inventory.push({id:uid(),code,project,tier,status:it.issued==='unissued'?'unissued':'issued',batch:'backfill',note:String(it.note||'存量回填').slice(0,200),at:now(),source:'backfill'});
  }
  log('codes_import',{imported,updated});
  return{imported,updated};
 });
 send(res,200,{ok:true,...r});
});
// 清理测试/存量码本地记录（主人鉴权）：按明文码或备注包含匹配，只删本地客户/库存/赠送记录，不动上游（上游已封/已解绑的照旧）
route('POST','/api/codes/purge',async(req,res,b)=>{
 const codesIn=Array.isArray(b.codes)?b.codes:null;
 const noteIn=typeof b.noteContains==='string'?b.noteContains.trim():'';const sourceIn=b.source==='local'?'local':'';
 if(codesIn&&codesIn.length>500)return send(res,400,{ok:false,error:'bad_purge_filter'});
 if(noteIn.length>100)return send(res,400,{ok:false,error:'bad_purge_filter'});
 const targets=new Set((codesIn||[]).map(c=>String(c||'').trim().toUpperCase()).filter(Boolean));
 if(!targets.size&&!noteIn&&!sourceIn)return send(res,400,{ok:false,error:'bad_purge_filter'}); // 空条件绝不全删
 const r=await mutate(()=>{
  if(noteIn){
   for(const c of S.customers)if(String(c.note||'').includes(noteIn)||String(c.nickname||'').includes(noteIn))targets.add(c.code);
   for(const i of S.inventory)if(String(i.note||'').includes(noteIn))targets.add(i.code);
  }
  if(sourceIn){for(const c of S.customers)if((c.source||'local')===sourceIn)targets.add(c.code);for(const i of S.inventory)if((i.source||'local')===sourceIn)targets.add(i.code);}
  const removed=new Set();let customers=0,inventory=0,giftCodes=0;
  S.customers=S.customers.filter(c=>{if(targets.has(c.code)){customers++;removed.add(c.code);return false;}return true;});
  S.inventory=S.inventory.filter(i=>{if(targets.has(i.code)){inventory++;removed.add(i.code);return false;}return true;});
  S.giftCodes=S.giftCodes.filter(g=>{if(targets.has(g.code)||targets.has(g.ownerCode)){giftCodes++;removed.add(g.code);return false;}return true;});
  log('codes_purge',{purged:removed.size,customers,inventory,giftCodes,byCodes:codesIn?codesIn.length:0,byNote:!!noteIn});
  return{purged:removed.size,customers,inventory,giftCodes};
 });
 send(res,200,{ok:true,...r});
});
route('GET','/api/backup/export',async(req,res)=>send(res,200,{ok:true,exportedAt:iso(now()),summary:{records:S.records.length,inventory:S.inventory.length,customers:S.customers.length,coupons:S.coupons.length,giftCodes:S.giftCodes.length,emails:S.emails.length,bills:S.bills.length,logs:S.logs.length},data:S}));
route('POST','/api/backup/import',async(req,res,b)=>{
 if(b.confirm!==true||!b.data)return send(res,400,{ok:false,error:'confirm_required'});
 await mutate(()=>{S={...S,...b.data};log('backup_import',{});});send(res,200,{ok:true});
});

const server=http.createServer(async(req,res)=>{
 const t0=now();const url=new URL(req.url,'http://x');if(url.pathname.startsWith('/code-issuer/'))url.pathname=url.pathname.slice('/code-issuer'.length);let key=req.method+' '+url.pathname;let params={};
 if(!routes[key]){const m=/^\/api\/records\/([^/]+)$/.exec(url.pathname);if(m&&req.method==='DELETE'){key='DELETE /api/records/:id';params={id:m[1]};}}
 const fn=routes[key];
 try{
  if(!fn)return send(res,404,{ok:false,error:'not_found'});
  if(url.pathname.startsWith('/api/')&&url.pathname!=='/api/activate'&&url.pathname!=='/api/admin/self-update'&&url.pathname!=='/api/admin/publish-source'&&!url.pathname.startsWith('/api/admin/build-')&&!url.pathname.startsWith('/api/auth/')&&!authed(req))return send(res,401,{ok:false,error:'unauthorized'}); // 激活为客户公开接口，其余主人鉴权
  const b=['POST','PUT','DELETE'].includes(req.method)?await body(req):{};
  await fn(req,res,b,url,params);
 }catch(e){send(res,e.code||500,{ok:false,error:e.code?'bad_request':'server_error'});}
 finally{console.log(req.method,url.pathname,res.statusCode,(now()-t0)+'ms');}
});
if(require.main===module)server.listen(PORT,()=>console.log('chan-ma-tai-server listening',PORT));
module.exports={server,decideRebind,quoteUpgrade,runAnomalyScan,COMP,REBIND,ANOM,SELF_UPDATE_RE,selfUpdateVersion};
