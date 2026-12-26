import { applyTrustDecision } from "./request-trust.js";

const name = "dsh-market-indices";
const STATUS_PATH = "/plugins/dsh-market-indices/status";
const RESOLVE_PATH = "/plugins/dsh-market-indices/resolve";
const ULIST_URL = "https://push2.eastmoney.com/api/qt/ulist.np/get";
const SEARCH_URL = "https://searchapi.eastmoney.com/api/suggest/get";
const TENCENT_URL = "https://qt.gtimg.cn/q=";
const ALLOWED_UPSTREAM_HOSTS = new Set(["push2.eastmoney.com", "searchapi.eastmoney.com", "qt.gtimg.cn"]);
const MAX_RESPONSE_BYTES = 512 * 1024;
const SEARCH_TOKEN = process.env.DSH_MARKET_INDICES_SEARCH_TOKEN || "D43BF01C27C4F480E4060ED73C4F1F3B";
const ULIST_FIELDS = "f2,f3,f4,f12,f13,f14,f18";
const MAX_WATCHLIST = 30;
const CACHE_TTL_MS = 8_000;
const REFRESH_COOLDOWN_MS = 5_000;
const FAILURE_BACKOFF_MS = 15_000;
const FETCH_TOTAL_BUDGET_MS = 12_000;
const FETCH_PRIMARY_TIMEOUT_MS = 8_000;
const FETCH_FALLBACK_TIMEOUT_MS = 8_000;
const CACHE_LIMIT = 64;
const RESOLVE_CACHE_TTL_MS = 60_000;
const RESOLVE_CACHE_LIMIT = 100;
const DEFAULT_INSTRUMENTS = [
  { id: "shanghai", secid: "1.000001", code: "000001", name: "上证指数", shortName: "上证", kind: "index", digits: 2, tencent: "sh000001" },
  { id: "chinext", secid: "0.399006", code: "399006", name: "创业板指", shortName: "创业", kind: "index", digits: 2, tencent: "sz399006" },
  { id: "hang-seng", secid: "100.HSI", code: "HSI", name: "恒生指数", shortName: "恒生", kind: "index", digits: 2, tencent: "hkHSI" },
  { id: "nasdaq", secid: "100.NDX", code: "NDX", name: "纳斯达克", shortName: "纳指", kind: "index", digits: 2, tencent: "us.IXIC" },
  { id: "sp500", secid: "100.SPX", code: "SPX", name: "标普500", shortName: "标普", kind: "index", digits: 2, tencent: "us.INX" },
];
// 东方财富 secid 的市场前缀 → 腾讯代码前缀；没有对应品种的市场（期货、外盘等）不支持兜底。
const TENCENT_MARKET_PREFIX = { 0: "sz", 1: "sh", 100: "hk", 105: "us", 106: "us", 107: "us", 116: "hk" };
// 100 是东财的「全球指数」，腾讯美股指数用带点的代码，直接拼会撞上同号美股 ETF。
// 东财 100.NDX 是纳斯达克综合指数，对应腾讯 us.IXIC；usNDX 是纳斯达克 100，两者点位不同。
const UNIVERSAL_INDEX_TENCENT = { 100: { HSI: "hkHSI", NDX: "us.IXIC", SPX: "us.INX", DJIA: "us.DJI" } };
const SOURCE_ERRORS = {
  blocked: "行情源被拦截",
  unreachable: "行情源不可达",
  empty: "行情源无数据",
  unsupported: "行情源无此品种",
  error: "行情源出错",
};
const SECID_RE = /^\d{1,3}\.[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/;

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(payload);
}

async function readBoundedBytes(response, maxBytes = MAX_RESPONSE_BYTES) {
  const contentLength = Number(response.headers?.get?.("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    await response.body?.cancel?.().catch(() => {});
    throw new Error("response too large");
  }
  if (!response.body || typeof response.body.getReader !== "function") {
    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.byteLength > maxBytes) throw new Error("response too large");
    return buf;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
      totalBytes += chunk.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error("response too large");
      }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks, totalBytes);
  } finally {
    reader.releaseLock();
  }
}

async function fetchUpstream(url, options = {}, timeoutMs = 10_000, fetchImpl = fetch) {
  let currentUrl = String(url);
  const signal = AbortSignal.timeout(timeoutMs);
  for (let hop = 0; hop <= 3; hop += 1) {
    const response = await fetchImpl(currentUrl, {
      ...options,
      redirect: "manual",
      signal,
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers?.get?.("location");
      await response.body?.cancel?.().catch(() => {});
      if (!location) throw new Error("upstream redirect missing location");
      const nextUrl = new URL(location, currentUrl);
      if (
        nextUrl.protocol !== "https:"
        || (nextUrl.port !== "" && nextUrl.port !== "443")
        || !ALLOWED_UPSTREAM_HOSTS.has(nextUrl.hostname.toLowerCase())
      ) {
        throw new Error("upstream redirect to untrusted host");
      }
      if (hop === 3) throw new Error("too many upstream redirects");
      currentUrl = nextUrl.toString();
      continue;
    }
    return response;
  }
  throw new Error("too many upstream redirects");
}

function isValidSecid(secid) {
  return typeof secid === "string" && SECID_RE.test(secid);
}

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function inferDigits(price) {
  if (!Number.isFinite(Number(price))) return 2;
  return Math.abs(Number(price)) < 10 ? 3 : 2;
}

function guessKind(classify, typeName, name) {
  const hay = `${classify || ""} ${typeName || ""} ${name || ""}`;
  if (/指数|Index/i.test(hay)) return "index";
  if (/ETF|基金|Fund/i.test(hay)) return "etf";
  return "stock";
}

function knownInstrument(secid) {
  return DEFAULT_INSTRUMENTS.find((item) => item.secid === secid);
}

// 已知品种带手工写死的腾讯代码；搜索结果用东财返回的市场号推导，两者都没有时返回 ""。
function tencentCodeOf(instrument) {
  const known = knownInstrument(instrument?.secid);
  if (instrument?.tencent) return instrument.tencent;
  if (known?.tencent) return known.tencent;
  const secid = String(instrument?.secid ?? "");
  const dot = secid.indexOf(".");
  if (dot === -1) return "";
  const code = secid.slice(dot + 1);
  if (!code) return "";
  const prefix = Number(secid.slice(0, dot));
  if (!code.includes(".")) {
    const mapped = UNIVERSAL_INDEX_TENCENT[prefix]?.[code];
    if (mapped) return mapped;
  }
  // 全球指数在腾讯基本都是美股代码（如纳斯达克=.IXIC）；没有映射的只能按同名不同物处理，不走兜底。
  if (prefix === 100) return "";
  const marketPrefix = TENCENT_MARKET_PREFIX[prefix];
  return marketPrefix ? `${marketPrefix}${code}` : "";
}

function decodeGbk(buffer) {
  try {
    return new TextDecoder("gbk").decode(buffer);
  } catch {
    return "";
  }
}

const NY_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function formatParts(formatter, timestamp) {
  const parts = {};
  for (const part of formatter.formatToParts(new Date(timestamp))) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  return parts;
}

function zonedTimestamp(year, month, day, hour, minute, second, formatter) {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second);
  if (!Number.isFinite(utcGuess)) return null;
  const calCheck = new Date(utcGuess);
  if (
    calCheck.getUTCFullYear() !== year
    || calCheck.getUTCMonth() !== month - 1
    || calCheck.getUTCDate() !== day
    || calCheck.getUTCHours() !== hour
    || calCheck.getUTCMinutes() !== minute
    || calCheck.getUTCSeconds() !== second
  ) {
    return null;
  }
  const offsetAt = (ts) => {
    const p = formatParts(formatter, ts);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ts;
  };
  const first = utcGuess - offsetAt(utcGuess);
  const adjusted = utcGuess - offsetAt(first);
  const p = formatParts(formatter, adjusted);
  if (
    p.year !== year
    || p.month !== month
    || p.day !== day
    || p.hour !== hour
    || p.minute !== minute
    || p.second !== second
  ) {
    return null;
  }
  return adjusted;
}

function tencentTimestamp(raw, symbol = "") {
  const text = String(raw ?? "").trim();
  let match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(text);
  const parts = match
    ? [match[1], match[2], match[3], match[4], match[5], match[6]]
    : (/^(\d{4})[/-](\d{2})[/-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(text)?.slice(1) ?? null);
  if (!parts) return null;
  const [year, month, day, hour, minute, second] = parts.map(Number);
  // Tencent US quotes carry America/New_York wall-clock timestamps; A/HK quotes use UTC+8.
  if (/^us/i.test(String(symbol ?? ""))) {
    return zonedTimestamp(year, month, day, hour, minute, second, NY_FORMATTER);
  }
  const utcPlus8Ms = 8 * 60 * 60 * 1000;
  const value = Date.UTC(year, month - 1, day, hour - 8, minute, second);
  if (!Number.isFinite(value)) return null;
  const check = new Date(value + utcPlus8Ms);
  if (
    check.getUTCFullYear() !== year
    || check.getUTCMonth() !== month - 1
    || check.getUTCDate() !== day
    || check.getUTCHours() !== hour
    || check.getUTCMinutes() !== minute
    || check.getUTCSeconds() !== second
  ) {
    return null;
  }
  return value;
}

// Number("") / Number(null) / Number(true) 会变成 0 或 1，空字段不能当成行情。
function blankQuoteField(value) {
  return value == null || typeof value === "boolean" || (typeof value === "string" && value.trim() === "");
}

function parseTencentQuote(fields, symbol = "") {
  if ([fields?.[3], fields?.[31], fields?.[32]].some(blankQuoteField)) return null;
  const price = Number(fields[3]);
  const change = Number(fields[31]);
  const changePercent = Number(fields[32]);
  if (![price, change, changePercent].every(Number.isFinite)) return null;
  const previousClose = blankQuoteField(fields?.[4]) ? Number.NaN : Number(fields[4]);
  return {
    name: String(fields[1] ?? "").trim(),
    code: String(fields[2] ?? "").trim(),
    price,
    change,
    changePercent,
    previousClose: Number.isFinite(previousClose) ? previousClose : null,
    quoteAt: tencentTimestamp(fields[30], symbol),
  };
}

function parseTencentBody(text) {
  const byCode = new Map();
  for (const match of String(text ?? "").matchAll(/v_([A-Za-z0-9._-]+)="([^"]*)"/g)) {
    const quote = parseTencentQuote(match[2].split("~"), match[1]);
    if (quote) byCode.set(match[1], quote);
  }
  return byCode;
}

// 腾讯美股代码带交易所后缀（AAPL.OQ / .N / .A），和东财代码比之前先去掉。
function normalizeTencentCode(code) {
  return String(code ?? "").trim().replace(/\.(OQ|N|A)$/i, "").toLowerCase();
}

// 兜底结果必须和东财认可的名字对上：腾讯按前缀拼代码时可能命中同名不同物，
// 例如 107.DJIA 在东财是 Global X 的 ETF，腾讯 usDJIA 是另一只 ETF，名字不符就判为无此品种。
// 自定义品种在服务端只有代码（name === code），这时改对腾讯返回的代码。
function tencentNameMatches(instrument, source) {
  const candidate = typeof source === "string" ? source : source?.name;
  const knownName = String(knownInstrument(instrument.secid)?.name ?? "").trim();
  const actual = String(candidate ?? "").trim();
  if (knownName) return !!actual && actual.includes(knownName);
  const expectedName = String(instrument.name ?? "").trim();
  const instrumentCode = String(instrument.code ?? "").trim();
  if (!expectedName || expectedName === instrumentCode) {
    const returned = normalizeTencentCode(typeof source === "object" && source ? source.code : "");
    const expected = normalizeTencentCode(instrumentCode);
    return !!returned && !!expected && returned === expected;
  }
  if (!actual) return false;
  if (expectedName.length <= 3) return actual.includes(expectedName);
  const stripped = expectedName.replace(/(?:ETF|LOF|指数|基金|股份有限公司|集团|控股)/giu, "").trim();
  if (stripped.length < 2) return actual.includes(expectedName);
  const sample = stripped.slice(0, 3);
  if (actual.includes(sample)) return true;
  let score = 0;
  for (const char of new Set(sample)) if (actual.includes(char)) score += 1;
  return score * 2 > sample.length;
}

function quoteFromTencent(source, instrument) {
  const price = Number(source.price);
  const known = knownInstrument(instrument.secid);
  const digits = Number.isInteger(instrument.digits) ? instrument.digits : known?.digits ?? inferDigits(price);
  return {
    id: instrument.id || known?.id || instrument.secid,
    secid: instrument.secid,
    code: instrument.code,
    name: known?.name || instrument.name || source.name || instrument.code,
    shortName: instrument.shortName || known?.shortName,
    kind: instrument.kind || known?.kind || guessKind("", "", instrument.name),
    digits,
    price,
    change: Number(source.change),
    changePercent: Number(source.changePercent),
    previousClose: source.previousClose,
    source: "tencent",
    quoteAt: source.quoteAt,
    updatedAt: Date.now(),
  };
}

function instrumentFromSecid(secid) {
  const known = knownInstrument(secid);
  if (known) return { ...known };
  const dot = secid.indexOf(".");
  const code = secid.slice(dot + 1);
  return { id: secid, secid, code, name: code, kind: "stock" };
}

function parseUlistRow(row, instrument) {
  if ([row?.f2, row?.f3, row?.f4].some(blankQuoteField)) {
    throw new Error(`${instrument.name || instrument.secid}: invalid quote payload`);
  }
  const price = Number(row?.f2);
  const changePercent = Number(row?.f3);
  const change = Number(row?.f4);
  const previousClose = blankQuoteField(row?.f18) ? Number.NaN : Number(row?.f18);
  if (![price, changePercent, change].every(Number.isFinite)) {
    throw new Error(`${instrument.name || instrument.secid}: invalid quote payload`);
  }
  const code = String(row?.f12 ?? instrument.code ?? "").trim() || instrument.code;
  const name = String(row?.f14 ?? instrument.name ?? code).trim() || code;
  const market = row?.f13;
  const secid = instrument.secid || (market === undefined || market === null ? "" : `${market}.${code}`);
  const known = knownInstrument(secid);
  const digits = Number.isInteger(instrument.digits) ? instrument.digits : known?.digits ?? inferDigits(price);
  return {
    id: instrument.id || known?.id || secid,
    secid,
    code,
    name: known?.name && known.code === code ? known.name : name,
    shortName: instrument.shortName || known?.shortName,
    kind: instrument.kind || known?.kind || guessKind("", "", name),
    digits,
    price,
    change,
    changePercent,
    previousClose: Number.isFinite(previousClose) ? previousClose : null,
    source: "eastmoney",
    updatedAt: Date.now(),
  };
}

function requestUrl(req) {
  try { return new URL(req.url ?? "/", "http://localhost"); } catch { return new URL("http://localhost/"); }
}

function requestedInstruments(req) {
  const raw = requestUrl(req).searchParams.get("secids");
  const secids = typeof raw === "string" && raw.trim() !== ""
    ? raw.split(",").map((item) => item.trim()).filter(Boolean)
    : [];
  if (!secids.length) return DEFAULT_INSTRUMENTS.map((item) => ({ ...item }));
  if (secids.length > MAX_WATCHLIST) throw badRequest(`watchlist cannot exceed ${MAX_WATCHLIST}`);
  for (const secid of secids) {
    if (!isValidSecid(secid)) throw badRequest(`invalid secid: ${secid}`);
  }
  return secids.map(instrumentFromSecid);
}

function cacheKey(instruments) {
  return [...new Set(instruments.map((item) => item.secid))].sort().join(",");
}

function reorderResult(result, instruments) {
  const bySecid = new Map((result.quotes || []).map((quote) => [quote.secid, quote]));
  const ordered = instruments.map((instrument) => {
    const hit = bySecid.get(instrument.secid);
    return hit ? { ...hit } : { ...instrument, error: SOURCE_ERRORS.empty, updatedAt: result.updatedAt || Date.now() };
  });
  return { ...result, quotes: ordered };
}

function sourceError(kind, cause) {
  const error = new Error(cause ? `${SOURCE_ERRORS[kind]}: ${cause}` : SOURCE_ERRORS[kind]);
  error.sourceKind = kind;
  return error;
}

// 东财被拦截时返回的是空响应/RST 或 null data，按原因分类，便于前端区分提示。
function classifyFetchError(error) {
  const text = `${error?.cause?.code ?? ""} ${error?.cause?.message ?? ""} ${error?.message ?? ""}`.toLowerCase();
  if (/und_err_socket|econnreset|econnrefused|epipe/.test(text)) return "blocked";
  if (/fetch failed|timeout|timed out|aborted/.test(text)) return "unreachable";
  return "error";
}

// null 表示该品种在腾讯无对应行情（例如期货、外盘市场），不能算兜底失败。
async function fetchTencentQuotes(instruments, timeoutMs = FETCH_FALLBACK_TIMEOUT_MS, fetchImpl = fetch) {
  const codes = instruments.map(tencentCodeOf);
  const targets = [...new Set(codes.filter(Boolean))];
  if (!targets.length) throw sourceError("unsupported");
  if (timeoutMs <= 0) throw sourceError("unreachable", "timeout");
  let response;
  try {
    response = await fetchUpstream(`${TENCENT_URL}${targets.map(encodeURIComponent).join(",")}`, {
      headers: { Accept: "*/*", Referer: "https://gu.qq.com/" },
    }, timeoutMs, fetchImpl);
  } catch (error) {
    throw error?.sourceKind ? error : sourceError("unreachable", error?.cause?.code ?? error?.message);
  }
  if (!response.ok) {
    await response.body?.cancel?.().catch(() => {});
    throw sourceError("unreachable", `HTTP ${response.status}`);
  }
  let bytes;
  try {
    bytes = await readBoundedBytes(response);
  } catch (error) {
    throw error?.sourceKind ? error : sourceError(classifyFetchError(error), error?.message);
  }
  const byCode = parseTencentBody(decodeGbk(bytes));
  if (!byCode.size) throw sourceError("empty");
  return instruments.map((instrument, index) => {
    const source = byCode.get(codes[index]);
    if (!source) return null;
    if (!tencentNameMatches(instrument, source)) return null;
    try {
      return quoteFromTencent(source, instrument);
    } catch {
      return null;
    }
  });
}

async function fetchQuotes(instruments, fetchImpl = fetch, budgetMs = FETCH_TOTAL_BUDGET_MS) {
  if (!instruments.length) return { quotes: [], updatedAt: Date.now() };
  const deadline = Date.now() + budgetMs;
  const url = new URL(ULIST_URL);
  url.searchParams.set("fltt", "2");
  url.searchParams.set("invt", "2");
  url.searchParams.set("secids", instruments.map((item) => item.secid).join(","));
  url.searchParams.set("fields", ULIST_FIELDS);
  let primaryError;
  let quotes = [];
  try {
    const primaryTimeout = Math.min(FETCH_PRIMARY_TIMEOUT_MS, Math.max(1, deadline - Date.now()));
    const response = await fetchUpstream(url, {
      headers: { Accept: "application/json", Referer: "https://quote.eastmoney.com/" },
    }, primaryTimeout, fetchImpl);
    if (!response.ok) {
      await response.body?.cancel?.().catch(() => {});
      throw new Error(`quote HTTP ${response.status}`);
    }
    const body = JSON.parse((await readBoundedBytes(response)).toString("utf8"));
    const rows = Array.isArray(body?.data?.diff) ? body.data.diff : [];
    if (!rows.length) throw sourceError("empty");
    const bySecid = new Map();
    for (const row of rows) {
      if (row?.f12 === undefined || row?.f13 === undefined || row?.f13 === null) continue;
      bySecid.set(`${row.f13}.${row.f12}`, row);
    }
    quotes = instruments.map((instrument) => {
      const row = bySecid.get(instrument.secid);
      if (!row) return { ...instrument, error: SOURCE_ERRORS.empty, updatedAt: Date.now() };
      try {
        return parseUlistRow(row, instrument);
      } catch (error) {
        return { ...instrument, error: String(error?.message ?? error).slice(0, 120), updatedAt: Date.now() };
      }
    });
  } catch (error) {
    primaryError = error?.sourceKind ? error : sourceError(classifyFetchError(error), error?.message);
    quotes = [];
  }

  const missing = instruments.filter((instrument, index) => !quotes[index] || quotes[index].error);
  if (!missing.length) return { quotes, updatedAt: Date.now() };

  let fallback;
  try {
    const fallbackTimeout = Math.min(FETCH_FALLBACK_TIMEOUT_MS, deadline - Date.now());
    fallback = await fetchTencentQuotes(missing, fallbackTimeout, fetchImpl);
  } catch (error) {
    const fallbackKind = error?.sourceKind ?? classifyFetchError(error);
    const reasons = { ...(primaryError ? { eastmoney: primaryError.sourceKind } : {}), tencent: fallbackKind };
    // 东财已经有部分有效行情时，腾讯兜底失败只保留缺失项的不可用状态。
    if (quotes.some((quote) => quote && !quote.error)) return { quotes, updatedAt: Date.now(), degraded: true };
    const failure = sourceError(primaryError?.sourceKind ?? fallbackKind, Object.entries(reasons).map(([key, value]) => `${key}:${value}`).join(","));
    failure.reasons = reasons;
    throw failure;
  }

  const resolved = new Map();
  missing.forEach((instrument, index) => {
    if (fallback[index]) resolved.set(instrument.secid, fallback[index]);
  });
  const merged = instruments.map((instrument, index) => resolved.get(instrument.secid) ?? quotes[index]);
  if (!merged.some((quote) => quote && !quote.error)) throw sourceError(primaryError?.sourceKind ?? "empty", primaryError?.message ?? "no usable quote");
  return {
    quotes: merged.map((quote, index) => quote ?? { ...instruments[index], error: SOURCE_ERRORS.empty, updatedAt: Date.now() }),
    updatedAt: Date.now(),
    source: merged.every((quote) => quote?.source === "tencent") ? "tencent" : "mixed",
    degraded: true,
  };
}

function createQuoteStore(fetcher = fetchQuotes, options = {}) {
  const cacheTtlMs = options.cacheTtlMs ?? CACHE_TTL_MS;
  const refreshCooldownMs = options.refreshCooldownMs ?? REFRESH_COOLDOWN_MS;
  const failureBackoffMs = options.failureBackoffMs ?? FAILURE_BACKOFF_MS;
  const nowFn = options.now ?? (() => Date.now());
  const cache = new Map();
  const inflight = new Map();
  const failures = new Map();

  function writeCache(key, value) {
    cache.delete(key);
    cache.set(key, { value, at: nowFn() });
    while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
  }

  function recordFailure(key, error) {
    failures.delete(key);
    failures.set(key, { at: nowFn(), error });
    while (failures.size > CACHE_LIMIT) failures.delete(failures.keys().next().value);
  }

  function makeStale(hitValue, instruments, error) {
    const kind = error?.sourceKind ?? "unreachable";
    const reason = SOURCE_ERRORS[kind] ?? SOURCE_ERRORS.unreachable;
    return {
      ...reorderResult(hitValue, instruments),
      stale: true,
      sourceError: { kind, reason, reasons: error?.reasons ?? null },
      error: String(error?.message ?? error).slice(0, 160),
    };
  }

  async function getQuotes(instruments, refresh) {
    const now = nowFn();
    const key = cacheKey(instruments);
    const hit = cache.get(key);
    if (!refresh && hit && now - hit.at < cacheTtlMs) return reorderResult(hit.value, instruments);
    if (refresh && hit && now - hit.at < refreshCooldownMs) return reorderResult(hit.value, instruments);
    const failed = failures.get(key);
    if (failed && now - failed.at < failureBackoffMs) {
      if (hit) return makeStale(hit.value, instruments, failed.error);
      throw failed.error;
    }
    if (inflight.has(key)) return inflight.get(key).then((value) => reorderResult(value, instruments));
    const unique = [];
    const seen = new Set();
    for (const item of instruments) {
      if (seen.has(item.secid)) continue;
      seen.add(item.secid);
      unique.push(item);
    }
    const pending = Promise.resolve().then(() => fetcher(unique)).then((value) => {
      writeCache(key, value);
      failures.delete(key);
      return value;
    }, (error) => {
      recordFailure(key, error);
      throw error;
    }).finally(() => {
      if (inflight.get(key) === pending) inflight.delete(key);
    });
    inflight.set(key, pending);
    return pending.then((value) => reorderResult(value, instruments));
  }

  function getStale(instruments, error) {
    const hit = cache.get(cacheKey(instruments));
    return hit?.value ? makeStale(hit.value, instruments, error) : null;
  }

  return { getQuotes, getStale };
}

const defaultQuoteStore = createQuoteStore();

function pickMatches(query, results) {
  const needle = String(query ?? "").trim().toLowerCase();
  if (!needle) return [];
  const exact = results.filter((item) => String(item.code ?? "").toLowerCase() === needle);
  return exact.length ? exact : results;
}

function parseSearchRow(row) {
  const secid = typeof row?.QuoteID === "string" ? row.QuoteID : "";
  if (!isValidSecid(secid)) return null;
  const code = String(row?.Code ?? "").trim();
  const name = String(row?.Name ?? "").trim() || code;
  if (!code) return null;
  const known = knownInstrument(secid);
  return {
    id: known?.id || secid,
    secid,
    code,
    name: known?.name || name,
    shortName: known?.shortName,
    kind: known?.kind || guessKind(row?.Classify, row?.SecurityTypeName, name),
    typeName: row?.SecurityTypeName || ""
  };
}

async function searchInstruments(query) {
  const url = new URL(SEARCH_URL);
  url.searchParams.set("input", query);
  url.searchParams.set("type", "14");
  url.searchParams.set("token", SEARCH_TOKEN);
  url.searchParams.set("count", "8");
  const response = await fetchUpstream(url, {
    headers: { Accept: "application/json", Referer: "https://quote.eastmoney.com/" },
  }, 10_000);
  if (!response.ok) {
    await response.body?.cancel?.().catch(() => {});
    throw new Error(`search HTTP ${response.status}`);
  }
  const body = JSON.parse((await readBoundedBytes(response)).toString("utf8"));
  const rows = Array.isArray(body?.QuotationCodeTable?.Data) ? body.QuotationCodeTable.Data : [];
  return rows.map(parseSearchRow).filter(Boolean);
}

function createResolveCache(searcher = searchInstruments, options = {}) {
  const ttlMs = options.ttlMs ?? RESOLVE_CACHE_TTL_MS;
  const maxEntries = options.maxEntries ?? RESOLVE_CACHE_LIMIT;
  const nowFn = options.now ?? (() => Date.now());
  const entries = new Map();
  const pendingMap = new Map();

  return async function resolve(query) {
    const key = String(query ?? "").trim().toLowerCase();
    const now = nowFn();
    const hit = entries.get(key);
    if (hit && now - hit.at < ttlMs) {
      entries.delete(key);
      entries.set(key, hit);
      return hit.value;
    }
    if (hit) entries.delete(key);
    if (pendingMap.has(key)) return pendingMap.get(key);
    const work = Promise.resolve().then(() => searcher(query)).then((rows) => {
      const value = pickMatches(query, rows).map((match) => ({ ...match, tencent: tencentCodeOf(match) }));
      entries.delete(key);
      entries.set(key, { at: nowFn(), value });
      while (entries.size > maxEntries) entries.delete(entries.keys().next().value);
      return value;
    }).finally(() => {
      if (pendingMap.get(key) === work) pendingMap.delete(key);
    });
    pendingMap.set(key, work);
    return work;
  };
}

const defaultResolve = createResolveCache();

function guardRequest(req, res, ctx, peer) {
  if (req.method !== "GET") {
    json(res, 405, { error: "method not allowed" });
    return false;
  }
  return applyTrustDecision(req, res, ctx, json, peer);
}

function statusHandler(ctx, store = defaultQuoteStore) {
  return async (req, res, peer) => {
    if (!guardRequest(req, res, ctx, peer)) return;
    let instruments;
    try {
      instruments = requestedInstruments(req);
    } catch (error) {
      json(res, error.status || 400, { error: String(error?.message ?? error).slice(0, 160) });
      return;
    }
    const refresh = String((req.headers && req.headers["x-dsh-market-indices-refresh"]) || "") === "1";
    try {
      json(res, 200, await store.getQuotes(instruments, refresh));
    } catch (error) {
      const kind = error?.sourceKind ?? "unreachable";
      const reason = SOURCE_ERRORS[kind] ?? SOURCE_ERRORS.unreachable;
      const stale = store.getStale(instruments, error);
      if (stale) {
        json(res, 200, stale);
        return;
      }
      json(res, 502, { error: reason, sourceError: { kind, reason, reasons: error?.reasons ?? null } });
    }
  };
}

function resolveHandler(ctx, resolveFn = defaultResolve) {
  return async (req, res, peer) => {
    if (!guardRequest(req, res, ctx, peer)) return;
    const query = requestUrl(req).searchParams.get("q")?.trim() ?? "";
    if (!query || query.length > 40) {
      json(res, 400, { error: "invalid query" });
      return;
    }
    try {
      const matches = await resolveFn(query);
      json(res, 200, { query, matches });
    } catch (error) {
      const kind = classifyFetchError(error);
      json(res, 502, { error: String(error?.message ?? error).slice(0, 160), sourceError: { kind, reason: SOURCE_ERRORS[kind] } });
    }
  };
}

function apply(ctx) {
  ctx.inject(["webServer"], (webCtx) => {
    webCtx.effect(() => webCtx.webServer.register({
      kind: "exact",
      path: STATUS_PATH,
      handler: statusHandler(ctx),
    }), "dsh-market-indices: status route");
    webCtx.effect(() => webCtx.webServer.register({
      kind: "exact",
      path: RESOLVE_PATH,
      handler: resolveHandler(ctx),
    }), "dsh-market-indices: resolve route");
  });
}

export {
  DEFAULT_INSTRUMENTS,
  apply,
  cacheKey,
  createQuoteStore,
  createResolveCache,
  fetchQuotes,
  fetchUpstream,
  inferDigits,
  isValidSecid,
  name,
  parseTencentBody,
  parseUlistRow,
  pickMatches,
  readBoundedBytes,
  resolveHandler,
  statusHandler,
  tencentCodeOf,
  tencentTimestamp,
};
