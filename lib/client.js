window.__ModuleLoader__.load({
  id: "@lidaiyue/dsh-market-indices",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;

    let React = require("react");
    if (React === null || typeof React !== "object") throw new Error("dsh-market-indices: react is unavailable");
    if (React.useState === undefined && React.default !== undefined && typeof React.default === "object") React = React.default;

    const STATUS_PATH = "/plugins/dsh-market-indices/status";
    const RESOLVE_PATH = "/plugins/dsh-market-indices/resolve";
    const MAX_WATCHLIST = 30;
    const REFRESH_MS = 15_000;
    const ROTATE_MS = 3_000;
    const WATCH_KEY = "dsh-market-indices:watchlist";
    const LEGACY_DISPLAY_KEY = "dsh-market-indices:display";
    const REFRESH_KEY = "dsh-market-indices:auto-refresh";
    const QUOTE_PAGE = "https://quote.eastmoney.com/unify/r/";
    const DEFAULT_WATCHLIST = [
      { id: "shanghai", secid: "1.000001", code: "000001", name: "上证指数", shortName: "上证", digits: 2, tencent: "sh000001" },
      { id: "chinext", secid: "0.399006", code: "399006", name: "创业板指", shortName: "创业", digits: 2, tencent: "sz399006" },
      { id: "hang-seng", secid: "100.HSI", code: "HSI", name: "恒生指数", shortName: "恒生", digits: 2, tencent: "hkHSI" },
      { id: "nasdaq", secid: "100.NDX", code: "NDX", name: "纳斯达克", shortName: "纳指", digits: 2, tencent: "us.IXIC" },
      { id: "sp500", secid: "100.SPX", code: "SPX", name: "标普500", shortName: "标普", digits: 2, tencent: "us.INX" },
    ];
    const CSS = [
      ".dsh-market-indices { display:inline-flex; align-items:center; min-width:0; }",
      ".dsh-market-hover { position:relative; display:inline-flex; align-items:center; }",
      ".dsh-market-ticker { box-sizing:border-box; display:flex; align-items:center; justify-content:center; width:112px; margin:0; padding:4px 6px; border:1px solid var(--dsw-alias-border-l2); border-radius:7px; background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); font:inherit; font-size:12px; font-weight:600; line-height:16px; text-align:center; cursor:pointer; position:relative; z-index:1; transition:background-color .12s, border-color .12s, transform .08s, opacity .12s; }",
      ".dsh-market-ticker:hover { z-index:2; background:var(--dsw-alias-interactive-bg-hover); }",
      ".dsh-market-ticker:active { transform:translateY(1px); background:var(--dsw-alias-bg-layer-2); }",
      ".dsh-market-ticker:focus-visible { z-index:2; outline:2px solid var(--dsw-alias-brand-primary); outline-offset:1px; }",
      ".dsh-market-ticker[data-busy=true] { opacity:.72; cursor:progress; }",
      ".dsh-market-ticker[data-busy=true]:active { transform:none; }",
      ".dsh-market-ticker-text { display:flex; align-items:center; justify-content:center; gap:4px; width:100%; min-width:0; overflow:hidden; white-space:nowrap; font-variant-numeric:tabular-nums; }",
      ".dsh-market-ticker-name { color:var(--dsw-alias-label-secondary); font-weight:500; min-width:0; overflow:hidden; text-overflow:ellipsis; }",
      ".dsh-market-ticker-value { flex:none; font-weight:600; }",
      ".dsh-market-ticker[data-trend=up] .dsh-market-ticker-value { color:var(--dsw-alias-state-error-primary, #e34b4b); }",
      ".dsh-market-ticker[data-trend=down] .dsh-market-ticker-value { color:var(--dsw-alias-state-success-primary, #159957); }",
      ".dsh-market-ticker-muted { color:var(--dsw-alias-label-secondary); font-weight:500; }",

      ".dsh-market-panel { display:none; position:absolute; top:calc(100% + 6px); right:0; z-index:50; width:320px; padding:6px; border:1px solid var(--dsw-alias-border-l2); border-radius:8px; background:var(--dsw-alias-bg-layer-1); box-shadow:0 4px 16px rgba(0,0,0,.18); color:var(--dsw-alias-label-primary); }",
      ".dsh-market-panel::before { content:''; position:absolute; left:0; right:0; top:-7px; height:8px; }",
      ".dsh-market-hover:hover .dsh-market-panel, .dsh-market-hover:focus-within .dsh-market-panel, .dsh-market-panel:hover, .dsh-market-hover[data-pinned=true] .dsh-market-panel { display:block; }",
      ".dsh-market-list { display:flex; flex-direction:column; gap:1px; }",
      ".dsh-market-empty { padding:8px 6px; color:var(--dsw-alias-label-secondary); font-size:11px; line-height:16px; text-align:center; }",
      ".dsh-market-row { display:grid; grid-template-columns:12px minmax(0,1fr) auto auto 22px 16px; align-items:center; gap:6px; min-height:24px; padding:2px; border-radius:5px; font-size:12px; line-height:16px; cursor:grab; }",
      ".dsh-market-row:hover { background:var(--dsw-alias-interactive-bg-hover); }",
      ".dsh-market-row[data-dragging=true] { opacity:.55; cursor:grabbing; }",
      ".dsh-market-handle { display:flex; align-items:center; justify-content:center; width:12px; height:16px; color:var(--dsw-alias-label-secondary); font-size:11px; line-height:16px; letter-spacing:-1px; user-select:none; cursor:grab; }",
      ".dsh-market-rotate { box-sizing:border-box; display:inline-block; position:relative; width:22px; height:14px; padding:0; border:0; border-radius:7px; background:var(--dsw-alias-border-l2); cursor:pointer; }",
      ".dsh-market-rotate::after { content:''; position:absolute; top:2px; left:2px; width:10px; height:10px; border-radius:50%; background:var(--dsw-alias-bg-layer-1); transition:transform .12s; }",
      ".dsh-market-rotate[aria-pressed=true] { background:var(--dsw-alias-brand-primary, #3b82f6); }",
      ".dsh-market-rotate[aria-pressed=true]::after { transform:translateX(8px); }",
      ".dsh-market-autorefresh[aria-pressed=true] .dsh-market-rotate { background:var(--dsw-alias-brand-primary, #3b82f6); }",
      ".dsh-market-autorefresh[aria-pressed=true] .dsh-market-rotate::after { transform:translateX(8px); }",

      ".dsh-market-row-name { display:flex; align-items:baseline; gap:6px; min-width:0; overflow:hidden; white-space:nowrap; color:inherit; text-decoration:none; }",
      ".dsh-market-row-name:hover .dsh-market-row-name-text { text-decoration:underline; }",
      ".dsh-market-row-name-text { min-width:0; overflow:hidden; text-overflow:ellipsis; }",
      ".dsh-market-row-code { flex:none; color:var(--dsw-alias-label-secondary); font-size:11px; font-variant-numeric:tabular-nums; }",
      ".dsh-market-row-price { font-variant-numeric:tabular-nums; color:var(--dsw-alias-label-secondary); white-space:nowrap; }",
      ".dsh-market-row-change { font-variant-numeric:tabular-nums; font-weight:600; text-align:right; white-space:nowrap; min-width:4.25em; }",
      ".dsh-market-row[data-trend=up] .dsh-market-row-change { color:var(--dsw-alias-state-error-primary, #e34b4b); }",
      ".dsh-market-row[data-trend=down] .dsh-market-row-change { color:var(--dsw-alias-state-success-primary, #159957); }",
      ".dsh-market-row-muted { color:var(--dsw-alias-label-secondary); font-weight:500; }",
      ".dsh-market-remove { width:16px; height:16px; padding:0; border:0; border-radius:4px; background:transparent; color:var(--dsw-alias-label-secondary); font-size:14px; line-height:16px; cursor:pointer; }",
      ".dsh-market-remove:hover { background:var(--dsw-alias-interactive-bg-hover); color:var(--dsw-alias-label-primary); }",

      ".dsh-market-source { box-sizing:border-box; flex:none; min-width:34px; padding:0 4px; border-radius:4px; color:var(--dsw-alias-label-secondary); font-size:10px; line-height:16px; letter-spacing:.02em; text-align:center; white-space:nowrap; font-variant-numeric:tabular-nums; }",
      ".dsh-market-source[data-source=tx], .dsh-market-source[data-source*=\"tx\"] { background:var(--dsw-alias-interactive-bg-hover); }",
      ".dsh-market-add { display:flex; align-items:center; gap:6px; margin-top:4px; padding:6px 2px 2px; border-top:1px solid var(--dsw-alias-border-l2); }",
      ".dsh-market-add-input { box-sizing:border-box; flex:1; min-width:0; height:24px; margin:0; padding:0 8px; border:1px solid var(--dsw-alias-border-l2); border-radius:5px; background:transparent; color:inherit; font:inherit; font-size:12px; line-height:22px; }",
      ".dsh-market-add-input:focus { outline:1px solid var(--dsw-alias-brand-primary); outline-offset:0; }",
      ".dsh-market-add-btn { box-sizing:border-box; flex:none; height:24px; margin:0; padding:0 8px; border:1px solid var(--dsw-alias-border-l2); border-radius:5px; background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-secondary); font:inherit; font-size:12px; line-height:22px; cursor:pointer; }",
      ".dsh-market-add-btn:hover { color:var(--dsw-alias-label-primary); background:var(--dsw-alias-interactive-bg-hover); }",
      ".dsh-market-add-btn:disabled { opacity:.55; cursor:progress; }",
      ".dsh-market-autorefresh { display:flex; align-items:center; gap:4px; flex:none; margin:0; padding:0; border:0; background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; cursor:pointer; }",
      ".dsh-market-autorefresh-label { font-size:11px; line-height:16px; white-space:nowrap; }",
      ".dsh-market-autorefresh:hover { color:var(--dsw-alias-label-primary); }",
      ".dsh-market-hint { padding:2px 6px 0; font-size:11px; line-height:16px; color:var(--dsw-alias-label-secondary); }",
      ".dsh-market-hint[data-kind=error] { color:var(--dsw-alias-state-error-primary); }",
      ".dsh-market-hint[data-kind=source] { color:var(--dsw-alias-label-secondary); font-style:italic; }",
      ".dsh-market-matches { display:flex; flex-direction:column; gap:1px; margin-top:4px; }",
      ".dsh-market-match { display:flex; align-items:center; justify-content:space-between; gap:8px; width:100%; min-height:24px; margin:0; padding:2px 6px; border:0; border-radius:5px; background:transparent; color:inherit; font:inherit; font-size:12px; line-height:16px; text-align:left; cursor:pointer; }",
      ".dsh-market-match:hover { background:var(--dsw-alias-interactive-bg-hover); }",
      ".dsh-market-match-name { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }",
      ".dsh-market-match-meta { flex:none; color:var(--dsw-alias-label-secondary); font-size:11px; white-space:nowrap; }",
    ].join("\n");

    const SHORT_NAMES = Object.fromEntries(DEFAULT_WATCHLIST.map((item) => [item.secid, item.shortName]));
    const listeners = new Set();
    // 面板底部的来源简称：dfcf=东方财富，tx=腾讯；有兜底或有旧数据时加 * 表示不是一次干净的主源刷新。
    const SOURCE_SHORT = { eastmoney: "dfcf", tencent: "tx" };
    const SOURCE_FULL = { eastmoney: "东方财富", tencent: "腾讯" };
    const SOURCE_ERROR_TEXT = {
      blocked: "行情源被拦截",
      unreachable: "行情源不可达",
      empty: "行情源无数据",
      unsupported: "行情源无此品种",
      error: "行情源出错",
    };
    const SECID_RE = /^\d{1,3}\.[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/;
    let cachedQuotes = [];
    let lastBody = null;
    let pending;
    let pendingKey = "";
    let requestSeq = 0;
    let lastSourceError = "";

    function notify() {
      listeners.forEach((fn) => { try { fn(); } catch {} });
    }

    function clampDigits(value) {
      if (!Number.isInteger(value)) return undefined;
      return Math.min(8, Math.max(0, value));
    }

    function strOr(value, fallback) {
      return typeof value === "string" && value !== "" ? value : fallback;
    }

    function normalizeItem(item) {
      if (!item || typeof item !== "object" || typeof item.secid !== "string" || !SECID_RE.test(item.secid)) return null;
      const known = DEFAULT_WATCHLIST.find((entry) => entry.secid === item.secid);
      const code = strOr(item.code, known?.code || item.secid.split(".").slice(1).join("."));
      return {
        id: strOr(item.id, known?.id || item.secid),
        secid: item.secid,
        code,
        name: strOr(item.name, known?.name || code || item.secid),
        shortName: strOr(item.shortName, known?.shortName),
        digits: clampDigits(item.digits) ?? known?.digits,
        tencent: strOr(item.tencent, known?.tencent),
        rotate: item.rotate !== false,
      };
    }

    function sourceErrorLabel(sourceError, fallback) {
      const reason = SOURCE_ERROR_TEXT[sourceError?.kind];
      return reason ? `${reason} · ${fallback}` : fallback;
    }

    function sourceSummary(quotes, body) {
      const sources = [...new Set(quotes.map((quote) => quote.source).filter((kind) => SOURCE_SHORT[kind]))];
      if (!sources.length) return { text: "--", title: "暂无行情来源" };
      const degraded = sources.length > 1 || !!body?.degraded || !!body?.stale;
      return {
        text: `${sources.map((kind) => SOURCE_SHORT[kind]).join("+")}${degraded ? "*" : ""}`,
        title: `${degraded ? "非主源刷新，可能不是最新" : "当前行情来源"}：${sources.map((kind) => SOURCE_FULL[kind]).join(" + ")}`,
      };
    }

    function setSourceError(message) {
      const next = String(message ?? "");
      if (next === lastSourceError) return;
      lastSourceError = next;
      notify();
    }

    function mergeItems(items) {
      const seen = new Set();
      return items.filter((item) => {
        if (seen.has(item.secid)) return false;
        seen.add(item.secid);
        return true;
      });
    }

    function readWatchlist() {
      try {
        const stored = JSON.parse(localStorage.getItem(WATCH_KEY) || "null");
        if (Array.isArray(stored)) return mergeItems(stored.map(normalizeItem).filter(Boolean)).slice(0, MAX_WATCHLIST);
      } catch {}
      try {
        const legacy = JSON.parse(localStorage.getItem(LEGACY_DISPLAY_KEY) || "null");
        if (Array.isArray(legacy)) {
          const extras = legacy
            .map((id) => DEFAULT_WATCHLIST.find((item) => item.id === id))
            .filter(Boolean);
          const items = mergeItems([DEFAULT_WATCHLIST[0], ...extras]).slice(0, MAX_WATCHLIST);
          if (items.length) return items.map((item) => ({ ...item }));
        }
      } catch {}
      return DEFAULT_WATCHLIST.map((item) => ({ ...item }));
    }

    let watchlist = readWatchlist();

    function updateWatchlist(next) {
      watchlist = mergeItems(next.map(normalizeItem).filter(Boolean)).slice(0, MAX_WATCHLIST);
      try { localStorage.setItem(WATCH_KEY, JSON.stringify(watchlist)); } catch {}
      notify();
    }

    function moveWatchlistItem(fromSecid, toSecid) {
      const from = watchlist.findIndex((item) => item.secid === fromSecid);
      const to = watchlist.findIndex((item) => item.secid === toSecid);
      if (from < 0 || to < 0 || from === to) return;
      const next = watchlist.slice();
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      updateWatchlist(next);
    }

    const REFRESH_DEFAULT = true;
    function readAutoRefresh() {
      try {
        const stored = localStorage.getItem(REFRESH_KEY);
        if (stored === "0") return false;
        if (stored === "1") return true;
      } catch {}
      return REFRESH_DEFAULT;
    }
    let autoRefresh = readAutoRefresh();
    let autoRefreshTimer;
    function updateAutoRefresh(next) {
      const enabled = !!next;
      if (enabled === autoRefresh) {
        syncAutoRefreshTimer();
        return;
      }
      autoRefresh = enabled;
      try { localStorage.setItem(REFRESH_KEY, autoRefresh ? "1" : "0"); } catch {}
      syncAutoRefreshTimer();
      if (autoRefresh && document.visibilityState !== "hidden") load(false);
      notify();
    }

    function quotePageUrl(quote) {
      if (!quote || !quote.secid) return "";
      return QUOTE_PAGE + encodeURIComponent(quote.secid);
    }

    function statusUrl() {
      const url = new URL(STATUS_PATH, window.location.origin);
      if (watchlist.length) url.searchParams.set("secids", watchlist.map((item) => item.secid).join(","));
      return url;
    }

    function watchlistKey() {
      return [...new Set(watchlist.map((item) => item.secid))].sort().join(",");
    }

    async function load(refresh) {
      if (!watchlist.length) {
        requestSeq += 1;
        pending = undefined;
        pendingKey = "";
        cachedQuotes = [];
        lastBody = null;
        setSourceError("");
        notify();
        return cachedQuotes;
      }
      const key = watchlistKey();
      if (pending && !refresh && pendingKey === key) return pending;
      const seq = ++requestSeq;
      pendingKey = key;
      const requestUrl = statusUrl();
      const run = (async () => {
        const fetchOptions = { headers: { Accept: "application/json" }, cache: "no-store" };
        if (refresh) fetchOptions.headers["x-dsh-market-indices-refresh"] = "1";
        if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
          fetchOptions.signal = AbortSignal.timeout(15_000);
        }
        const response = await fetch(requestUrl, fetchOptions);
        const body = await response.json().catch(() => ({}));
        if (seq !== requestSeq) return cachedQuotes;
        if (!response.ok) throw new Error(sourceErrorLabel(body.sourceError, body.error || `HTTP ${response.status}`));
        const quotes = Array.isArray(body.quotes) ? body.quotes : [];
        cachedQuotes = quotes.map((quote) => body.stale ? { ...quote, stale: true, staleError: sourceErrorLabel(body.sourceError, body.error) } : quote);
        lastBody = { degraded: !!body.degraded, stale: !!body.stale };
        setSourceError(body.degraded ? "备用行情源" : "");
        notify();
        return cachedQuotes;
      })().catch((error) => {
        if (seq !== requestSeq) return cachedQuotes;
        const message = String(error?.message ?? error).slice(0, 120);
        if (cachedQuotes.length) {
          cachedQuotes = cachedQuotes.map((quote) => ({ ...quote, stale: true, staleError: message }));
          lastBody = { ...(lastBody || {}), stale: true };
          lastSourceError = message;
          notify();
        } else {
          cachedQuotes = watchlist.map((item) => ({ ...item, error: message }));
          notify();
        }
        return cachedQuotes;
      }).finally(() => {
        if (pending === run) {
          pending = undefined;
          pendingKey = "";
        }
      });
      pending = run;
      return run;
    }

    function stopAutoRefreshTimer() {
      if (autoRefreshTimer != null) {
        clearInterval(autoRefreshTimer);
        autoRefreshTimer = undefined;
      }
    }

    function syncAutoRefreshTimer() {
      if (autoRefresh && listeners.size > 0) {
        if (autoRefreshTimer == null) {
          autoRefreshTimer = setInterval(() => {
            if (autoRefresh && document.visibilityState !== "hidden") load(false);
          }, REFRESH_MS);
        }
        return;
      }
      stopAutoRefreshTimer();
    }

    function useVersion() {
      const [, update] = React.useState(0);
      React.useEffect(() => {
        const listener = () => update((n) => n + 1);
        listeners.add(listener);
        syncAutoRefreshTimer();
        return () => {
          listeners.delete(listener);
          if (listeners.size === 0) stopAutoRefreshTimer();
        };
      }, []);
    }

    function useSourceError() {
      useVersion();
      return lastSourceError;
    }

    function useAutoRefresh() {
      useVersion();
      return autoRefresh;
    }

    function useQuotes() {
      useVersion();
      React.useEffect(() => {
        if (!(cachedQuotes.length && !autoRefresh)) load(false);
      }, []);
      return cachedQuotes;
    }

    const numberFormats = new Map();
    function formatNumber(value, digits) {
      const number = Number(value);
      if (!Number.isFinite(number)) return "--";
      const safeDigits = Math.min(8, Math.max(0, Number.isInteger(digits) ? digits : 2));
      let format = numberFormats.get(safeDigits);
      if (!format) {
        format = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: safeDigits, maximumFractionDigits: safeDigits });
        numberFormats.set(safeDigits, format);
      }
      return format.format(number);
    }

    function formatPercent(value) {
      if (!Number.isFinite(Number(value))) return "--";
      const sign = Number(value) > 0 ? "+" : "";
      return `${sign}${formatNumber(value, 2)}%`;
    }

    function shortNameOf(quote) {
      if (typeof quote.shortName === "string" && quote.shortName) return quote.shortName;
      if (SHORT_NAMES[quote.secid]) return SHORT_NAMES[quote.secid];
      const raw = String(quote.name || quote.code || "");
      const stripped = raw.replace(/(ETF|LOF|基金).*$/u, "").replace(/(指数|指)$/u, "").trim();
      return (stripped || raw).slice(0, 4) || quote.code || "--";
    }

    function digitsOf(quote) {
      const clamped = clampDigits(quote?.digits);
      if (clamped !== undefined) return clamped;
      return Math.abs(Number(quote?.price)) < 10 ? 3 : 2;
    }

    function trendOf(quote) {
      const value = Number(quote?.changePercent);
      return value > 0 ? "up" : value < 0 ? "down" : "flat";
    }

    function mergeQuotes(quotes) {
      const bySecid = new Map(quotes.map((quote) => [quote.secid, quote]));
      return watchlist.map((item) => {
        const quote = bySecid.get(item.secid);
        return quote ? {
          ...item,
          ...quote,
          code: strOr(item.code, strOr(quote.code, "")),
          name: strOr(item.name, strOr(quote.name, item.code)),
          shortName: strOr(item.shortName, strOr(quote.shortName, undefined)),
          digits: clampDigits(quote.digits) ?? item.digits,
        } : { ...item };
      });
    }

    function QuoteRow(props) {
      const quote = props.quote;
      const error = quote.error;
      const digits = digitsOf(quote);
      const rotating = quote.rotate !== false;
      return React.createElement("div", {
        className: "dsh-market-row",
        draggable: true,
        "data-trend": error ? "flat" : trendOf(quote),
        "data-dragging": props.dragging ? "true" : "false",
        onDragStart: (event) => {
          if (event.target instanceof Element && event.target.closest("button, a")) {
            event.preventDefault();
            return;
          }
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", quote.secid);
          props.onDragStart(quote);
        },
        onDragOver: (event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          props.onDragOver(quote);
        },
        onDrop: (event) => {
          event.preventDefault();
          props.onDragOver(quote);
        },
        onDragEnd: (event) => {
          event.preventDefault();
          props.onDragEnd();
        },
      },
        React.createElement("span", { className: "dsh-market-handle", title: "拖动调整顺序", "aria-hidden": "true" }, "\u22ee\u22ee"),
        React.createElement("a", {
          className: "dsh-market-row-name",
          href: quotePageUrl(quote) || undefined,
          target: "_blank",
          rel: "noopener noreferrer",
          draggable: false,
          title: quote.code ? `${quote.name} ${quote.code}，打开东方财富行情` : `${quote.name}，打开东方财富行情`,
          onMouseDown: (event) => event.stopPropagation(),
          onClick: (event) => event.stopPropagation(),
        },
          React.createElement("span", { className: "dsh-market-row-name-text" }, quote.name),
          quote.code ? React.createElement("span", { className: "dsh-market-row-code" }, quote.code) : null,
        ),
        React.createElement("span", { className: error ? "dsh-market-row-price dsh-market-row-muted" : "dsh-market-row-price" }, error ? "--" : formatNumber(quote.price, digits)),
        React.createElement("span", {
          className: error ? "dsh-market-row-change dsh-market-row-muted" : "dsh-market-row-change",
          title: quote.stale ? `可能不是最新：${quote.staleError || "上游暂不可用"}` : undefined,
        }, error ? "不可用" : `${formatPercent(quote.changePercent)}${quote.stale ? "*" : ""}`),
        React.createElement("button", {
          type: "button",
          className: "dsh-market-rotate",
          title: rotating ? "从轮播中关闭" : "加入轮播",
          "aria-label": rotating ? `关闭${quote.name}的轮播` : `开启${quote.name}的轮播`,
          "aria-pressed": rotating ? "true" : "false",
          onMouseDown: (event) => event.stopPropagation(),
          onClick: (event) => {
            event.preventDefault();
            event.stopPropagation();
            props.onToggle(quote);
          },
        }),
        React.createElement("button", {
          type: "button",
          className: "dsh-market-remove",
          title: "移除",
          "aria-label": `移除${quote.name}`,
          onMouseDown: (event) => event.stopPropagation(),
          onClick: (event) => {
            event.preventDefault();
            event.stopPropagation();
            props.onRemove(quote);
          },
        }, "\u00d7"),
      );
    }

    function AddForm(props) {
      const [query, setQuery] = React.useState("");
      const [busy, setBusy] = React.useState(false);
      const [feedback, setFeedback] = React.useState({ hint: "", kind: "", matches: [] });
      const showFeedback = (hint, kind, matches = []) => setFeedback({ hint, kind, matches });

      function resetHints() {
        setFeedback({ hint: "", kind: "", matches: [] });
      }

      function applyMatch(match) {
        const result = props.onAdd(match);
        if (result === "exists") {
          showFeedback("已在列表中", "");
          return;
        }
        if (result === "limit") {
          showFeedback("最多关注 30 个品种", "error");
          return;
        }
        setQuery("");
        resetHints();
      }

      async function submit(event) {
        event.preventDefault();
        event.stopPropagation();
        const value = query.trim();
        if (!value || busy) return;
        setBusy(true);
        resetHints();
        try {
          const url = new URL(RESOLVE_PATH, window.location.origin);
          url.searchParams.set("q", value);
          const fetchOptions = { headers: { Accept: "application/json" }, cache: "no-store" };
          if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
            fetchOptions.signal = AbortSignal.timeout(15_000);
          }
          const response = await fetch(url, fetchOptions);
          const body = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`);
          const found = Array.isArray(body.matches) ? body.matches : [];
          if (!found.length) {
            showFeedback("未找到对应代码", "error");
            return;
          }
          if (found.length === 1) {
            applyMatch(found[0]);
            return;
          }
          showFeedback("有多条匹配，点选要添加的品种", "", found);
        } catch (error) {
          showFeedback(String(error?.message ?? error).slice(0, 80), "error");
        } finally {
          setBusy(false);
        }
      }

      return React.createElement("form", {
        className: "dsh-market-add-wrap",
        onSubmit: submit,
        onMouseDown: (event) => event.stopPropagation(),
      },
        React.createElement("div", { className: "dsh-market-add" },
          React.createElement("input", {
            className: "dsh-market-add-input",
            value: query,
            placeholder: "输入代码添加",
            maxLength: 40,
            "aria-label": "输入证券代码添加行情",
            onChange: (event) => {
              setQuery(event.target.value);
              if (feedback.hint || feedback.matches.length) resetHints();
            },
          }),
          React.createElement("span", {
            className: "dsh-market-source",
            "data-source": String(props.source || "").replace(/\*$/, ""),
            title: props.sourceTitle || "行情来源",
          }, props.source || "--"),
          React.createElement("button", { type: "submit", className: "dsh-market-add-btn", disabled: busy }, busy ? "..." : "添加"),
          React.createElement("button", {
            type: "button",
            className: "dsh-market-autorefresh",
            title: props.autoRefresh ? "关闭自动刷新" : "开启自动刷新",
            "aria-pressed": props.autoRefresh ? "true" : "false",
            onClick: (event) => {
              event.preventDefault();
              event.stopPropagation();
              props.onToggleRefresh();
            },
          },
            React.createElement("span", { className: "dsh-market-autorefresh-label" }, "刷新"),
            React.createElement("span", { className: "dsh-market-rotate", "aria-hidden": "true" }),
          ),
        ),
        feedback.hint ? React.createElement("div", { className: "dsh-market-hint", "data-kind": feedback.kind }, feedback.hint) : null,
        props.sourceError ? React.createElement("div", { className: "dsh-market-hint", "data-kind": "source", "data-source-error": "true" }, props.sourceError) : null,
        feedback.matches.length ? React.createElement("div", { className: "dsh-market-matches" },
          feedback.matches.map((match) => React.createElement("button", {
            key: match.secid,
            type: "button",
            className: "dsh-market-match",
            onClick: (event) => {
              event.preventDefault();
              event.stopPropagation();
              applyMatch(match);
            },
          },
            React.createElement("span", { className: "dsh-market-match-name" }, match.name),
            React.createElement("span", { className: "dsh-market-match-meta" }, `${match.code} ${match.typeName || ""}`.trim()),
          )),
        ) : null,
      );
    }

    function MarketIndices() {
      const quotes = useQuotes();
      const auto = useAutoRefresh();
      const sourceError = useSourceError();
      const items = mergeQuotes(quotes);
      const hoverRef = React.useRef(null);
      const dragSecidRef = React.useRef("");
      const draggingRef = React.useRef(false);
      const [paused, setPaused] = React.useState(false);
      const [hidden, setHidden] = React.useState(() => typeof document !== "undefined" && document.hidden);
      const [dragging, setDragging] = React.useState(false);
      const [index, setIndex] = React.useState(0);
      const [busy, setBusy] = React.useState(false);
      const carouselItems = items.filter((item) => item.rotate !== false);

      React.useEffect(() => {
        if (typeof document === "undefined") return undefined;
        const onVis = () => setHidden(document.hidden);
        document.addEventListener("visibilitychange", onVis);
        return () => document.removeEventListener("visibilitychange", onVis);
      }, []);

      React.useEffect(() => {
        if (paused || dragging || hidden || carouselItems.length <= 1) return undefined;
        const timer = setInterval(() => {
          setIndex((current) => (current + 1) % carouselItems.length);
        }, ROTATE_MS);
        return () => clearInterval(timer);
      }, [paused, dragging, hidden, carouselItems.length]);

      React.useEffect(() => {
        if (index >= carouselItems.length) setIndex(0);
      }, [index, carouselItems.length]);

      const summary = sourceSummary(items, lastBody);
      const current = carouselItems[Math.min(index, Math.max(carouselItems.length - 1, 0))] || null;
      const trend = current && !current.error ? trendOf(current) : "flat";

      function addItem(match) {
        if (watchlist.some((item) => item.secid === match.secid)) return "exists";
        if (watchlist.length >= MAX_WATCHLIST) return "limit";
        updateWatchlist([...watchlist, match]);
        load(true);
        return "added";
      }

      function removeItem(quote) {
        updateWatchlist(watchlist.filter((item) => item.secid !== quote.secid));
        load(false);
      }

      function toggleRotate(quote) {
        updateWatchlist(watchlist.map((item) => (
          item.secid === quote.secid ? { ...item, rotate: item.rotate === false } : item
        )));
      }

      function startDrag(quote) {
        dragSecidRef.current = quote.secid;
        draggingRef.current = true;
        setDragging(true);
        setPaused(true);
      }

      function dragOver(quote) {
        const from = dragSecidRef.current;
        if (!from || from === quote.secid) return;
        moveWatchlistItem(from, quote.secid);
      }

      function endDrag() {
        dragSecidRef.current = "";
        draggingRef.current = false;
        setDragging(false);
        if (!hoverRef.current?.matches(":hover")) setPaused(false);
      }

      return React.createElement("span", { className: "dsh-market-indices" },
        React.createElement("span", {
          className: "dsh-market-hover",
          ref: hoverRef,
          "data-pinned": dragging ? "true" : "false",
          onMouseEnter: () => setPaused(true),
          onMouseLeave: () => { if (!draggingRef.current) setPaused(false); },
          onFocusCapture: () => setPaused(true),
          onBlurCapture: (event) => {
            const root = hoverRef.current;
            if (root && event.relatedTarget && root.contains(event.relatedTarget)) return;
            setPaused(false);
          },
        },
          React.createElement("button", {
            type: "button",
            className: "dsh-market-ticker",
            "data-trend": trend,
            "data-busy": busy ? "true" : "false",
            "aria-label": current ? `${current.name} ${current.stale ? "可能不是最新" : ""}${current.error || formatPercent(current.changePercent)}，悬浮查看全部，点击刷新` : "暂无行情，悬浮添加",
            title: current ? `${current.name} ${current.error || `${formatNumber(current.price, digitsOf(current))} ${formatPercent(current.changePercent)}`}` : "悬浮添加行情",
            onMouseDown: (event) => event.stopPropagation(),
            onClick: (event) => {
              event.preventDefault();
              event.stopPropagation();
              if (busy || !watchlist.length) return;
              setBusy(true);
              load(true).finally(() => setBusy(false));
            },
          },
            React.createElement("span", { className: "dsh-market-ticker-text" },
              current
                ? React.createElement(React.Fragment, null,
                  React.createElement("span", { className: "dsh-market-ticker-name" }, shortNameOf(current)),
                  React.createElement("span", { className: current.error ? "dsh-market-ticker-value dsh-market-ticker-muted" : "dsh-market-ticker-value" }, current.error ? "--" : `${formatPercent(current.changePercent)}${current.stale ? "*" : ""}`),
                )
                : React.createElement("span", { className: "dsh-market-ticker-muted" }, "行情"),
            ),
          ),
          React.createElement("div", { className: "dsh-market-panel", role: "region", "aria-label": "市场行情" },
            items.length
              ? React.createElement("div", { className: "dsh-market-list" },
                items.map((quote) => React.createElement(QuoteRow, {
                  key: quote.secid,
                  quote,
                  dragging: dragging && dragSecidRef.current === quote.secid,
                  onRemove: removeItem,
                  onToggle: toggleRotate,
                  onDragStart: startDrag,
                  onDragOver: dragOver,
                  onDragEnd: endDrag,
                })),
              )
              : React.createElement("div", { className: "dsh-market-empty" }, "还没有行情，输入代码添加"),
            React.createElement(AddForm, {
              onAdd: addItem,
              autoRefresh: auto,
              onToggleRefresh: () => updateAutoRefresh(!autoRefresh),
              sourceError,
              source: summary.text,
              sourceTitle: summary.title,
            }),
          ),
        ),
      );
    }

    function apply(ctx) {
      const slots = ctx.get("slots");
      if (!slots) return;
      const styleTag = document.createElement("style");
      styleTag.dataset.plugin = "dsh-market-indices";
      styleTag.textContent = CSS;
      document.head.appendChild(styleTag);
      ctx.effect(() => {
        const onStorage = (event) => {
          if (event.key === WATCH_KEY) {
            watchlist = readWatchlist();
            notify();
            if (autoRefresh && document.visibilityState !== "hidden") load(false);
          } else if (event.key === REFRESH_KEY) {
            autoRefresh = readAutoRefresh();
            syncAutoRefreshTimer();
            notify();
          }
        };
        window.addEventListener("storage", onStorage);
        return () => {
          window.removeEventListener("storage", onStorage);
          stopAutoRefreshTimer();
          requestSeq += 1;
          pending = undefined;
          pendingKey = "";
          if (styleTag.isConnected) styleTag.remove();
        };
      });
      ctx.effect(() => slots.inject("conversation.session.header.utilities", () => slots.register(
        { name: "conversation.session.header.utilities", id: "dsh-market-indices", order: -19, label: () => "市场行情" },
        MarketIndices,
      )));
    }

    exports.apply = apply;
    exports.inject = ["slots"];
    exports.name = "dsh-market-indices-client";
    return module.exports;
  },
});
