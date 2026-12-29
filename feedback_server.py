#!/usr/bin/env python3
"""意见反馈接收服务：仅本机 127.0.0.1:8080，由 nginx /feedback 转发。
POST /feedback JSON {app,version,text,ts} -> 先追加 feedback.jsonl 落盘（不丢），
GET /feedback/list -> 只读列表（最新200条，时间/应用/版本/内容/状态，不含IP；
状态读同目录 feedback-status.json 的 {recv_ts: "已处理"} 映射，缺省未处理），
再异步转发到用户邮箱（SMTP 凭据只读服务端环境变量，绝不进 App）。
邮件失败写入 mail-queue.jsonl 待重试，不影响提交返回。
限长 16KB、text<=2000 字、单 IP 每分钟最多 5 条。
环境变量：FEEDBACK_SMTP_HOST/PORT/USER/PASS/FROM/TO，FEEDBACK_SMTP_SSL=1 用 SSL。
"""
import json, os, re, smtplib, ssl, threading, time
from urllib.parse import urlparse, parse_qs
from collections import defaultdict
from email.message import EmailMessage
from http.server import BaseHTTPRequestHandler, HTTPServer
try:
    from http.server import ThreadingHTTPServer
except ImportError:
    import socketserver
    class ThreadingHTTPServer(socketserver.ThreadingMixIn, HTTPServer):
        daemon_threads = True

OUT = os.environ.get("FEEDBACK_OUT", "/var/www/feedback/feedback.jsonl")
QUEUE = os.path.join(os.path.dirname(OUT), "mail-queue.jsonl")
hits = defaultdict(list)
_lock = threading.Lock()

def send_mail(rec):
    host = os.environ.get("FEEDBACK_SMTP_HOST", "")
    user = os.environ.get("FEEDBACK_SMTP_USER", "")
    pwd = os.environ.get("FEEDBACK_SMTP_PASS", "")
    to = os.environ.get("FEEDBACK_MAIL_TO", "")
    frm = os.environ.get("FEEDBACK_MAIL_FROM", user)
    if not (host and user and pwd and to):
        raise RuntimeError("smtp not configured")
    port = int(os.environ.get("FEEDBACK_SMTP_PORT", "465"))
    msg = EmailMessage()
    msg["Subject"] = f"[{rec['app'] or '助眠相声'}] 新意见反馈 v{rec['version']}"
    msg["From"] = frm
    msg["To"] = to
    msg.set_content(
        f"应用：{rec['app']}\n版本：{rec['version']}\n"
        f"时间：{time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(rec['recv_ts'] / 1000))}\n\n{rec['text']}\n")
    if os.environ.get("FEEDBACK_SMTP_SSL", "1") == "1":
        with smtplib.SMTP_SSL(host, port, timeout=20, context=ssl.create_default_context()) as s:
            s.login(user, pwd)
            s.send_message(msg)
    else:
        with smtplib.SMTP(host, port, timeout=20) as s:
            s.starttls(context=ssl.create_default_context())
            s.login(user, pwd)
            s.send_message(msg)

def forward_async(rec):
    def run():
        for delay in (0, 30, 120):
            if delay:
                time.sleep(delay)
            try:
                send_mail(rec)
                return
            except Exception:
                continue
        with _lock:
            os.makedirs(os.path.dirname(QUEUE), exist_ok=True)
            with open(QUEUE, "a", encoding="utf-8") as f:
                f.write(json.dumps(rec, ensure_ascii=False) + "\n")
    threading.Thread(target=run, daemon=True).start()

def mask(text):
    text = re.sub(r"[A-Za-z0-9.+-]+@[A-Za-z0-9-]+\.[A-Za-z0-9.]+", "***@***", text)
    text = re.sub(r"\d{17}[\dXx]", "******************", text)
    text = re.sub(r"1[3-9]\d{9}", lambda m: m.group(0)[:3] + "****" + m.group(0)[-4:], text)
    return text

APP_ALIAS={"无唱助眠相声":"助眠","助眠相声":"助眠","助眠":"助眠","影视":"影视","灵狐派对":"派对","派对":"派对","灵狐分流":"直流","灵狐直流":"直流","直流":"直流","分流":"直流","产码台":"产码台"}
def norm_app(a):
    a=str(a or "").strip()[:40]
    return APP_ALIAS.get(a,a or "助眠")

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path.split("?")[0] not in ("/feedback/list", "/feedback", "/feedback/counts"):
            return self._send(404)
        ip = self.headers.get("X-Real-IP", self.client_address[0])
        now = time.time()
        with _lock:
            hits["get:" + ip] = [t for t in hits["get:" + ip] if now - t < 60]
            limited = len(hits["get:" + ip]) >= 30
            if not limited:
                hits["get:" + ip].append(now)
        if limited:
            return self._send(429)
        items = []
        try:
            with open(OUT, encoding="utf-8") as f:
                for line in f:
                    try:
                        r = json.loads(line)
                    except Exception:
                        continue
                    _text = str(r.get("text", ""))
                    _app = norm_app(r.get("app", ""))
                    # Kit实测条不算客户反馈：过滤测试条
                    if _app == "test" or _text.strip().lower() in ("check",) or "deploy-check" in _text or "Kit反馈通道" in _text or "线上复验反馈测试" in _text or "统一版部署验证" in _text:
                        continue
                    items.append({"recv_ts": r.get("recv_ts", 0),
                                  "app": _app, "platform": str(r.get("platform",""))[:20], "version": r.get("version", ""),
                                  "text": mask(_text), "status": ""})
        except FileNotFoundError:
            pass
        try:
            with open(os.path.join(os.path.dirname(OUT), "feedback-status.json"), encoding="utf-8") as f:
                status_map = json.load(f)
            kept = []
            for it in items:
                s = str(status_map.get(str(it["recv_ts"]), ""))
                if s == "隐藏":
                    continue
                if s in ("处理中", "已处理"):
                    it["status"] = s
                kept.append(it)
            items = kept
        except Exception:
            pass
        items.sort(key=lambda x: x["recv_ts"], reverse=True)
        counts = {}
        for it in items:
            counts[it["app"]] = counts.get(it["app"], 0) + 1
        total = len(items)
        q = parse_qs(urlparse(self.path).query)
        want = norm_app(q.get("app", [""])[0]) if q.get("app") else ""
        if want:
            items = [it for it in items if it["app"] == want]
        items = items[:200]
        if self.path.split("?")[0] == "/feedback/counts":
            payload = {"ok": True, "total": total, "counts": counts}
        else:
            payload = {"ok": True, "total": total, "counts": counts, "count": len(items), "items": items}
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)
    def do_POST(self):
        if self.path == "/feedback/mark":
            token = os.environ.get("FEEDBACK_MARK_TOKEN", "")
            if token and self.headers.get("X-Feedback-Token", "") != token:
                return self._send(403)
            try:
                n = int(self.headers.get("Content-Length", 0))
                body = json.loads(self.rfile.read(n).decode("utf-8"))
                recv_ts = str(int(body.get("recv_ts")))
                status = "已处理" if body.get("done", True) else ""
                path = os.path.join(os.path.dirname(OUT), "feedback-status.json")
                with _lock:
                    try:
                        with open(path, encoding="utf-8") as f:
                            m = json.load(f)
                    except Exception:
                        m = {}
                    if status:
                        m[recv_ts] = status
                    else:
                        m.pop(recv_ts, None)
                    os.makedirs(os.path.dirname(OUT), exist_ok=True)
                    with open(path, "w", encoding="utf-8") as f:
                        json.dump(m, f, ensure_ascii=False)
                return self._send(200)
            except Exception:
                return self._send(400)
        if self.path != "/feedback":
            return self._send(404)
        ip = self.headers.get("X-Real-IP", self.client_address[0])
        now = time.time()
        with _lock:
            hits[ip] = [t for t in hits[ip] if now - t < 60]
            limited = len(hits[ip]) >= 5
        if limited:
            return self._send(429)
        try:
            n = int(self.headers.get("Content-Length", 0))
            if n <= 0 or n > 16384:
                return self._send(413)
            body = json.loads(self.rfile.read(n).decode("utf-8"))
            text = str(body.get("text", "")).strip()
            if not text or len(text) > 2000:
                return self._send(400)
            ext_id = str(body.get("ext_id", ""))[:80]
            ts = body.get("ts")
            recv_ts = int(ts) if isinstance(ts, (int, float)) and 0 < ts <= now * 1000 + 86400000 else int(now * 1000)
            rec = {"recv_ts": recv_ts, "ip": ip,
                   "app": norm_app(body.get("app", "")),
                   "platform": str(body.get("platform", ""))[:20],
                   "contact": str(body.get("contact", ""))[:60],
                   "version": str(body.get("version", ""))[:20],
                   "ext_id": ext_id,
                   "text": text}
            with _lock:
                if ext_id:
                    try:
                        with open(OUT, encoding="utf-8") as f:
                            for line in f:
                                try:
                                    if json.loads(line).get("ext_id") == ext_id:
                                        return self._send(200)
                                except Exception:
                                    continue
                    except FileNotFoundError:
                        pass
                os.makedirs(os.path.dirname(OUT), exist_ok=True)
                with open(OUT, "a", encoding="utf-8") as f:
                    f.write(json.dumps(rec, ensure_ascii=False) + "\n")
                hits[ip].append(now)
            forward_async(rec)
            self._send(200)
        except Exception:
            self._send(400)
    def _send(self, code):
        data = b'{"ok":true}' if code == 200 else b'{"ok":false}'
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 8080), H).serve_forever()
