/* BuildSlateDE Session Token Auth Bootstrap (v0.7.41)
 * Loaded first before all other scripts so every /api/* request carries the per-session
 * X-BuildSlate-Token header and missing-token 401 errors surface as "Missing session token".
 */
(() => {
  "use strict";

  const origFetch = window.fetch ? window.fetch.bind(window) : null;
  let sessionToken = "";
  let cookieSynced = false;
  let cookieSyncPromise = null;
  let bootstrapPromise = null;
  let lastMissingNoticeAt = 0;
  const missingListeners = new Set();

  try {
    if (typeof window.__BUILDSLATE_TOKEN__ === "string" && window.__BUILDSLATE_TOKEN__.trim()) {
      sessionToken = window.__BUILDSLATE_TOKEN__.trim();
      try {
        delete window.__BUILDSLATE_TOKEN__;
      } catch {
        window.__BUILDSLATE_TOKEN__ = "";
      }
    }
  } catch {}

  function notifyMissingToken(msg) {
    const now = Date.now();
    if (now - lastMissingNoticeAt < 3500) return;
    lastMissingNoticeAt = now;
    const text = msg || "Missing session token";
    missingListeners.forEach((fn) => {
      try {
        fn(text);
      } catch {}
    });
  }

  function isLocalApiUrl(input) {
    try {
      const raw = typeof input === "string"
        ? input
        : (input && typeof input.url === "string" ? input.url : String(input || ""));
      if (!raw) return false;
      const u = new URL(raw, window.location.origin);
      if (u.origin !== window.location.origin) return false;
      return u.pathname.startsWith("/api/") || u.pathname === "/library.js";
    } catch {
      return false;
    }
  }

  function isAuthInternalUrl(input) {
    try {
      const raw = typeof input === "string"
        ? input
        : (input && typeof input.url === "string" ? input.url : String(input || ""));
      const u = new URL(raw, window.location.origin);
      return u.origin === window.location.origin && (
        u.pathname === "/api/auth/token" || u.pathname === "/api/auth/session-cookie"
      );
    } catch {
      return false;
    }
  }

  async function syncSessionCookie(force = false) {
    if (!origFetch || !sessionToken) return false;
    if (cookieSynced && !force) return true;
    if (cookieSyncPromise) return cookieSyncPromise;
    cookieSyncPromise = (async () => {
      try {
        const resp = await origFetch("/api/auth/session-cookie", {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            "X-BuildSlate-Token": sessionToken,
          },
          body: "{}",
        });
        if (resp && resp.ok) {
          cookieSynced = true;
          return true;
        }
      } catch {
        cookieSynced = false;
      } finally {
        cookieSyncPromise = null;
      }
      return false;
    })();
    return cookieSyncPromise;
  }

  async function ensureToken() {
    if (sessionToken) {
      if (!cookieSynced) await syncSessionCookie();
      return sessionToken;
    }
    if (!origFetch) return "";
    if (!bootstrapPromise) {
      bootstrapPromise = (async () => {
        try {
          const r = await origFetch("/api/auth/token", {
            method: "GET",
            credentials: "same-origin",
            headers: { Accept: "application/json" },
          });
          if (r.ok) {
            const j = await r.json().catch(() => null);
            if (j && j.ok && typeof j.token === "string" && j.token.trim()) {
              sessionToken = j.token.trim();
              cookieSynced = true;
              return sessionToken;
            }
          }
        } catch {}
        return "";
      })().finally(() => {
        bootstrapPromise = null;
      });
    }
    return bootstrapPromise;
  }

  if (sessionToken) {
    syncSessionCookie();
  } else {
    ensureToken();
  }

  const buildSlateFetch = origFetch
    ? async function buildSlateFetch(input, init) {
        if (!isLocalApiUrl(input) || isAuthInternalUrl(input)) {
          return origFetch(input, init);
        }

        const tok = sessionToken || await ensureToken();
        const nextInit = Object.assign({}, init || {});
        nextInit.credentials = "same-origin";

        let headers;
        if (input instanceof Request) {
          headers = new Headers(input.headers);
          if (init && init.headers) {
            new Headers(init.headers).forEach((v, k) => headers.set(k, v));
          }
        } else {
          headers = new Headers((init && init.headers) || undefined);
        }
        if (tok && !headers.has("X-BuildSlate-Token")) {
          headers.set("X-BuildSlate-Token", tok);
        }
        nextInit.headers = headers;

        const resp = await origFetch(input, nextInit);
        if (resp && resp.status === 401) {
          try {
            const cloned = resp.clone();
            const data = await cloned.json().catch(() => null);
            if (data && (data.code === "MISSING_SESSION_TOKEN" || /missing session token/i.test(String(data.error || "")))) {
              notifyMissingToken(data.error || "Missing session token");
            }
          } catch {}
        }
        return resp;
      }
    : null;

  if (buildSlateFetch) {
    let patched = false;
    try {
      const desc = Object.getOwnPropertyDescriptor(window, "fetch");
      if (!desc || desc.writable || (desc.set && typeof desc.set === "function")) {
        window.fetch = buildSlateFetch;
        patched = window.fetch === buildSlateFetch;
      }
      if (!patched && (!desc || desc.configurable)) {
        Object.defineProperty(window, "fetch", {
          value: buildSlateFetch,
          writable: true,
          configurable: true,
          enumerable: desc ? Boolean(desc.enumerable) : true,
        });
        patched = true;
      }
    } catch {
      try {
        Object.defineProperty(window, "fetch", {
          value: buildSlateFetch,
          writable: true,
          configurable: true,
        });
      } catch {}
    }
  }

  function formatApiError(response, data, fallback) {
    if (data && typeof data === "object") {
      if (data.code === "MISSING_SESSION_TOKEN") {
        return data.error || "Missing session token";
      }
      if (typeof data.error === "string" && data.error.trim()) {
        return data.error.trim();
      }
    }
    if (response && response.status === 401) {
      return "Missing session token";
    }
    return fallback || "Request failed";
  }

  window.BuildSlateAuth = {
    hasToken: () => Boolean(sessionToken),
    ensureReady: ensureToken,
    syncCookie: async (force = true) => {
      const tok = sessionToken || await ensureToken();
      if (!tok) return false;
      return syncSessionCookie(Boolean(force));
    },
    fetch: buildSlateFetch || origFetch,
    formatApiError,
    onMissingToken: (fn) => {
      if (typeof fn === "function") missingListeners.add(fn);
      return () => missingListeners.delete(fn);
    },
  };
})();
