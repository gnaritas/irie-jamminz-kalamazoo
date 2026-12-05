const http = require("http");
const fs = require("fs");
const path = require("path");

const SITE = "Irie Jamminz Caribbean Kitchen & Market";
const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, "public");
const BREVO_API = "https://api.brevo.com/v3/smtp/email";
const MAIL = {
  key: process.env.BREVO_API_KEY || "",
  sender: { email: "jarvis+websites@onsmalltalk.com", name: "Websites desk" },
  to: [{ email: "jarvis+websites@onsmalltalk.com", name: "Websites desk" }],
};
const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml",
  ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml; charset=utf-8",
  ".woff": "font/woff", ".woff2": "font/woff2",
};

function send(res, code, type, body, extra) {
  res.writeHead(code, Object.assign({ "Content-Type": type, "Content-Length": Buffer.byteLength(body) }, extra || {}));
  res.end(body);
}
function readBody(req, cap) {
  return new Promise((resolve, reject) => {
    let b = "";
    req.on("data", (c) => { b += c; if (b.length > (cap || 20000)) { reject(new Error("too large")); req.destroy(); } });
    req.on("end", () => resolve(b));
    req.on("error", reject);
  });
}
function serve404(res) {
  fs.readFile(path.join(ROOT, "404.html"), (e, d) => send(res, 404, "text/html; charset=utf-8", e ? "<h1>404</h1>" : d));
}
function serveStatic(res, urlPath) {
  let p = decodeURIComponent(urlPath.split("?")[0]);
  if (p === "/") p = "/index.html";
  const full = path.normalize(path.join(ROOT, p));
  if (!full.startsWith(ROOT)) return serve404(res);
  fs.readFile(full, (e, d) => {
    if (e) {
      fs.readFile(full + ".html", (e2, d2) => {
        if (e2) return serve404(res);
        const ext = path.extname(full + ".html").toLowerCase();
        send(res, 200, TYPES[ext] || "application/octet-stream", d2, { "Cache-Control": "public, max-age=60" });
      });
      return;
    }
    const ext = path.extname(full).toLowerCase();
    let cache = "public, max-age=60";
    if ([".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".ico", ".woff", ".woff2"].includes(ext)) cache = "public, max-age=86400";
    else if ([".css", ".js"].includes(ext)) cache = "public, max-age=300";
    send(res, 200, TYPES[ext] || "application/octet-stream", d, { "Cache-Control": cache });
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader("x-robots-tag", "noindex, nofollow");
  const u = req.url || "/";
  const method = (req.method || "GET").toUpperCase();
  if (method === "GET" || method === "HEAD") {
    try {
      const url = new URL(u, "http://localhost");
      if (url.pathname === "/open") {
        console.log("OPEN " + SITE + " " + JSON.stringify({
          t: (new URLSearchParams((req.url || "").split("?")[1] || "")).get("t") || "none",
          ua: (req.headers["user-agent"] || "").slice(0, 60),
          ts: new Date().toISOString(),
        }));
        return fs.readFile(path.join(ROOT, "pixel.gif"), (e, d) => {
          if (e) return serve404(res);
          send(res, 200, "image/gif", d, { "Cache-Control": "no-store, no-cache, must-revalidate" });
        });
      }
      // utm click tracker
      const utm = new URLSearchParams((req.url || "").split("?")[1] || "");
      if (utm.get("utm_content") || utm.get("utm_source")) {
        console.log("CLICK " + SITE + " " + JSON.stringify({
          c: utm.get("utm_content") || "",
          path: url.pathname,
          ua: (req.headers["user-agent"] || "").slice(0, 60),
          ts: new Date().toISOString(),
        }));
      }
      if (url.pathname === "/healthz") return send(res, 200, "text/plain", "ok");
      return serveStatic(res, u);
    } catch (e) { return serve404(res); }
  }
  if (method === "POST" && u.split("?")[0] === "/contact") {
    let body;
    try { body = await readBody(req); } catch (e) { return send(res, 413, "text/plain", "too large"); }
    const params = new URLSearchParams(body);
    const get = (k) => (params.get(k) || "").trim().slice(0, 2000);
    const name = get("name"), phone = get("phone"), email = get("email"), message = get("message");
    console.log("CONTACT " + SITE + " " + JSON.stringify({ name, phone, email, message, t: "none" }));
    if (!name || !email || !message) return send(res, 400, "text/html; charset=utf-8", "<h1>Missing fields</h1><p><a href=\"/contact\">Back to contact</a></p>");
    if (!MAIL.key) return send(res, 500, "text/html; charset=utf-8", "<h1>Mail not configured</h1><p>Set BREVO_API_KEY.</p>");
    try {
      const r = await fetch(BREVO_API, {
        method: "POST",
        headers: { "api-key": MAIL.key, "Content-Type": "application/json" },
        body: JSON.stringify({
          sender: MAIL.sender, to: MAIL.to,
          subject: `[${SITE}] Contact form: ${name}`,
          htmlContent: `<h2>New contact form message</h2><p><b>Name:</b> ${name}</p><p><b>Phone:</b> ${phone || "(not provided)"}</p><p><b>Email:</b> ${email}</p><p><b>Message:</b></p><pre>${message.replace(/</g, "&lt;")}</pre>`,
          replyTo: { email, name },
        }),
      });
      if (!r.ok) throw new Error("brevo " + r.status);
      console.log("MAILSENT " + SITE + " " + JSON.stringify({ name, phone, email, t: "none" }));
      res.writeHead(303, { Location: "/thanks" }); return res.end();
    } catch (e) {
      console.log("MAILERR " + SITE + " " + JSON.stringify({ name, phone, email, error: String(e && e.message || e).slice(0, 200) }));
      return send(res, 502, "text/html; charset=utf-8", "<h1>Could not send</h1><p>Please try again, or call us directly.</p>");
    }
  }
  serve404(res);
});
server.listen(PORT, () => console.log(SITE + " listening on " + PORT));