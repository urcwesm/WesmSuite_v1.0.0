'use strict';

(function () {
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  globalThis.__URC_BROWSER_KIND__ = /Edg\//i.test(ua) ? 'edge' : 'chrome';

  if (typeof globalThis.chrome === 'undefined') {
    return;
  }

  const c = globalThis.chrome;
  const listenerMap = new WeakMap();

  const wrapTabs = {
    query: (queryInfo) => c.tabs.query(queryInfo || {}),
    get: (tabId) => c.tabs.get(tabId),
    update: (tabId, props) => c.tabs.update(tabId, props || {}),
    sendMessage: (tabId, message, options) =>
      new Promise((resolve, reject) => {
        try {
          const cb = (resp) => {
            if (c.runtime && c.runtime.lastError) {
              reject(new Error(c.runtime.lastError.message || 'sendMessage failed'));
              return;
            }
            resolve(resp);
          };
          if (options && typeof options === 'object') {
            c.tabs.sendMessage(tabId, message, options, cb);
          } else {
            c.tabs.sendMessage(tabId, message, cb);
          }
        } catch (err) {
          reject(err);
        }
      }),
    executeScript: (tabId, details) => {
      if (!c.scripting || typeof c.scripting.executeScript !== 'function') {
        return Promise.reject(new Error('chrome.scripting.executeScript unavailable'));
      }
      const target = {
        tabId,
        allFrames: Boolean(details && details.allFrames),
      };
      const files = details && details.file ? [details.file] : [];
      return c.scripting.executeScript({ target, files });
    },
    onActivated: c.tabs.onActivated,
    onUpdated: c.tabs.onUpdated,
  };

  const wrapRuntime = {
    sendMessage: (message) =>
      new Promise((resolve, reject) => {
        try {
          c.runtime.sendMessage(message, (resp) => {
            if (c.runtime && c.runtime.lastError) {
              reject(new Error(c.runtime.lastError.message || 'runtime.sendMessage failed'));
              return;
            }
            resolve(resp);
          });
        } catch (err) {
          reject(err);
        }
      }),
    onMessage: {
      addListener: (fn) => {
        if (typeof fn !== 'function') return;
        const wrapped = (msg, sender, sendResponse) => {
          try {
            const res = fn(msg, sender, sendResponse);
            if (res && typeof res.then === 'function') {
              res.then(
                (val) => {
                  try {
                    sendResponse(val);
                  } catch {}
                },
                (err) => {
                  try {
                    sendResponse({
                      ok: false,
                      error: err && err.message ? err.message : String(err),
                    });
                  } catch {}
                }
              );
              return true;
            }
            if (res === true) return true;
            return undefined;
          } catch {
            return undefined;
          }
        };
        listenerMap.set(fn, wrapped);
        c.runtime.onMessage.addListener(wrapped);
      },
      removeListener: (fn) => {
        const wrapped = listenerMap.get(fn);
        if (wrapped) {
          c.runtime.onMessage.removeListener(wrapped);
          listenerMap.delete(fn);
        }
      },
    },
  };

  const wrapStorageLocal = {
    get: (keys) => c.storage.local.get(keys),
    set: (items) => c.storage.local.set(items),
    remove: (keys) => c.storage.local.remove(keys),
  };

  const actionApi = c.action || c.browserAction;
  const wrapAction = {
    setBadgeText: (details) => actionApi.setBadgeText(details),
    setBadgeBackgroundColor: (details) => actionApi.setBadgeBackgroundColor(details),
  };

  globalThis.browser = {
    tabs: wrapTabs,
    windows: c.windows,
    storage: { local: wrapStorageLocal },
    runtime: wrapRuntime,
    browserAction: wrapAction,
    action: wrapAction,
  };
})();
