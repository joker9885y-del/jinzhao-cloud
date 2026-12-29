// 灵狐派对 Worker：页面/PWA 文件走 jsDelivr，/party-api/* 走 KV 激活
// 绑定：KV namespace 绑定名 PARTY_KV；密钥 PARTY_ADMIN_TOKEN、PARTY_TOKEN_SECRET
// 成人题库存 KV 键 adult-content（JSON），不进公开仓、不进网页源码。
const UPSTREAM = "https://cdn.jsdelivr.net/gh/joker9885y-del/jinzhao-cloud@main/";
const FILES = {
  "/": ["ju-hui-you-xi.html", "text/html; charset=utf-8"],
  "/index.html": ["ju-hui-you-xi.html", "text/html; charset=utf-8"],
  "/manifest.webmanifest": ["party-manifest.webmanifest", "application/manifest+json; charset=utf-8"],
  "/sw.js": ["party-sw.js", "text/javascript; charset=utf-8"],
};
const enc = new TextEncoder();
async function sha(s) {
  const h = await crypto.subtle.digest("SHA-256", enc.encode(String(s)));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function b64url(buf) {
  return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function sign(env, payload) {
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey("raw", enc.encode(env.PARTY_TOKEN_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(body));
  return body + "." + b64url(sig);
}
async function verify(env, token) {
  if (!token || !env.PARTY_TOKEN_SECRET) return null;
  const [body, sig] = String(token).split(".");
  if (!body || !sig) return null;
  const key = await crypto.subtle.importKey("raw", enc.encode(env.PARTY_TOKEN_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const sigBytes = Uint8Array.from(atob(sig.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const ok = await crypto.subtle.verify("HMAC", key, sigBytes, enc.encode(body));
  if (!ok) return null;
  try { return JSON.parse(atob(body.replace(/-/g, "+").replace(/_/g, "/"))); } catch { return null; }
}
function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
function genCode() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const seg = () => Array.from({ length: 4 }, () => abc[Math.floor(Math.random() * abc.length)]).join("");
  return `JH-${seg()}-${seg()}-${seg()}`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path.startsWith("/party-api/")) {
      const kv = env.PARTY_KV;
      const cleanMode = (await kv.get("clean-mode")) === "1";
      if (path === "/party-api/config") return json({ cleanMode });
      if (path === "/party-api/healthz") return json({ ok: true, cleanMode });

      let body = {};
      if (request.method === "POST") { try { body = await request.json(); } catch {} }

      if (path === "/party-api/activate" && request.method === "POST") {
        if (body.ageConfirmed !== true) return json({ ok: false, error: "请先确认已满18岁" }, 400);
        const code = String(body.code || "").trim().toUpperCase();
        const deviceId = String(body.deviceId || "").trim();
        if (!code || deviceId.length < 8) return json({ ok: false, error: "激活码无效" }, 400);
        // 失败限流：同 IP 10 分钟 20 次（KV 计数，近似）
        const ip = request.headers.get("cf-connecting-ip") || "unknown";
        const failKey = "fail:" + ip;
        const fails = Number((await kv.get(failKey)) || 0);
        if (fails >= 20) return json({ ok: false, error: "尝试次数过多，请稍后再试" }, 429);
        const codeHash = await sha(code);
        const raw = await kv.get("code:" + codeHash);
        const rec = raw ? JSON.parse(raw) : null;
        const fail = async (msg, status = 403) => {
          await kv.put(failKey, String(fails + 1), { expirationTtl: 600 });
          return json({ ok: false, error: msg }, status);
        };
        if (!rec || rec.revoked) return fail("激活码无效");
        const devHash = await sha(deviceId);
        if (!Array.isArray(rec.deviceHashes)) rec.deviceHashes = rec.deviceHash ? [rec.deviceHash] : [];
        if (!rec.deviceHashes.includes(devHash)) {
          if (rec.deviceHashes.length < 3) {
            rec.deviceHashes.push(devHash);
          } else {
            // 三台已满：自动换绑每月限次，顶掉最早一台
            const limit = rec.days === 0 ? 3 : rec.days >= 365 ? 2 : rec.days >= 30 ? 1 : 0;
            const month = new Date().toISOString().slice(0, 7);
            if (!rec.rebind || rec.rebind.month !== month) rec.rebind = { month, count: 0 };
            if (rec.rebind.count >= limit) return fail("该激活码已绑定3台设备，本月换绑次数已用完");
            rec.rebind.count++; rec.deviceHashes.shift(); rec.deviceHashes.push(devHash);
          }
          rec.deviceHash = devHash;
          await kv.put("code:" + codeHash, JSON.stringify(rec));
        }
        if (!rec.activatedAt) {
          rec.activatedAt = Date.now();
          rec.expiresAt = rec.days > 0 ? Date.now() + rec.days * 86400000 : 0;
          await kv.put("code:" + codeHash, JSON.stringify(rec));
        }
        if (rec.expiresAt && rec.expiresAt <= Date.now()) return json({ ok: false, error: "激活已到期", expiresAt: rec.expiresAt }, 403);
        const email = String(body.email || "").trim().toLowerCase().slice(0, 120);
        if (email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && rec.email !== email) {
          rec.email = email;
          await kv.put("code:" + codeHash, JSON.stringify(rec));
        }
        const token = await sign(env, { c: codeHash, d: devHash, exp: rec.expiresAt || 0 });
        return json({ ok: true, token, expiresAt: rec.expiresAt || 0, cleanMode });
      }

      if (path === "/party-api/adult" && request.method === "POST") {
        if (cleanMode) return json({ ok: false, error: "clean", cleanMode: true }, 403);
        const p = await verify(env, body.token);
        if (!p) return json({ ok: false, error: "未激活" }, 403);
        const raw = await kv.get("code:" + p.c);
        const rec = raw ? JSON.parse(raw) : null;
        if (!rec || rec.revoked || !(Array.isArray(rec.deviceHashes) ? rec.deviceHashes.includes(p.d) : rec.deviceHash === p.d)) return json({ ok: false, error: "激活无效" }, 403);
        if (rec.expiresAt && rec.expiresAt <= Date.now()) return json({ ok: false, error: "激活已到期", expiresAt: rec.expiresAt }, 403);
        const lang = ["en", "th"].includes(body.lang) ? body.lang : "zh";
        const zhRaw = await kv.get("adult-content");
        let contentRaw = lang === "zh" ? null : await kv.get("adult-content-" + lang);
        if (!contentRaw) contentRaw = zhRaw;
        if (!contentRaw) return json({ ok: false, error: "内容未就绪" }, 500);
        const resp = { ok: true, expiresAt: rec.expiresAt || 0, lang, content: JSON.parse(contentRaw) };
        if (lang !== "zh" && zhRaw && contentRaw !== zhRaw) resp.contentZh = JSON.parse(zhRaw);
        return json(resp);
      }


      if (path === "/party-api/feedback" && request.method === "POST") {
        const text = String(body.text || "").trim().slice(0, 1000);
        if (!text) return json({ ok: false, error: "反馈内容不能为空" }, 400);
        const ip = request.headers.get("cf-connecting-ip") || "unknown";
        const rlKey = "fb:" + ip;
        const n = Number((await kv.get(rlKey)) || 0);
        if (n >= 10) return json({ ok: false, error: "提交太频繁，请稍后再试" }, 429);
        await kv.put(rlKey, String(n + 1), { expirationTtl: 3600 });
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        await kv.put("feedback:" + id, JSON.stringify({
          text, contact: String(body.contact || "").trim().slice(0, 100),
          at: Date.now(), ua: String(request.headers.get("user-agent") || "").slice(0, 120),
        }));
        return json({ ok: true, id });
      }

      if (path.startsWith("/party-api/admin/")) {
        if (!env.PARTY_ADMIN_TOKEN || request.headers.get("x-admin-token") !== env.PARTY_ADMIN_TOKEN)
          return json({ ok: false, error: "unauthorized" }, 401);
        if (path === "/party-api/admin/codes" && request.method === "POST") {
          const days = Number.isFinite(body.days) ? Math.max(0, Math.floor(body.days)) : 30;
          const count = Math.min(100, Math.max(1, Math.floor(body.count || 1)));
          const codes = [];
          for (let i = 0; i < count; i++) {
            const code = genCode();
            await kv.put("code:" + (await sha(code)), JSON.stringify({
              days, note: String(body.note || "").slice(0, 100), createdAt: Date.now(),
              deviceHash: null, activatedAt: 0, expiresAt: 0, revoked: false,
            }));
            codes.push(code);
          }
          return json({ ok: true, codes, days });
        }
        if (path === "/party-api/admin/content" && request.method === "POST") {
          const lang = ["en", "th", "zh"].includes(body.lang) ? body.lang : null;
          const c = body.content || {};
          const want = { punishSoft: 100, punishHot: 72, punishXhot: 60, truthAdult: 32, dareAdult: 32 };
          if (!lang) return json({ ok: false, error: "bad lang" }, 400);
          for (const k of Object.keys(want)) {
            if (!Array.isArray(c[k]) || c[k].length !== want[k] || c[k].some((x) => typeof x !== "string" || !x.trim()))
              return json({ ok: false, error: "bad content " + k }, 400);
          }
          const payload = JSON.stringify(c);
          if (payload.length > 300000) return json({ ok: false, error: "too large" }, 400);
          await kv.put(lang === "zh" ? "adult-content" : "adult-content-" + lang, payload);
          return json({ ok: true, lang, bytes: payload.length });
        }
        if (path === "/party-api/admin/clean" && request.method === "POST") {
          await kv.put("clean-mode", body.cleanMode === true ? "1" : "0");
          return json({ ok: true, cleanMode: body.cleanMode === true });
        }
        if ((path === "/party-api/admin/unbind" || path === "/party-api/admin/revoke") && request.method === "POST") {
          const codeHash = await sha(String(body.code || "").trim().toUpperCase());
          const raw = await kv.get("code:" + codeHash);
          if (!raw) return json({ ok: false, error: "码不存在" }, 404);
          const rec = JSON.parse(raw);
          if (path.endsWith("unbind")) { rec.deviceHash = null; rec.deviceHashes = []; } else rec.revoked = true;
          await kv.put("code:" + codeHash, JSON.stringify(rec));
          return json({ ok: true, expiresAt: rec.expiresAt || 0 });
        }
        if (path === "/party-api/admin/icon" && request.method === "POST") {
          const size = String(body.size || "");
          if ((size !== "192" && size !== "512") || !body.b64) return json({ ok: false, error: "bad icon" }, 400);
          await kv.put("icon-" + size, String(body.b64));
          return json({ ok: true, size });
        }

        if (path === "/party-api/admin/feedback" && request.method === "GET") {
          const list = await kv.list({ prefix: "feedback:" });
          const items = [];
          for (const k of list.keys.slice(-100)) {
            const raw = await kv.get(k.name);
            if (raw) items.push({ id: k.name.slice(9), ...JSON.parse(raw) });
          }
          items.sort((a, b) => b.at - a.at);
          return json({ ok: true, total: list.keys.length, items });
        }
        if (path === "/party-api/admin/find" && request.method === "POST") {
          const email = String(body.email || "").trim().toLowerCase();
          const list = await kv.list({ prefix: "code:" });
          const hits = [];
          for (const k of list.keys) {
            const raw = await kv.get(k.name);
            if (!raw) continue;
            const rec = JSON.parse(raw);
            if (rec.email === email) hits.push({ days: rec.days, note: rec.note, activatedAt: rec.activatedAt, expiresAt: rec.expiresAt, devices: (rec.deviceHashes || []).length, revoked: !!rec.revoked });
          }
          return json({ ok: true, email, hits });
        }
        if (path === "/party-api/admin/stats" && request.method === "GET") {
          const list = await kv.list({ prefix: "code:" });
          return json({ ok: true, cleanMode, total: list.keys.length });
        }
      }
      return json({ ok: false, error: "not found" }, 404);
    }

    if (path === "/icon-192.png" || path === "/icon-512.png") {
      const b64 = await env.PARTY_KV.get("icon-" + path.slice(6, 9));
      if (!b64) return new Response("not found", { status: 404 });
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      return new Response(bin, { headers: { "content-type": "image/png", "cache-control": "public, max-age=86400" } });
    }
    const file = FILES[path];
    if (!file) return new Response("not found", { status: 404 });
    const res = await fetch(UPSTREAM + file[0], { cf: { cacheTtl: 300 } });
    if (!res.ok) return new Response("upstream error", { status: 502 });
    return new Response(res.body, {
      headers: { "content-type": file[1], "cache-control": path === "/sw.js" ? "no-cache" : "public, max-age=300" },
    });
  },
};
