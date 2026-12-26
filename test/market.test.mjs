import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

import {
  cacheKey,
  createQuoteStore,
  createResolveCache,
  fetchQuotes,
  fetchUpstream,
  isValidSecid,
  parseTencentBody,
  parseUlistRow,
  readBoundedBytes,
  tencentCodeOf,
  tencentTimestamp,
} from "../lib/index.js";
import {
  connectionVerdict,
  remoteAddressAllowed,
  requestTrustDecision,
} from "../lib/request-trust.js";

test("isValidSecid enforces format and bounded length", () => {
  assert.equal(isValidSecid("1.000001"), true);
  assert.equal(isValidSecid("100.HSI"), true);
  assert.equal(isValidSecid("105.BRK_B-1"), true);
  assert.equal(isValidSecid("1." + "A".repeat(32)), true);
  assert.equal(isValidSecid("1." + "A".repeat(33)), false);
  assert.equal(isValidSecid("1000.000001"), false);
  assert.equal(isValidSecid("1..bad"), false);
  assert.equal(isValidSecid("1.bad/path"), false);
});

test("parseUlistRow parses valid Eastmoney rows and rejects blank/boolean fields", () => {
  const row = { f2: 3350.12, f3: 1.25, f4: 41.32, f12: "000001", f13: 1, f14: "上证指数", f18: 3308.8 };
  const quote = parseUlistRow(row, { secid: "1.000001", code: "000001", name: "上证指数" });
  assert.equal(quote.secid, "1.000001");
  assert.equal(quote.price, 3350.12);
  assert.equal(quote.change, 41.32);
  assert.equal(quote.changePercent, 1.25);
  assert.equal(quote.previousClose, 3308.8);
  assert.equal(quote.source, "eastmoney");

  assert.throws(() => parseUlistRow({ ...row, f2: "" }, { secid: "1.000001" }), /invalid quote payload/);
  assert.throws(() => parseUlistRow({ ...row, f3: true }, { secid: "1.000001" }), /invalid quote payload/);
});

test("parseTencentBody parses quotes including hyphen and underscore symbols", () => {
  const fields = Array(35).fill("");
  fields[1] = "Berkshire";
  fields[2] = "BRK_B";
  fields[3] = "450.25";
  fields[4] = "448.00";
  fields[30] = "2026-12-01 16:00:00";
  fields[31] = "2.25";
  fields[32] = "0.50";
  const body = `v_usBRK_B-1="${fields.join("~")}";\nv_sh000001="${fields.join("~")}";`;
  const map = parseTencentBody(body);
  assert.equal(map.size, 2);
  assert.equal(map.get("usBRK_B-1")?.price, 450.25);
  assert.equal(map.get("usBRK_B-1")?.changePercent, 0.5);
  assert.equal(map.get("sh000001")?.previousClose, 448);
});

test("quote store canonicalizes cache keys, preserves requested order, enforces cooldown and cold-start backoff", async () => {
  let clock = 100_000;
  let calls = 0;
  let shouldFail = false;
  const store = createQuoteStore(async (uniqueInstruments) => {
    calls += 1;
    if (shouldFail) throw new Error("upstream error");
    return {
      quotes: uniqueInstruments.map((item) => ({ secid: item.secid, price: 100 + calls })),
      updatedAt: clock,
    };
  }, { now: () => clock, cacheTtlMs: 8_000, refreshCooldownMs: 5_000, failureBackoffMs: 15_000 });

  const a = { secid: "1.000001" };
  const b = { secid: "0.399006" };
  assert.equal(cacheKey([a, b, a]), "0.399006,1.000001");
  assert.equal(cacheKey([b, a]), "0.399006,1.000001");

  const first = await store.getQuotes([a, b], false);
  assert.equal(calls, 1);
  assert.deepEqual(first.quotes.map((q) => q.secid), ["1.000001", "0.399006"]);

  // Reordered & duplicated request hits canonical cache and returns requested order
  const reordered = await store.getQuotes([b, a, b], false);
  assert.equal(calls, 1);
  assert.deepEqual(reordered.quotes.map((q) => q.secid), ["0.399006", "1.000001", "0.399006"]);

  // Refresh within 5s cooldown returns cached without calling fetcher
  clock += 2_000;
  await store.getQuotes([a, b], true);
  assert.equal(calls, 1);

  // Cold-start failure backoff on a distinct key
  const c = { secid: "100.HSI" };
  shouldFail = true;
  await assert.rejects(() => store.getQuotes([c], false), /upstream error/);
  assert.equal(calls, 2);

  clock += 5_000;
  await assert.rejects(() => store.getQuotes([c], false), /upstream error/);
  assert.equal(calls, 2);

  clock += 11_000;
  shouldFail = false;
  const recovered = await store.getQuotes([c], false);
  assert.equal(calls, 3);
  assert.equal(recovered.quotes[0].secid, "100.HSI");
});

test("resolve cache enforces TTL and LRU maxEntries", async () => {
  let clock = 1000;
  let calls = 0;
  const resolve = createResolveCache(async (q) => {
    calls += 1;
    return [{ secid: "1.000001", code: q, name: q }];
  }, { now: () => clock, ttlMs: 60_000, maxEntries: 2 });

  await resolve("AAA");
  await resolve("aaa");
  assert.equal(calls, 1);

  await resolve("BBB");
  await resolve("CCC");
  assert.equal(calls, 3);

  // AAA was evicted by LRU size 2
  await resolve("AAA");
  assert.equal(calls, 4);

  // Expire after TTL
  clock += 61_000;
  await resolve("AAA");
  assert.equal(calls, 5);
});

test("readBoundedBytes enforces size limit and fetchUpstream blocks untrusted/non-HTTPS redirects", async () => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(60));
      controller.enqueue(new Uint8Array(60));
      controller.close();
    },
  });
  await assert.rejects(() => readBoundedBytes({ headers: new Headers(), body: stream }, 100), /response too large/);

  await assert.rejects(() => fetchUpstream("https://push2.eastmoney.com/api", {}, 5000, async () => ({
    status: 302,
    headers: new Headers({ location: "http://push2.eastmoney.com/api" }),
    body: { cancel: async () => {} },
  })), /untrusted host/);

  await assert.rejects(() => fetchUpstream("https://push2.eastmoney.com/api", {}, 5000, async () => ({
    status: 302,
    headers: new Headers({ location: "https://evil.example.com/api" }),
    body: { cancel: async () => {} },
  })), /untrusted host/);
});

test("request-trust fails closed on missing socket.remoteAddress, invalid admit(), and throwing connection", () => {
  assert.equal(remoteAddressAllowed({ socket: {} }), false);
  assert.equal(remoteAddressAllowed({ socket: { remoteAddress: "" } }), false);
  assert.equal(remoteAddressAllowed({ socket: { remoteAddress: null } }), false);
  assert.equal(remoteAddressAllowed({ socket: { remoteAddress: "127.0.0.1" } }), true);

  assert.deepEqual(connectionVerdict({ admit: () => null }, {}), { status: 403 });
  assert.deepEqual(connectionVerdict({ admit: () => 123 }, {}), { status: 403 });
  assert.deepEqual(connectionVerdict({ admit: () => Promise.resolve({}) }, {}), { status: 403 });

  const req = {
    headers: { host: "127.0.0.1:3080", "sec-fetch-site": "same-origin" },
    socket: { remoteAddress: "127.0.0.1" },
  };
  const throwingCtx = { get: (k) => (k === "connection" ? { admit() { throw new Error("boom"); } } : undefined) };
  assert.deepEqual(requestTrustDecision(req, throwingCtx), { status: 403 });
});

test("tencentTimestamp parses us* in America/New_York and A/HK in UTC+8", () => {
  // Winter EST (UTC-5): 2026-12-01 16:00:00 EST -> 2026-12-01T21:00:00Z
  assert.equal(tencentTimestamp("2026-12-01 16:00:00", "us.IXIC"), Date.UTC(2026, 11, 1, 21, 0, 0));
  // Summer EDT (UTC-4): 2026-07-01 16:00:00 EDT -> 2026-07-01T20:00:00Z
  assert.equal(tencentTimestamp("2026-07-01 16:00:00", "usAAPL"), Date.UTC(2026, 6, 1, 20, 0, 0));
  // Spring-forward nonexistent wall clock in America/New_York -> null
  assert.equal(tencentTimestamp("2026-03-08 02:30:00", "us.INX"), null);
  // A-share UTC+8: 2026-12-01 16:00:00 CST -> 2026-12-01T08:00:00Z
  assert.equal(tencentTimestamp("2026-12-01 16:00:00", "sh000001"), Date.UTC(2026, 11, 1, 8, 0, 0));
});

test("tencentCodeOf returns empty string for unmapped prefix 100 codes even with dots", () => {
  assert.equal(tencentCodeOf({ secid: "100.FOO.BAR" }), "");
  assert.equal(tencentCodeOf({ secid: "100.UNKNOWN" }), "");
  assert.equal(tencentCodeOf({ secid: "100.HSI" }), "hkHSI");
  assert.equal(tencentCodeOf({ secid: "105.AAPL" }), "usAAPL");
});

test("fetchUpstream rejects redirects to non-default HTTPS ports and allows 443", async () => {
  await assert.rejects(() => fetchUpstream("https://push2.eastmoney.com/api", {}, 5000, async () => ({
    status: 302,
    headers: new Headers({ location: "https://push2.eastmoney.com:8443/api" }),
    body: { cancel: async () => {} },
  })), /untrusted host/);

  let hops = 0;
  const res = await fetchUpstream("https://push2.eastmoney.com/api", {}, 5000, async () => {
    hops += 1;
    if (hops === 1) {
      return {
        status: 302,
        headers: new Headers({ location: "https://push2.eastmoney.com:443/api" }),
        body: { cancel: async () => {} },
      };
    }
    return { ok: true, status: 200, headers: new Headers() };
  });
  assert.equal(res.status, 200);
});

test("fetchQuotes preserves sourceKind 'empty' and marks mixed backfill as degraded", async () => {
  const instruments = [
    { id: "shanghai", secid: "1.000001", code: "000001", name: "上证指数", digits: 2, tencent: "sh000001" },
    { id: "chinext", secid: "0.399006", code: "399006", name: "创业板指", digits: 2, tencent: "sz399006" },
  ];

  // Primary returns empty diff, fallback also empty -> primary sourceKind must stay "empty"
  await assert.rejects(() => fetchQuotes(instruments, async (url) => {
    if (String(url).includes("eastmoney.com")) {
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        arrayBuffer: async () => Buffer.from(JSON.stringify({ data: { diff: [] } })),
      };
    }
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      arrayBuffer: async () => Buffer.from(""),
    };
  }), (err) => {
    assert.equal(err.sourceKind, "empty");
    assert.equal(err.reasons.eastmoney, "empty");
    assert.equal(err.reasons.tencent, "empty");
    return true;
  });

  // Primary returns partial quote (no primaryError), Tencent fills missing -> degraded must be true
  const customInstruments = [
    { id: "shanghai", secid: "1.000001", code: "000001", name: "上证指数", digits: 2, tencent: "sh000001" },
    { id: "0.300059", secid: "0.300059", code: "300059", name: "300059", digits: 2, tencent: "sz300059" },
  ];
  const fields = Array(35).fill("");
  fields[1] = "300059";
  fields[2] = "300059";
  fields[3] = "25.50";
  fields[4] = "25.00";
  fields[30] = "2026-12-01 15:00:00";
  fields[31] = "0.50";
  fields[32] = "2.00";
  const mixed = await fetchQuotes(customInstruments, async (url) => {
    if (String(url).includes("eastmoney.com")) {
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        arrayBuffer: async () => Buffer.from(JSON.stringify({
          data: { diff: [{ f2: 3350.12, f3: 1.25, f4: 41.32, f12: "000001", f13: 1, f14: "上证指数", f18: 3308.8 }] },
        })),
      };
    }
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      arrayBuffer: async () => Buffer.from(`v_sz300059="${fields.join("~")}";`),
    };
  });
  assert.equal(mixed.source, "mixed");
  assert.equal(mixed.degraded, true);
  assert.equal(mixed.quotes[0].source, "eastmoney");
  assert.equal(mixed.quotes[1].source, "tencent");
});

test("fetchQuotes enforces shared primary+fallback timeout budget below 14s", async () => {
  const instruments = [
    { id: "shanghai", secid: "1.000001", code: "000001", name: "上证指数", digits: 2, tencent: "sh000001" },
  ];
  // When primary exhausts the entire budget, fallback is skipped immediately without a second request
  const exhaustedCalls = [];
  const start1 = Date.now();
  await assert.rejects(() => fetchQuotes(instruments, async (url, opts) => {
    exhaustedCalls.push(String(url));
    return new Promise((_resolve, reject) => {
      opts.signal.addEventListener("abort", () => reject(opts.signal.reason || new Error("aborted")));
    });
  }, 80), /不可达/);
  assert.ok(Date.now() - start1 < 500);
  assert.equal(exhaustedCalls.length, 1);

  // When primary fails early, fallback gets only the remaining shared budget
  const sharedCalls = [];
  const start2 = Date.now();
  await assert.rejects(() => fetchQuotes(instruments, async (url, opts) => {
    sharedCalls.push(String(url));
    if (String(url).includes("eastmoney.com")) {
      await new Promise((r) => setTimeout(r, 30));
      throw new Error("primary failed");
    }
    return new Promise((_resolve, reject) => {
      opts.signal.addEventListener("abort", () => reject(opts.signal.reason || new Error("aborted")));
    });
  }, 150), /eastmoney:error,tencent:unreachable/);
  const elapsed2 = Date.now() - start2;
  assert.ok(elapsed2 < 500, `expected bounded budget abort, took ${elapsed2}ms`);
  assert.equal(sharedCalls.length, 2);
});

test("fetchQuotes classifies mid-stream read errors in Tencent fallback without undefined sourceKind", async () => {
  const instruments = [
    { id: "shanghai", secid: "1.000001", code: "000001", name: "上证指数", digits: 2, tencent: "sh000001" },
  ];
  await assert.rejects(() => fetchQuotes(instruments, async (url) => {
    if (String(url).includes("eastmoney.com")) {
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        arrayBuffer: async () => Buffer.from(JSON.stringify({ data: { diff: [] } })),
      };
    }
    const stream = new ReadableStream({
      start(controller) {
        const err = new Error("read ECONNRESET");
        err.code = "ECONNRESET";
        controller.error(err);
      },
    });
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      body: stream,
    };
  }), (err) => {
    assert.equal(err.sourceKind, "empty");
    assert.equal(err.reasons.eastmoney, "empty");
    assert.equal(err.reasons.tencent, "blocked");
    assert.doesNotMatch(err.message, /undefined/);
    return true;
  });

  // Also cover a non-classified mid-stream error (e.g. response too large / generic stream failure)
  await assert.rejects(() => fetchQuotes(instruments, async (url) => {
    if (String(url).includes("eastmoney.com")) {
      throw new Error("primary failed");
    }
    return {
      ok: true,
      status: 200,
      headers: new Headers({ "content-length": String(10 * 1024 * 1024) }),
      body: { cancel: async () => {} },
    };
  }), (err) => {
    assert.equal(err.sourceKind, "error");
    assert.equal(err.reasons.eastmoney, "error");
    assert.equal(err.reasons.tencent, "error");
    assert.doesNotMatch(err.message, /undefined/);
    return true;
  });
});

test("market-indices client clamps digits, validates string fields, marks stale on failed refresh, and keys pending by watchlist", async () => {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const clientSource = await readFile(join(__dirname, "..", "lib", "client.js"), "utf8");
  const storage = new Map([[
    "dsh-market-indices:watchlist",
    JSON.stringify([
      { secid: "1.000001", code: 123, name: { bad: true }, shortName: ["bad"], digits: 99 },
      { secid: "0.399006", code: "399006", name: "创业板指", shortName: "创业", digits: -3 },
    ]),
  ]]);
  const listeners = new Map();
  const effectCleanups = [];
  let loadedExports = null;
  let registeredComponent = null;
  let fetchCalls = [];
  let failNext = false;
  let deferreds = [];

  const mockWindow = {
    location: { origin: "http://127.0.0.1:3080" },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => { storage.set(k, String(v)); },
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    __ModuleLoader__: {
      load({ factory }) {
        loadedExports = factory((id) => {
          if (id === "react") {
            return {
              Fragment: Symbol("Fragment"),
              createElement: (type, props, ...children) => ({ type, props, children }),
              useState: (init) => [typeof init === "function" ? init() : init, () => {}],
              useEffect: (fn) => { const c = fn(); if (typeof c === "function") effectCleanups.push(c); },
              useRef: (init) => ({ current: init }),
            };
          }
          throw new Error("unexpected require: " + id);
        });
      },
    },
  };
  const mockDocument = {
    hidden: false,
    visibilityState: "visible",
    head: { appendChild(n) { n.isConnected = true; } },
    createElement() { return { dataset: {}, textContent: "", isConnected: false, remove() { this.isConnected = false; } }; },
    addEventListener() {},
    removeEventListener() {},
  };

  vm.runInNewContext(clientSource, {
    window: mockWindow,
    localStorage: mockWindow.localStorage,
    document: mockDocument,
    URL,
    Intl,
    Set,
    Map,
    Array,
    String,
    Number,
    Math,
    Object,
    JSON,
    Error,
    console,
    setInterval: () => 1,
    clearInterval: () => {},
    fetch: (url) => {
      fetchCalls.push(String(url));
      if (failNext) return Promise.reject(new Error("network down"));
      return new Promise((resolve) => { deferreds.push(resolve); });
    },
  });

  loadedExports.apply({
    get: (k) => (k === "slots" ? {
      inject(_name, fn) { return fn(); },
      register(_meta, comp) { registeredComponent = comp; return () => {}; },
    } : undefined),
    effect(fn) { const c = fn(); if (typeof c === "function") effectCleanups.push(c); },
  });

  function findByClass(node, cls, out = []) {
    if (!node || typeof node !== "object") return out;
    if (Array.isArray(node)) { node.forEach((n) => findByClass(n, cls, out)); return out; }
    if (node.props?.className === cls) out.push(node);
    if (Array.isArray(node.children)) node.children.forEach((c) => findByClass(c, cls, out));
    if (typeof node.type === "function") findByClass(node.type(node.props || {}), cls, out);
    return out;
  }

  // Initial render kicks off fetch for the 2-item normalized watchlist
  const tree1 = registeredComponent();
  assert.equal(fetchCalls.length, 1);
  assert.match(fetchCalls[0], /secids=1\.000001%2C0\.399006$/);

  // Non-string code/name/shortName fell back safely and didn't throw during render
  const ticker = findByClass(tree1, "dsh-market-ticker")[0];
  assert.ok(ticker);
  const rowNames = findByClass(tree1, "dsh-market-row-name-text").map((n) => n.children[0]);
  assert.deepEqual(rowNames, ["上证指数", "创业板指"]);

  // Storage event changes watchlist while first request is still pending -> MUST trigger a new fetch (not reuse old pending)
  storage.set("dsh-market-indices:watchlist", JSON.stringify([
    { secid: "1.000001", code: "000001", name: "上证指数", shortName: "上证", digits: 99 },
  ]));
  for (const fn of listeners.get("storage") || []) fn({ key: "dsh-market-indices:watchlist" });
  assert.equal(fetchCalls.length, 2);
  assert.match(fetchCalls[1], /secids=1\.000001$/);

  // Resolve the second (current) request with a valid quote
  deferreds[1]({
    ok: true,
    status: 200,
    json: async () => ({
      quotes: [{ secid: "1.000001", code: "000001", name: "上证指数", price: 3350.123456789, changePercent: 1.25, source: "eastmoney" }],
      degraded: false,
      stale: false,
    }),
  });
  await new Promise((r) => setTimeout(r, 10));

  // Verify clamped digits (99 -> 8) formats without RangeError and stale is not set yet
  const tree2 = registeredComponent();
  const rowChangeBefore = findByClass(tree2, "dsh-market-row-change")[0];
  assert.equal(rowChangeBefore.children[0], "+1.25%");
  const sourceBefore = findByClass(tree2, "dsh-market-source")[0];
  assert.equal(sourceBefore.children[0], "dfcf");

  // Trigger failed refresh -> cached quotes must be marked stale and source summary gets "*"
  failNext = true;
  const ticker2 = findByClass(tree2, "dsh-market-ticker")[0];
  ticker2.props.onClick({ preventDefault() {}, stopPropagation() {} });
  await new Promise((r) => setTimeout(r, 10));

  const tree3 = registeredComponent();
  const rowChangeAfter = findByClass(tree3, "dsh-market-row-change")[0];
  assert.equal(rowChangeAfter.children[0], "+1.25%*");
  const sourceAfter = findByClass(tree3, "dsh-market-source")[0];
  assert.equal(sourceAfter.children[0], "dfcf*");

  for (const c of effectCleanups) c();
});
