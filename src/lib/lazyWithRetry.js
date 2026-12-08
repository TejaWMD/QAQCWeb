import { lazy } from "react";

const RELOAD_STORAGE_KEY = "wmg_lazy_reload_ts";
const RELOAD_COOLDOWN_MS = 15_000;

function isDynamicImportError(err) {
  const msg = String(err?.message || err || "");
  return (
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg) ||
    /Outdated Optimize Dep/i.test(msg) ||
    /ChunkLoadError/i.test(msg)
  );
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Wraps React.lazy with automatic retry (handles Vite dev 504 dep re-optimization
// and transient network drops) and a guarded one-time reload if a stale chunk
// remains unreachable after a deploy or dev server restart.
export function lazyWithRetry(importer) {
  return lazy(async () => {
    const delays = [300, 750];
    let lastError;

    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (!isDynamicImportError(err)) throw err;
        if (attempt < delays.length) {
          await wait(delays[attempt]);
        }
      }
    }

    if (typeof window !== "undefined") {
      try {
        const lastReload = Number(sessionStorage.getItem(RELOAD_STORAGE_KEY) || "0");
        if (Date.now() - lastReload > RELOAD_COOLDOWN_MS) {
          sessionStorage.setItem(RELOAD_STORAGE_KEY, String(Date.now()));
          window.location.reload();
          // Keep Suspense pending while browser reloads so ErrorBoundary never flashes
          return new Promise(() => {});
        }
      } catch {
        // Ignore storage restrictions
      }
    }

    throw lastError;
  });
}
