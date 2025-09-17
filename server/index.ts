import "dotenv/config";
import express from "express";
import cors from "cors";
import { handleDemo } from "./routes/demo";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

export function createServer() {
  const app = express();

  // Middleware
  app.use(cors());
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  // Note: do NOT add multipart parser here; we forward raw body to upstream during proxy

  // Example API routes
  app.get("/api/ping", (_req, res) => {
    const ping = process.env.PING_MESSAGE ?? "ping";
    res.json({ message: ping });
  });

  app.get("/api/demo", handleDemo);

  // Proxy to Python backend to avoid browser CORS issues
  const PY_BASE = process.env.PY_BACKEND_BASE || "http://127.0.0.1:8000";

  app.post("/api/upload", (req, res) => {
    proxyRequest(`${PY_BASE}/upload`, req, res);
  });

  app.get("/api/stream/:jobId", (req, res) => {
    const target = `${PY_BASE}/stream/${encodeURIComponent(req.params.jobId)}`;
    proxyRequest(target, req, res, { sse: true });
  });

  // Proxy fetch for result files (SRT, reports). Only allow PY_BASE to avoid open proxy.
  app.get("/api/fetch", (req, res) => {
    const target = String(req.query.url || "");
    if (!target) return res.status(400).json({ message: "Missing url query parameter" });
    try {
      const t = new URL(target);
      const base = new URL(PY_BASE);
      const allowedHosts = new Set([base.hostname, "127.0.0.1", "localhost", "::1", "[::1]"]);
      const allowedPorts = new Set([base.port || (base.protocol === "https:" ? "443" : "8000")]);
      const isAllowed = allowedHosts.has(t.hostname) && allowedPorts.has(t.port || (t.protocol === "https:" ? "443" : "80"));
      if (!isAllowed) return res.status(403).json({ message: "Forbidden" });
      proxyRequest(target, req, res);
    } catch (e) {
      res.status(500).json({ message: "Proxy error", error: String(e) });
    }
  });

  return app;
}

function proxyRequest(
  targetUrl: string,
  clientReq: express.Request,
  clientRes: express.Response,
  opts?: { sse?: boolean },
) {
  try {
    const url = new URL(targetUrl);
    const isHttps = url.protocol === "https:";
    const reqFn = isHttps ? httpsRequest : httpRequest;

    const headers: Record<string, string | number | string[] | undefined> = {
      ...clientReq.headers,
      host: url.host,
    };
    // Remove hop-by-hop headers and those that can break proxying
    delete headers["content-length"]; // let node compute it if needed
    delete headers["connection"];

    if (opts?.sse) {
      clientRes.setHeader("Content-Type", "text/event-stream");
      clientRes.setHeader("Cache-Control", "no-cache");
      clientRes.setHeader("Connection", "keep-alive");
      headers["accept"] = "text/event-stream";
    }

    const upstreamReq = reqFn(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        method: clientReq.method,
        path: url.pathname + url.search,
        headers: headers as any,
      },
      (upstreamRes) => {
        // For non-SSE, forward status and headers
        if (!opts?.sse) {
          clientRes.status(upstreamRes.statusCode || 502);
          Object.entries(upstreamRes.headers).forEach(([k, v]) => {
            if (typeof v !== "undefined") clientRes.setHeader(k, v as any);
          });
        }
        upstreamRes.on("data", (chunk) => clientRes.write(chunk));
        upstreamRes.on("end", () => clientRes.end());
      },
    );

    upstreamReq.on("error", (err) => {
      if (!clientRes.headersSent) clientRes.status(502);
      clientRes.end(JSON.stringify({ message: "Upstream error", error: String(err) }));
    });

    // Pipe body (works for multipart/form-data without parsing)
    clientReq.on("data", (chunk) => upstreamReq.write(chunk));
    clientReq.on("end", () => upstreamReq.end());
  } catch (e) {
    if (!clientRes.headersSent) clientRes.status(500);
    clientRes.end(JSON.stringify({ message: "Proxy failure", error: String(e) }));
  }
}
