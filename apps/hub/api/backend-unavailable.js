export default function handler(req, res) {
  res.statusCode = 503;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(req.method === "HEAD" ? undefined : JSON.stringify({
    code: "CAPTAIN_BACKEND_UNAVAILABLE",
    error: "خادم الكابتن غير متصل بهذه النسخة."
  }));
}
