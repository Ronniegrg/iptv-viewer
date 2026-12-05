import express, { type Request, type Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";

const gunzipAsync = promisify(gunzip);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";
const DEFAULT_EPG_URL = "https://epg.kanya.io/us/guide.xml.gz";
const EPG_CACHE_TTL_MS = 30 * 60 * 1000;

interface EpgProgram {
  start: number;
  stop: number;
  title: string;
  desc: string;
}

interface EpgCacheEntry {
  fetchedAt: number;
  byChannel: Map<string, EpgProgram[]>;
}

const epgCache = new Map<string, EpgCacheEntry>();
const epgInFlight = new Map<string, Promise<EpgCacheEntry>>();

function isPrivateHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    lower === "localhost" ||
    lower === "::1" ||
    lower === "0.0.0.0" ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal")
  ) {
    return true;
  }
  const ipv4Match = lower.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }
  return false;
}

function validateTargetUrl(rawUrl: unknown): URL | null {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (isPrivateHostname(parsed.hostname)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function toProxyUrl(targetUrl: string, proxyOrigin = ""): string {
  return `${proxyOrigin}/api/stream-proxy?url=${encodeURIComponent(targetUrl)}`;
}

function getRequestProxyOrigin(req: Request): string {
  const originHeader = req.get("origin");
  const host = req.get("x-forwarded-host") || req.get("host");
  if (!host || !originHeader) return "";
  const rawProto = req.get("x-forwarded-proto") || req.protocol || "http";
  const proto = rawProto.split(",")[0].trim();
  const serverOrigin = `${proto}://${host.split(",")[0].trim()}`;
  return originHeader !== serverOrigin ? serverOrigin : "";
}

function rewriteM3u8(
  content: string,
  baseUrl: string,
  proxyOrigin = ""
): string {
  const lines = content.split(/\r?\n/);
  return lines
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;

      if (trimmed.startsWith("#")) {
        return line.replace(/URI="([^"]+)"/g, (_match, uri: string) => {
          try {
            const resolved = new URL(uri, baseUrl).href;
            return `URI="${toProxyUrl(resolved, proxyOrigin)}"`;
          } catch {
            return `URI="${uri}"`;
          }
        });
      }

      try {
        const resolved = new URL(trimmed, baseUrl).href;
        return toProxyUrl(resolved, proxyOrigin);
      } catch {
        return line;
      }
    })
    .join("\n");
}

function isM3u8Response(contentType: string, targetUrl: string): boolean {
  const lowerCt = contentType.toLowerCase();
  if (
    lowerCt.includes("mpegurl") ||
    lowerCt.includes("m3u8") ||
    lowerCt.includes("vnd.apple.mpegurl")
  ) {
    return true;
  }
  try {
    const pathname = new URL(targetUrl).pathname.toLowerCase();
    if (pathname.endsWith(".m3u8") || pathname.endsWith(".m3u")) {
      return true;
    }
  } catch {
    // ignore URL parse error
  }
  return false;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec: string) =>
      String.fromCharCode(Number(dec))
    );
}

function parseXmltvTimestamp(raw: string): number {
  const m = raw
    .trim()
    .match(
      /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\s*([+-])(\d{2})(\d{2}))?/
    );
  if (!m) return 0;
  const [, y, mo, d, h, mi, s, sign, oh, om] = m;
  let utcMs = Date.UTC(
    Number(y),
    Number(mo) - 1,
    Number(d),
    Number(h),
    Number(mi),
    Number(s)
  );
  if (sign && oh && om) {
    const offsetMins =
      (Number(oh) * 60 + Number(om)) * (sign === "+" ? 1 : -1);
    utcMs -= offsetMins * 60_000;
  }
  return utcMs;
}

function parseXmltvPrograms(xml: string): Map<string, EpgProgram[]> {
  const byChannel = new Map<string, EpgProgram[]>();
  const progRegex = /<programme\s+([^>]+)>([\s\S]*?)<\/programme>/g;
  const attrRegex = /(\w+)="([^"]*)"/g;
  const titleRegex = /<title[^>]*>([\s\S]*?)<\/title>/i;
  const descRegex = /<desc[^>]*>([\s\S]*?)<\/desc>/i;

  let match: RegExpExecArray | null;
  while ((match = progRegex.exec(xml)) !== null) {
    const attrsStr = match[1];
    const body = match[2];

    let startStr = "";
    let stopStr = "";
    let channelId = "";

    attrRegex.lastIndex = 0;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrRegex.exec(attrsStr)) !== null) {
      if (attrMatch[1] === "start") startStr = attrMatch[2];
      else if (attrMatch[1] === "stop") stopStr = attrMatch[2];
      else if (attrMatch[1] === "channel") channelId = attrMatch[2];
    }

    if (!channelId || !startStr || !stopStr) continue;

    const start = parseXmltvTimestamp(startStr);
    const stop = parseXmltvTimestamp(stopStr);
    if (!start || !stop) continue;

    const titleMatch = titleRegex.exec(body);
    const descMatch = descRegex.exec(body);
    const title = titleMatch ? decodeXmlEntities(titleMatch[1].trim()) : "";
    const desc = descMatch ? decodeXmlEntities(descMatch[1].trim()) : "";
    if (!title) continue;

    const key = channelId.toLowerCase();
    let list = byChannel.get(key);
    if (!list) {
      list = [];
      byChannel.set(key, list);
    }
    list.push({ start, stop, title, desc });
  }

  for (const [key, list] of byChannel.entries()) {
    list.sort((a, b) => a.start - b.start);
    const deduped: EpgProgram[] = [];
    const seen = new Set<string>();
    for (const item of list) {
      const sig = `${item.start}:${item.stop}:${item.title}`;
      if (!seen.has(sig)) {
        seen.add(sig);
        deduped.push(item);
      }
    }
    byChannel.set(key, deduped);
  }

  return byChannel;
}

async function getEpgIndex(epgUrl: string): Promise<EpgCacheEntry> {
  const cached = epgCache.get(epgUrl);
  if (cached && Date.now() - cached.fetchedAt < EPG_CACHE_TTL_MS) {
    return cached;
  }

  const existingPromise = epgInFlight.get(epgUrl);
  if (existingPromise) {
    return existingPromise;
  }

  const promise = (async () => {
    const res = await fetch(epgUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        Accept: "*/*",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(25000),
    });

    if (!res.ok) {
      throw new Error(`EPG upstream returned ${res.status}`);
    }

    const arrayBuffer = await res.arrayBuffer();
    const buf = Buffer.from(arrayBuffer);
    const isGzip =
      (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) ||
      epgUrl.toLowerCase().endsWith(".gz");
    const xmlBuf = isGzip ? await gunzipAsync(buf) : buf;
    const xml = xmlBuf.toString("utf-8");

    const entry: EpgCacheEntry = {
      fetchedAt: Date.now(),
      byChannel: parseXmltvPrograms(xml),
    };
    epgCache.set(epgUrl, entry);
    return entry;
  })();

  epgInFlight.set(epgUrl, promise);
  try {
    return await promise;
  } finally {
    epgInFlight.delete(epgUrl);
  }
}

async function startServer() {
  const app = express();

  app.use("/api", (req: Request, res: Response, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Range, Content-Type");
    res.setHeader("Access-Control-Expose-Headers", "*");
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ status: "ok" });
  });

  // Raw playlist fetch proxy (preserves original stream URLs, bypasses browser CORS)
  app.get("/api/playlist", async (req: Request, res: Response) => {
    const target = validateTargetUrl(req.query.url);
    if (!target) {
      res.status(400).json({ error: "Invalid or disallowed playlist URL" });
      return;
    }

    try {
      const upstream = await fetch(target.href, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
          Accept: "*/*",
        },
        redirect: "follow",
        signal: AbortSignal.timeout(15000),
      });

      const finalParsed = validateTargetUrl(upstream.url || target.href);
      if (!finalParsed) {
        res.status(403).json({ error: "Disallowed redirect target" });
        return;
      }

      if (!upstream.ok) {
        res
          .status(upstream.status)
          .json({ error: `Upstream returned ${upstream.status}` });
        return;
      }

      const text = await upstream.text();
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.send(text);
    } catch {
      res.status(502).json({ error: "Failed to fetch playlist" });
    }
  });

  // Cached server-side XMLTV EPG lookup
  app.get("/api/epg", async (req: Request, res: Response) => {
    const tvgId =
      typeof req.query.tvgId === "string" ? req.query.tvgId.trim() : "";
    if (!tvgId) {
      res.json({ current: null, next: null, upcoming: [] });
      return;
    }

    const requestedEpgUrl =
      typeof req.query.epgUrl === "string" && req.query.epgUrl.trim()
        ? req.query.epgUrl.trim()
        : DEFAULT_EPG_URL;

    const validatedEpgUrl = validateTargetUrl(requestedEpgUrl);
    if (!validatedEpgUrl) {
      res.status(400).json({ error: "Invalid EPG URL" });
      return;
    }

    try {
      const index = await getEpgIndex(validatedEpgUrl.href);
      const list = index.byChannel.get(tvgId.toLowerCase()) || [];
      const now = Date.now();

      let current: EpgProgram | null = null;
      let next: EpgProgram | null = null;
      const upcoming: EpgProgram[] = [];

      for (let i = 0; i < list.length; i++) {
        const prog = list[i];
        if (now >= prog.start && now < prog.stop) {
          current = prog;
          next = list[i + 1] || null;
          for (let k = i + 1; k < Math.min(i + 5, list.length); k++) {
            upcoming.push(list[k]);
          }
          break;
        }
        if (now < prog.start) {
          if (!next) next = prog;
          upcoming.push(prog);
          if (upcoming.length >= 4) break;
        }
      }

      res.json({ current, next, upcoming });
    } catch {
      res.status(502).json({ error: "Program guide unavailable" });
    }
  });

  app.options("/api/stream-proxy", (_req: Request, res: Response) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Range, Content-Type");
    res.status(204).end();
  });

  app.get("/api/stream-proxy", async (req: Request, res: Response) => {
    const target = validateTargetUrl(req.query.url);
    if (!target) {
      res.status(400).json({ error: "Invalid or disallowed stream URL" });
      return;
    }

    const abortController = new AbortController();
    const timeoutMs = 20000;
    const timeoutId = setTimeout(() => abortController.abort(), timeoutMs);

    req.on("close", () => {
      abortController.abort();
    });

    try {
      const headers: Record<string, string> = {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
        Accept: "*/*",
      };
      if (typeof req.headers.range === "string") {
        headers["Range"] = req.headers.range;
      }

      const upstream = await fetch(target.href, {
        method: "GET",
        headers,
        redirect: "follow",
        signal: abortController.signal,
      });

      clearTimeout(timeoutId);

      const finalParsed = validateTargetUrl(upstream.url || target.href);
      if (!finalParsed) {
        res.status(403).json({ error: "Disallowed redirect target" });
        return;
      }

      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Expose-Headers", "*");

      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).json({
          error: `Upstream returned ${upstream.status}`,
        });
        return;
      }

      const contentType = upstream.headers.get("content-type") || "";
      const finalUrl = upstream.url || target.href;

      if (isM3u8Response(contentType, finalUrl)) {
        const text = await upstream.text();
        const proxyOrigin = getRequestProxyOrigin(req);
        const rewritten = rewriteM3u8(text, finalUrl, proxyOrigin);
        res.status(200);
        res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
        res.setHeader("Cache-Control", "no-cache");
        res.send(rewritten);
        return;
      }

      res.status(upstream.status);
      if (contentType) {
        res.setHeader("Content-Type", contentType);
      }
      const passthroughHeaders = [
        "content-length",
        "content-range",
        "accept-ranges",
        "cache-control",
      ];
      for (const h of passthroughHeaders) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }

      if (!upstream.body) {
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(
        upstream.body as Parameters<typeof Readable.fromWeb>[0]
      );
      await pipeline(nodeStream, res);
    } catch (err: unknown) {
      clearTimeout(timeoutId);
      if (res.headersSent) {
        res.end();
        return;
      }
      const isAbort =
        err instanceof Error &&
        (err.name === "AbortError" || err.name === "TimeoutError");
      if (req.destroyed || req.closed) {
        return;
      }
      res.status(isAbort ? 504 : 502).json({
        error: isAbort ? "Upstream stream timeout" : "Upstream stream error",
      });
    }
  });

  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.use((_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  app.listen(PORT, HOST, () => {
    console.log(`Server listening on http://${HOST}:${PORT}`);
  });
}

startServer();
