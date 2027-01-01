/* global browser */
'use strict';

const EXTENSION_VERSION = '1.9.33';
const BROWSER_LABEL =
  typeof navigator !== 'undefined' && /Edg\//i.test(navigator.userAgent || '')
    ? 'Edge'
    : 'Chrome';
const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:47821';
const MPI_TITLE_RE = /-\s*MPI\s*-/i;
const MPI_URL_RE = /iemop\.ph/i;
const UPLOAD_POPUP_RE = /Upload\s*(&|and)\s*Submit/i;
const POLL_INTERVAL_MS = 1200;
const DEFAULT_KEEP_ALIVE_INTERVAL_MS = 300000;

let pollTimer = null;
let isPolling = false;
let pollStartedAt = 0;
let isProcessingJob = false;
let activeJobId = '';
let jobStartedAt = 0;
let isScrapingData = false;
let scrapeStartedAt = 0;
let keepAliveEnabledFromApp = false;
let keepAliveIntervalMs = DEFAULT_KEEP_ALIVE_INTERVAL_MS;
let lastKeepAliveRunAt = 0;
let isKeepAliveRunning = false;
let lastKeepAliveStatus = null;

const state = {
  bridgeUrl: DEFAULT_BRIDGE_URL,
  connected: false,
  mpiTabOpen: false,
  mpiTabTitle: '',
  uploadIconSaved: false,
  bidTabSaved: false,
  lastMessage: 'Waiting for URC-WESM Suite...',
  lastFileName: '',
  lastUpdatedAt: null,
};

async function loadSettings() {
  try {
    const res = await browser.storage.local.get([
      'bridgeUrl',
      'uploadIconSelector',
      'bidTabSelector',
      'lastKeepAliveRunAt',
      'lastKeepAliveStatus',
    ]);
    if (res && typeof res.bridgeUrl === 'string' && res.bridgeUrl.trim()) {
      state.bridgeUrl = res.bridgeUrl.trim().replace(/\/+$/, '');
    } else {
      state.bridgeUrl = DEFAULT_BRIDGE_URL;
    }
    state.uploadIconSaved = Boolean(res && res.uploadIconSelector);
    state.bidTabSaved = Boolean(res && res.bidTabSelector);
    if (res && typeof res.lastKeepAliveRunAt === 'number' && Number.isFinite(res.lastKeepAliveRunAt)) {
      lastKeepAliveRunAt = res.lastKeepAliveRunAt;
    }
    if (res && res.lastKeepAliveStatus && typeof res.lastKeepAliveStatus === 'object') {
      lastKeepAliveStatus = res.lastKeepAliveStatus;
    }
  } catch {
    state.bridgeUrl = DEFAULT_BRIDGE_URL;
  }
}

async function findAllMpiTabs() {
  const tabs = await browser.tabs.query({});
  const matched = tabs.filter((t) => {
    const isLogon = typeof t.url === 'string' && /\/logon\.do\b/i.test(t.url);
    if (isLogon) return false;
    const titleMatch = typeof t.title === 'string' && MPI_TITLE_RE.test(t.title);
    const urlMatch = typeof t.url === 'string' && MPI_URL_RE.test(t.url);
    return titleMatch || urlMatch;
  });
  matched.sort((a, b) => {
    const aTitle = typeof a.title === 'string' && MPI_TITLE_RE.test(a.title) ? 1 : 0;
    const bTitle = typeof b.title === 'string' && MPI_TITLE_RE.test(b.title) ? 1 : 0;
    if (aTitle !== bTitle) return bTitle - aTitle;
    const aActive = a.active ? 1 : 0;
    const bActive = b.active ? 1 : 0;
    return bActive - aActive;
  });
  return matched;
}

async function findMpiTab() {
  const all = await findAllMpiTabs();
  return (
    all.find((t) => typeof t.title === 'string' && MPI_TITLE_RE.test(t.title)) ||
    all[0] ||
    null
  );
}

function updateBadge() {
  if (!state.connected) {
    browser.browserAction.setBadgeText({ text: 'OFF' });
    browser.browserAction.setBadgeBackgroundColor({ color: '#64748B' });
  } else if (state.mpiTabOpen) {
    browser.browserAction.setBadgeText({ text: 'OK' });
    browser.browserAction.setBadgeBackgroundColor({ color: '#059669' });
  } else {
    browser.browserAction.setBadgeText({ text: 'NO' });
    browser.browserAction.setBadgeBackgroundColor({ color: '#D97706' });
  }
}

async function postJson(url, payload) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function reportJobResult(result) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const ok = await postJson(`${state.bridgeUrl}/api/mpi-bridge/result`, result);
      if (ok && ok.ok) break;
    } catch {
      // retry transient report error
    }
    if (attempt < 3) {
      await new Promise((r) => setTimeout(r, 400 * attempt));
    }
  }
  state.lastMessage = result.message || (result.ok ? 'Attached successfully.' : 'Attach failed.');
  if (result.fileName) state.lastFileName = result.fileName;
  state.lastUpdatedAt = new Date().toISOString();
}

function withTimeout(promise, timeoutMs, fallbackValue = null) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(fallbackValue), timeoutMs)),
  ]);
}

async function ensureContentScriptInjected(tabId) {
  try {
    await withTimeout(
      browser.tabs.executeScript(tabId, { file: 'content.js', allFrames: true }),
      4000,
      null
    );
    return true;
  } catch {
    return false;
  }
}

async function sendToTab(tabId, message, timeoutMs = 22000) {
  const trySend = async () => {
    try {
      const topRes = await withTimeout(
        browser.tabs.sendMessage(tabId, message, { frameId: 0 }),
        timeoutMs,
        null
      );
      if (topRes && (topRes.ok || topRes.handledByFrame)) return topRes;
    } catch {}
    try {
      return await withTimeout(browser.tabs.sendMessage(tabId, message), timeoutMs, null);
    } catch {
      return null;
    }
  };

  let res = await trySend();
  if (!res) {
    // Tab was likely already open before extension loaded/reloaded or navigated cleanly; inject content.js automatically
    const injected = await ensureContentScriptInjected(tabId);
    if (injected) {
      await new Promise((r) => setTimeout(r, 120));
      res = await trySend();
    }
  }
  return res;
}

async function tryAttachInPopupsAndFrames(job, mpiTabId, existingTabIds, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastAttachError = null;
  while (Date.now() < deadline) {
    const tabs = await browser.tabs.query({});
    const candidates = tabs.filter(
      (t) =>
        typeof t.id === 'number' &&
        (t.id === mpiTabId ||
          !existingTabIds.has(t.id) ||
          (typeof t.url === 'string' && /iemop\.ph/i.test(t.url)) ||
          (typeof t.title === 'string' && (UPLOAD_POPUP_RE.test(t.title) || /upload|submit|bid/i.test(t.title))))
    );
    for (const tab of candidates) {
      try {
        let res = await withTimeout(
          browser.tabs.sendMessage(tab.id, { type: 'URC_ATTACH_FILE_ONLY', job }),
          3000,
          null
        );
        if (!res) {
          await ensureContentScriptInjected(tab.id);
          res = await withTimeout(
            browser.tabs.sendMessage(tab.id, { type: 'URC_ATTACH_FILE_ONLY', job }),
            3000,
            null
          );
        }
        if (res && res.ok) return res;
        if (res && res.code === 'ATTACH_FAILED') lastAttachError = res;
      } catch {
        // tab may have no content script yet
      }
    }
    await new Promise((r) => setTimeout(r, 320));
  }
  return lastAttachError;
}

async function processPendingJob(job, mpiTab) {
  if (!job || !job.jobId) return;
  if (isProcessingJob) {
    if (Date.now() - jobStartedAt < 35000) return;
    isProcessingJob = false;
    activeJobId = '';
  }
  isProcessingJob = true;
  activeJobId = job.jobId;
  jobStartedAt = Date.now();
  try {
    // Briefly wait if a Compliance scrape or Keep-Alive ping is finishing so we never collide on the same tab
    const scrapeWaitUntil = Date.now() + 4000;
    while (isScrapingData && Date.now() < scrapeWaitUntil) {
      await new Promise((r) => setTimeout(r, 150));
    }

    if (!mpiTab || typeof mpiTab.id !== 'number') {
      await reportJobResult({
        jobId: job.jobId,
        ok: false,
        code: 'MPI_NOT_OPEN',
        fileName: job.fileName,
        message:
          `No open ${BROWSER_LABEL} window with - MPI - in the title was found. Please open it in ${BROWSER_LABEL} first.`,
      });
      return;
    }

    const tabsBefore = await browser.tabs.query({});
    const existingTabIds = new Set(tabsBefore.map((t) => t.id));

    // Also check if an Upload & Submit popup is already open right now
    const existingPopup = tabsBefore.find(
      (t) => typeof t.id === 'number' && typeof t.title === 'string' && UPLOAD_POPUP_RE.test(t.title)
    );
    if (existingPopup) {
      const popupRes = await sendToTab(existingPopup.id, { type: 'URC_ATTACH_FILE_ONLY', job });
      if (popupRes && popupRes.ok) {
        await reportJobResult({
          jobId: job.jobId,
          ok: true,
          code: 'ATTACHED',
          fileName: job.fileName,
          message: popupRes.message,
        });
        return;
      }
    }

    // If 2+ MPI tabs are open (e.g., 1 Compliance, 1 Bid/Offer), prefer the tab already on Bid/Offer,
    // then any tab that actually has the Bid/Offer menu tab. With 1 MPI tab, switch it to Bid/Offer automatically.
    let targetTab = mpiTab;
    let orderedTabs = [mpiTab];
    try {
      const allMpiTabs = await findAllMpiTabs();
      if (allMpiTabs.length > 1) {
        const preferred = [];
        const secondary = [];
        const others = [];
        for (const candidate of allMpiTabs) {
          if (typeof candidate.id !== 'number') continue;
          const st = await sendToTab(candidate.id, { type: 'URC_CHECK_BID_OFFER_STATE' }, 2500);
          if (st && st.ok && (st.onBidOffer || st.hasUploadBtn)) {
            preferred.push(candidate);
          } else if (st && st.ok && st.hasBidTab) {
            secondary.push(candidate);
          } else {
            others.push(candidate);
          }
        }
        orderedTabs = [...preferred, ...secondary, ...others];
        if (orderedTabs.length > 0) targetTab = orderedTabs[0];
      }
    } catch {}

    let res = await sendToTab(targetTab.id, { type: 'URC_ATTACH_MPI_XML', job }, 22000);

    // If clicking Bid/Offer triggered a full page reload inside the MPI tab, wait for reload and retry once
    if (!res) {
      const reloadDeadline = Date.now() + 6000;
      while (Date.now() < reloadDeadline) {
        await new Promise((r) => setTimeout(r, 400));
        try {
          const info = await browser.tabs.get(targetTab.id);
          if (info && info.status === 'complete') break;
        } catch {
          break;
        }
      }
      await ensureContentScriptInjected(targetTab.id);
      await new Promise((r) => setTimeout(r, 250));
      res = await sendToTab(targetTab.id, { type: 'URC_ATTACH_MPI_XML', job }, 22000);
    }

    // If multiple MPI tabs are open and the first tab didn't expose Upload Bid (e.g. a secondary view), try the next tab
    if (orderedTabs.length > 1 && (!res || (!res.ok && !res.clickedUploadIcon && res.code === 'INPUT_NOT_FOUND'))) {
      for (const altTab of orderedTabs.slice(1)) {
        if (!altTab || typeof altTab.id !== 'number') continue;
        const altRes = await sendToTab(altTab.id, { type: 'URC_ATTACH_MPI_XML', job }, 16000);
        if (altRes && (altRes.ok || altRes.clickedUploadIcon)) {
          targetTab = altTab;
          res = altRes;
          break;
        }
      }
    }

    if (res && res.ok) {
      try {
        await browser.tabs.update(targetTab.id, { active: true });
      } catch {}
      await reportJobResult({
        jobId: job.jobId,
        ok: true,
        code: res.code || 'ATTACHED',
        fileName: job.fileName,
        message: res.message || `Attached ${job.fileName} in ${BROWSER_LABEL}! Stopped safely before Submit.`,
      });
      return;
    }

    // If clicking the Upload Bid icon opened a separate popup window OR dynamically loaded an iframe/modal
    if (res && res.clickedUploadIcon) {
      const popupAttach = await tryAttachInPopupsAndFrames(job, targetTab.id, existingTabIds, 10000);
      if (popupAttach && popupAttach.ok) {
        try {
          await browser.tabs.update(targetTab.id, { active: true });
        } catch {}
        await reportJobResult({
          jobId: job.jobId,
          ok: true,
          code: 'ATTACHED',
          fileName: job.fileName,
          message: popupAttach.message,
        });
        return;
      }
      if (popupAttach && popupAttach.code === 'ATTACH_FAILED') {
        await reportJobResult({
          jobId: job.jobId,
          ok: false,
          code: 'ATTACH_FAILED',
          fileName: job.fileName,
          message: popupAttach.message,
        });
        return;
      }
      const tabsAfter = await browser.tabs.query({});
      const tabTitles = tabsAfter
        .map((t) => (t.title || '').trim())
        .filter((t) => t && /mpi|upload|submit|bid|wesm/i.test(t))
        .slice(0, 4)
        .join(' | ');
      const clickedNote = res.clickedInfo ? ` [${res.clickedInfo}]` : '';
      await reportJobResult({
        jobId: job.jobId,
        ok: false,
        code: 'INPUT_NOT_FOUND',
        fileName: job.fileName,
        message: `Clicked the Upload Bid icon${clickedNote}, but no file upload input appeared.\nOpen windows: ${tabTitles || 'none'}\nIf the upload window opened, click the extension icon → "Copy Selectors" and share it so we can match it exactly.`,
      });
      return;
    }

    await reportJobResult({
      jobId: job.jobId,
      ok: false,
      code: (res && res.code) || 'INPUT_NOT_FOUND',
      fileName: job.fileName,
      message:
        (res && res.message) ||
        'Could not find the icon-only Upload Bid button. Open the extension popup → "Pick Upload Bid Icon", click that icon once, and retry.',
    });
  } catch (err) {
    await reportJobResult({
      jobId: job.jobId,
      ok: false,
      code: 'ATTACH_ERROR',
      fileName: job.fileName,
      message: err && err.message ? err.message : String(err),
    });
  } finally {
    isProcessingJob = false;
    activeJobId = '';
  }
}

async function reportScrapeResult(payload) {
  try {
    await postJson(`${state.bridgeUrl}/api/mpi-bridge/scrape-result`, payload);
  } catch {
    // ignore transient error
  }
}

function parseBgTimeMinutes(text) {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  const m = cleaned.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!m) return null;
  let hh = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  const ap = (m[4] || '').toLowerCase();
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || mm < 0 || mm > 59) return null;
  if (ap === 'am') {
    if (hh === 12) hh = 0;
  } else if (ap === 'pm') {
    if (hh < 12) hh += 12;
  }
  if (hh === 24 && mm === 0) return 1440;
  if (hh < 0 || hh > 23) return null;
  return hh * 60 + mm;
}

function getBgControlCtx(el, doc) {
  const parts = [el.name, el.id, el.getAttribute?.('aria-label'), el.getAttribute?.('placeholder')];
  if (el.id && doc) {
    try {
      const lbl = doc.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lbl) parts.push(lbl.textContent);
    } catch {}
  }
  const td = el.closest?.('td, th');
  if (td) {
    parts.push(td.textContent);
    if (td.previousElementSibling) parts.push(td.previousElementSibling.textContent);
  }
  return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

function formatBgDateForInput(el, now, ctx) {
  const cur = String(el.value || '').trim();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const type = String(el.type || '').toLowerCase();
  if (type === 'date' || /^\d{4}-\d{2}-\d{2}$/.test(cur)) return `${yyyy}-${mm}-${dd}`;
  if (/^\d{4}\/\d{2}\/\d{2}$/.test(cur)) return `${yyyy}/${mm}/${dd}`;
  if (/^\d{2}-\d{2}-\d{4}$/.test(cur)) {
    return /\bdd[-/]mm\b/i.test(ctx) ? `${dd}-${mm}-${yyyy}` : `${mm}-${dd}-${yyyy}`;
  }
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(cur)) {
    return /\bdd[-/]mm\b/i.test(ctx) ? `${dd}/${mm}/${yyyy}` : `${mm}/${dd}/${yyyy}`;
  }
  return `${mm}/${dd}/${yyyy}`;
}

function formatBgMinutesForInput(el, mins, now) {
  const cur = String(el.value || '').trim();
  const type = String(el.type || '').toLowerCase();
  const clamped = Math.max(0, Math.min(1440, mins));
  let hh24 = Math.floor(clamped / 60);
  const mm = clamped % 60;
  const pad2 = (n) => String(n).padStart(2, '0');
  if (type === 'time') {
    if (hh24 === 24) {
      hh24 = 23;
      return `23:55`;
    }
    return `${pad2(hh24)}:${pad2(mm)}`;
  }
  if (/\b(am|pm)\b/i.test(cur) || /(\d{1,2}):\d{2}\s*(am|pm)\b/i.test(cur)) {
    const isPm = hh24 >= 12 && hh24 < 24;
    const h12 = hh24 % 12 === 0 ? 12 : hh24 % 12;
    const space = /\d\s+(am|pm)/i.test(cur) ? ' ' : '';
    const ampm = /[A-Z]{2}/.test(cur) ? (isPm ? 'PM' : 'AM') : isPm ? 'pm' : 'am';
    return `${hh24 === 0 || hh24 === 24 ? 12 : h12}:${pad2(mm)}${space}${ampm}`;
  }
  if (/^\d{2}:\d{2}:\d{2}$/.test(cur)) return `${pad2(hh24)}:${pad2(mm)}:00`;
  return `${pad2(hh24)}:${pad2(mm)}`;
}

function getBgTableCellText(c) {
  const txt = String(c.textContent || '').replace(/\s+/g, ' ').trim();
  if (txt) return txt;
  try {
    const box = c.querySelector('input[type="checkbox"], input[type="radio"]');
    if (box) return box.checked ? 'Yes' : 'No';
    const aria = c.querySelector('[aria-checked]');
    if (aria) return aria.getAttribute('aria-checked') === 'true' ? 'Yes' : 'No';
    const img = c.querySelector('img');
    if (img) {
      const alt = String(img.getAttribute('alt') || img.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
      if (alt) return alt;
      const src = String(img.getAttribute('src') || '').toLowerCase();
      if (/check|tick|yes|true|flag|warn|breach|red|alert/.test(src)) return 'Yes';
      if (/cross|no|false|unchecked|empty|blank/.test(src)) return 'No';
    }
  } catch {}
  return '';
}

function extractBgComplianceFromDoc(doc) {
  const intervalRe = /interval\s*end|end\s*interval|end\s*time|delivery\s*interval|^interval$/i;
  const dotRe = /market\s*dot|\bdot\b|dispatch\s*target/i;
  const actualRe = /actual\s*(output|gen|generation|export|mw)|\bactual\b/i;
  const probableBreachRe =
    /probable\s*breach(?:\s*(?:flag|status|ind(?:icator)?))?|prob\.?\s*breach|\bbreach\s*flag\b/i;
  const nonComplianceRe =
    /non[-\s]*compli?an(?:ce|t)(?:\s*(?:flag|counter|cnt|count|status|ind(?:icator)?))?|\bnc\s*(?:flag|counter|cnt)\b|\bnon[-\s]*comp\b/i;
  const probationRe =
    /\bprobation(?:ary)?(?:\s*(?:flag|counter|cnt|count|status|ind(?:icator)?))?|\bprob\.?\s*(?:flag|counter|cnt)\b/i;
  const subFlagCounterRe =
    /^(?:flag|flg|counter|count|cnt|status|ind(?:icator)?|streak|no\.?|number|y\/n)$/i;
  const tables = Array.from(doc.querySelectorAll('table'));
  let bestPoints = [];
  let bestCols = null;
  let bestScore = null;
  for (const tbl of tables) {
    const rowEls = Array.from(tbl.rows || tbl.querySelectorAll('tr')).slice(0, 360);
    const grid = [];
    let nextId = 1;
    let maxCols = 0;
    for (let r = 0; r < rowEls.length; r++) {
      const cellEls = Array.from(rowEls[r].children).filter(
        (c) => c.tagName === 'TD' || c.tagName === 'TH'
      );
      if (!grid[r]) grid[r] = [];
      let c = 0;
      for (const el of cellEls) {
        while (grid[r][c] !== undefined) c++;
        if (c >= 48) break;
        const colSpan = Math.min(24, Math.max(1, parseInt(el.getAttribute('colspan') || '1', 10) || 1));
        const rowSpan = Math.min(12, Math.max(1, parseInt(el.getAttribute('rowspan') || '1', 10) || 1));
        const text = getBgTableCellText(el);
        const id = nextId++;
        for (let dr = 0; dr < rowSpan; dr++) {
          if (r + dr >= 360) break;
          if (!grid[r + dr]) grid[r + dr] = [];
          for (let dc = 0; dc < colSpan; dc++) {
            if (c + dc >= 48) break;
            if (grid[r + dr][c + dc] === undefined) grid[r + dr][c + dc] = { text, id };
            if (c + dc + 1 > maxCols) maxCols = c + dc + 1;
          }
        }
        c += colSpan;
      }
    }
    const compact = grid.filter((row) => row && row.some((cell) => cell && cell.text));
    for (let startRow = 0; startRow < Math.min(5, compact.length); startRow++) {
      const maxDepth = Math.min(3, compact.length - startRow - 1);
      for (let depth = 1; depth <= maxDepth; depth++) {
        const cells = Array.from({ length: maxCols }, (_, ci) => {
          const parts = [];
          const seen = new Set();
          for (let rr = startRow; rr < startRow + depth; rr++) {
            const cell = compact[rr]?.[ci];
            if (!cell || seen.has(cell.id)) continue;
            seen.add(cell.id);
            if (cell.text && (parts.length === 0 || parts[parts.length - 1].toLowerCase() !== cell.text.toLowerCase())) {
              parts.push(cell.text);
            }
          }
          return parts.join(' ');
        });
        let intervalCol = -1;
        let dotCol = -1;
        let actualCol = -1;
        let probableBreachCol = -1;
        const ncCols = [];
        const prCols = [];
        const used = new Set();
        for (let i = 0; i < cells.length; i++) {
          const h = cells[i];
          if (!h || h.length > 120) continue;
          if (intervalCol === -1 && intervalRe.test(h)) { intervalCol = i; used.add(i); }
          else if (probableBreachCol === -1 && probableBreachRe.test(h)) { probableBreachCol = i; used.add(i); }
          else if (nonComplianceRe.test(h)) { ncCols.push(i); used.add(i); }
          else if (probationRe.test(h)) { prCols.push(i); used.add(i); }
          else if (dotCol === -1 && dotRe.test(h)) { dotCol = i; used.add(i); }
          else if (actualCol === -1 && actualRe.test(h)) { actualCol = i; used.add(i); }
        }
        if (intervalCol < 0 || (dotCol < 0 && actualCol < 0)) continue;
        if (ncCols.length === 1 && !used.has(ncCols[0] + 1) && subFlagCounterRe.test(cells[ncCols[0] + 1] || '')) {
          ncCols.push(ncCols[0] + 1);
          used.add(ncCols[0] + 1);
        }
        if (prCols.length === 1 && !used.has(prCols[0] + 1) && subFlagCounterRe.test(cells[prCols[0] + 1] || '')) {
          prCols.push(prCols[0] + 1);
          used.add(prCols[0] + 1);
        }
        const joinMulti = (row, idxs) => {
          if (idxs.length === 0) return '';
          if (idxs.length === 1) return row[idxs[0]] || '';
          const vals = idxs.map((ci) => row[ci] || '');
          return vals.every((v) => !v) ? '' : vals.map((v) => v || '-').join(' / ');
        };
        const pts = [];
        let nonEmptyFlags = 0;
        for (const gRow of compact.slice(startRow + depth)) {
          const row = Array.from({ length: maxCols }, (_, ci) => (gRow[ci] ? gRow[ci].text : ''));
          const intervalEnd = row[intervalCol] || '';
          if (!intervalEnd || intervalEnd.length > 48 || /^(total|average|avg|sum|min|max|interval\s*end)$/i.test(intervalEnd)) continue;
          const dRaw = dotCol >= 0 ? parseFloat(String(row[dotCol] || '').replace(/,/g, '').replace(/\s*mw\b/gi, '')) : NaN;
          const aRaw = actualCol >= 0 ? parseFloat(String(row[actualCol] || '').replace(/,/g, '').replace(/\s*mw\b/gi, '')) : NaN;
          const marketDot = Number.isFinite(dRaw) ? dRaw : null;
          const actualOutput = Number.isFinite(aRaw) ? aRaw : null;
          if (marketDot !== null || actualOutput !== null) {
            const probableBreach = probableBreachCol >= 0 ? row[probableBreachCol] || '' : '';
            const nonCompliance = joinMulti(row, ncCols);
            const probation = joinMulti(row, prCols);
            if (probableBreach) nonEmptyFlags++;
            if (nonCompliance) nonEmptyFlags++;
            if (probation) nonEmptyFlags++;
            pts.push({ intervalEnd, marketDot, actualOutput, probableBreach, nonCompliance, probation });
          }
        }
        const extraCols = (probableBreachCol >= 0 ? 1 : 0) + Math.min(2, ncCols.length) + Math.min(2, prCols.length);
        const isBetter =
          !bestScore ||
          pts.length > bestScore.rowCount ||
          (pts.length === bestScore.rowCount && nonEmptyFlags > bestScore.nonEmptyFlags) ||
          (pts.length === bestScore.rowCount && nonEmptyFlags === bestScore.nonEmptyFlags && extraCols > bestScore.extraCols);
        if (pts.length > 0 && isBetter) {
          bestPoints = pts;
          bestScore = { rowCount: pts.length, nonEmptyFlags, extraCols };
          bestCols = {
            intervalHeader: cells[intervalCol] || 'Interval End',
            dotHeader: dotCol >= 0 ? cells[dotCol] || 'Market DOT' : 'Market DOT',
            actualHeader: actualCol >= 0 ? cells[actualCol] || 'Actual Output' : 'Actual Output',
            probableBreachHeader:
              probableBreachCol >= 0 ? cells[probableBreachCol] || 'Probable Breach Flag' : 'Probable Breach Flag',
            nonComplianceHeader:
              ncCols.length > 1 ? 'Non-Compliance (Flag / Counter)' : ncCols.length === 1 ? cells[ncCols[0]] || 'Non-Compliance' : 'Non-Compliance',
            probationHeader:
              prCols.length > 1 ? 'Probation (Flag / Counter)' : prCols.length === 1 ? cells[prCols[0]] || 'Probation' : 'Probation',
          };
        }
      }
    }
  }
  return { points: bestPoints, columns: bestCols };
}

async function tryBackgroundComplianceFetch(targetDateStr = '', targetTimeStr = '') {
  try {
    const stored = await browser.storage.local.get(['lastComplianceUrl', 'lastMpiUrl']);
    const candidates = [stored?.lastComplianceUrl, stored?.lastMpiUrl].filter(
      (u) => typeof u === 'string' && /^https?:\/\//i.test(u) && !/\/logon\.do\b/i.test(u)
    );
    const seen = new Set();

    const liveNow = new Date();
    let targetDateObj = liveNow;
    const dm = String(targetDateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dm) {
      targetDateObj = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), 12, 0, 0, 0);
    }
    let customMin = null;
    const tc = String(targetTimeStr || '').trim();
    if (/^24:00$/.test(tc)) customMin = 1440;
    else {
      const tm = tc.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
      if (tm) customMin = Number(tm[1]) * 60 + Number(tm[2]);
    }

    for (const url of candidates) {
      if (seen.has(url)) continue;
      seen.add(url);
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 5000);
      try {
        const res = await fetch(url, { method: 'GET', credentials: 'include', signal: ctrl.signal });
        clearTimeout(t);
        if (!res.ok || /\/logon\.do\b/i.test(res.url || '')) continue;
        const html = await res.text();
        if (!html || /\/logon\.do\b|j_username|password/i.test(html.slice(0, 1500))) continue;
        const doc = new DOMParser().parseFromString(html, 'text/html');
        let finalExtracted = extractBgComplianceFromDoc(doc);
        let finalUrl = res.url || url;
        let finalTitle = String(doc.title || '').trim();
        let appliedDate = '';
        let appliedMarketEndTime = '';

        const now = targetDateObj;
        const rawMin = liveNow.getHours() * 60 + liveNow.getMinutes();
        const ceilEndMin =
          customMin !== null
            ? customMin
            : Math.min(1440, Math.max(5, Math.ceil((rawMin + 0.001) / 5) * 5));

        const forms = Array.from(doc.querySelectorAll('form'));
        for (const form of forms) {
          const controls = Array.from(form.querySelectorAll('input, select')).filter((el) => !el.disabled);
          let dateEl = null;
          let endTimeEl = null;
          for (const el of controls) {
            const type = (el.type || 'text').toLowerCase();
            if (el.tagName === 'INPUT' && ['hidden', 'submit', 'button', 'image', 'reset', 'file'].includes(type)) continue;
            const ctx = getBgControlCtx(el, doc);
            if (!dateEl && el.tagName === 'INPUT' && !/birth|created|modified|expiry/i.test(ctx)) {
              if (type === 'date' || /date|delivery\s*day|trading\s*day/i.test(ctx) || /^\d{4}[-/]\d{2}[-/]\d{2}$|^\d{1,2}[-/]\d{1,2}[-/]\d{4}$/.test(String(el.value || '').trim())) {
                dateEl = el;
              }
            }
            if ((el.tagName === 'SELECT' || ['text', 'time', 'search', ''].includes(type)) && !/start\s*time|market\s*start|from\s*time/i.test(ctx)) {
              if (/market\s*end\s*time|end\s*time|interval\s*end|to\s*time/i.test(ctx)) {
                endTimeEl = el;
              }
            }
          }
          if (!dateEl && !endTimeEl) continue;

          const params = new URLSearchParams();
          let nextDateVal = '';
          let nextTimeVal = '';
          if (dateEl) {
            nextDateVal = formatBgDateForInput(dateEl, now, getBgControlCtx(dateEl, doc));
            appliedDate = nextDateVal;
          }
          if (endTimeEl) {
            if (endTimeEl.tagName === 'SELECT') {
              let bestOpt = null;
              let bestDiff = Infinity;
              for (const opt of Array.from(endTimeEl.options || [])) {
                const m = parseBgTimeMinutes(opt.textContent || opt.value || '');
                if (m === null) continue;
                const d = Math.abs(m - ceilEndMin);
                if (d < bestDiff) {
                  bestDiff = d;
                  bestOpt = opt;
                }
              }
              if (bestOpt) {
                nextTimeVal = bestOpt.value;
                appliedMarketEndTime = String(bestOpt.textContent || bestOpt.value || '').trim();
              }
            } else {
              nextTimeVal = formatBgMinutesForInput(endTimeEl, ceilEndMin, now);
              appliedMarketEndTime = nextTimeVal;
            }
          }

          for (const el of controls) {
            if (!el.name) continue;
            const type = (el.type || '').toLowerCase();
            if (['submit', 'button', 'image', 'reset', 'file'].includes(type)) continue;
            if ((type === 'checkbox' || type === 'radio') && !el.checked) continue;
            if (el === dateEl && nextDateVal) params.append(el.name, nextDateVal);
            else if (el === endTimeEl && nextTimeVal !== '') params.append(el.name, nextTimeVal);
            else if (el.tagName === 'SELECT') {
              const sel = Array.from(el.options || []).find((o) => o.selected) || el.options?.[0];
              if (sel) params.append(el.name, sel.value);
            } else params.append(el.name, el.value ?? '');
          }

          const dateNeedsSubmit = Boolean(dateEl && nextDateVal && String(dateEl.value || '').trim() !== nextDateVal);
          const timeNeedsSubmit = Boolean(endTimeEl && nextTimeVal && String(endTimeEl.value || '').trim() !== String(nextTimeVal));
          let submittedOk = false;

          const rawAction = form.getAttribute('action') || finalUrl;
          let actionUrl = finalUrl;
          try { actionUrl = new URL(rawAction, finalUrl).href; } catch {}
          if (new URL(actionUrl).origin === new URL(finalUrl).origin) {
            const method = (form.getAttribute('method') || 'GET').toUpperCase();
            const ctrl2 = new AbortController();
            const t2 = setTimeout(() => ctrl2.abort(), 5000);
            let res2;
            if (method === 'POST') {
              res2 = await fetch(actionUrl, {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
                body: params.toString(),
                signal: ctrl2.signal,
              });
            } else {
              const u = new URL(actionUrl);
              for (const [k, v] of params.entries()) u.searchParams.set(k, v);
              res2 = await fetch(u.href, { method: 'GET', credentials: 'include', signal: ctrl2.signal });
            }
            clearTimeout(t2);
            if (res2 && res2.ok && !/\/logon\.do\b/i.test(res2.url || '')) {
              const html2 = await res2.text();
              const doc2 = new DOMParser().parseFromString(html2, 'text/html');
              const posted = extractBgComplianceFromDoc(doc2);
              if (posted.points.length > 0) {
                finalExtracted = posted;
                finalUrl = res2.url || actionUrl;
                finalTitle = String(doc2.title || finalTitle).trim();
                submittedOk = true;
              }
            }
          }
          if ((dateNeedsSubmit || timeNeedsSubmit) && !submittedOk) {
            finalExtracted = { points: [], columns: null };
          }
          break;
        }

        if (finalExtracted.points.length > 0) {
          return {
            ok: true,
            url: finalUrl,
            title: finalTitle,
            appliedDate,
            appliedMarketEndTime,
            compliancePoints: finalExtracted.points,
            complianceColumns: finalExtracted.columns,
          };
        }
      } catch {
        clearTimeout(t);
      }
    }
  } catch {}
  return null;
}

async function processScrapeJob(scrapeJob) {
  if (!scrapeJob || !scrapeJob.jobId) return;
  if (isScrapingData) {
    if (Date.now() - scrapeStartedAt < 32000) return;
    isScrapingData = false;
  }
  isScrapingData = true;
  scrapeStartedAt = Date.now();
  try {
    const mpiTabs = await findAllMpiTabs();
    if (mpiTabs.length === 0) {
      // Do NOT run background fetch() from moz-extension:// when no MPI tab is open:
      // Firefox opens a separate TLS context and repeatedly asks for the client certificate.
      await reportScrapeResult({
        jobId: scrapeJob.jobId,
        ok: false,
        message: `No open MPI URL tabs found in ${BROWSER_LABEL}. Keep 1 logged-in MPI tab open (on any page) so your certificate session stays active.`,
        browserTabs: [],
      });
      return;
    }

    if (scrapeJob.mode === 'keepalive') {
      const kaRes = await runKeepAliveAcrossMpiTabs(mpiTabs);
      await reportScrapeResult({
        jobId: scrapeJob.jobId,
        ok: kaRes.ok,
        mode: 'keepalive',
        method: kaRes.method,
        serverHit: kaRes.serverHit,
        loginRequired: kaRes.loginRequired,
        capturedAt: kaRes.at,
        browserTabs: [],
      });
      return;
    }

    if (scrapeJob.mode === 'prepare_nomination_view') {
      let chosenTab = mpiTabs[0];
      for (const tab of mpiTabs) {
        if (typeof tab.id !== 'number') continue;
        try {
          const check = await sendToTab(tab.id, { type: 'URC_CHECK_BID_OFFER_STATE' });
          if (check && check.onBidOffer) {
            chosenTab = tab;
            break;
          }
          if (check && check.hasBidTab) {
            chosenTab = tab;
          }
        } catch {
          // try next tab
        }
      }

      if (!chosenTab || typeof chosenTab.id !== 'number') {
        await reportScrapeResult({
          jobId: scrapeJob.jobId,
          ok: false,
          mode: 'prepare_nomination_view',
          message: `No open - MPI - tab found in ${BROWSER_LABEL}.`,
          browserTabs: [],
        });
        return;
      }

      // Focus the Firefox window and activate the chosen MPI tab so it appears on screen
      if (typeof chosenTab.windowId === 'number') {
        try {
          const winNow = await browser.windows.get(chosenTab.windowId);
          await browser.windows.update(chosenTab.windowId, {
            state: winNow && winNow.state === 'minimized' ? 'normal' : undefined,
            focused: true,
          });
        } catch {}
      }
      try {
        await browser.tabs.update(chosenTab.id, { active: true });
      } catch {}
      await new Promise((r) => setTimeout(r, 220));

      let prepRes = await sendToTab(chosenTab.id, {
        type: 'URC_PREPARE_NOMINATION_VIEW',
        targetDate: scrapeJob.targetDate || '',
      }, 29000);

      // If clicking Bid/Offer or changing the Date/Nominations caused a full page reload or
      // the controls weren't ready yet, wait for tab completion and re-run cleanly (up to 2 retries).
      const shouldRetryPrep = (res) => {
        if (!res || !res.ok) return true;
        if (res.loginRequired) return false;
        if (res.errorCode === 'date_not_available') return false;
        return !res.dateMatched || !res.nominationFound;
      };
      for (let retry = 0; retry < 2 && shouldRetryPrep(prepRes); retry++) {
        const reloadDeadline = Date.now() + 8000;
        while (Date.now() < reloadDeadline) {
          await new Promise((r) => setTimeout(r, 350));
          try {
            const info = await browser.tabs.get(chosenTab.id);
            if (info && info.status === 'complete') break;
          } catch {
            break;
          }
        }
        await ensureContentScriptInjected(chosenTab.id);
        await new Promise((r) => setTimeout(r, 450));
        prepRes = await sendToTab(chosenTab.id, {
          type: 'URC_PREPARE_NOMINATION_VIEW',
          targetDate: scrapeJob.targetDate || '',
        }, 29000);
      }

      let windowBounds = undefined;
      if (typeof chosenTab.windowId === 'number') {
        try {
          await browser.windows.update(chosenTab.windowId, { focused: true });
          await new Promise((r) => setTimeout(r, 240));
          const finalWin = await browser.windows.get(chosenTab.windowId);
          if (
            finalWin &&
            typeof finalWin.left === 'number' &&
            typeof finalWin.top === 'number' &&
            typeof finalWin.width === 'number' &&
            typeof finalWin.height === 'number'
          ) {
            windowBounds = {
              left: finalWin.left,
              top: finalWin.top,
              width: finalWin.width,
              height: finalWin.height,
            };
          }
        } catch {}
      }

      await reportScrapeResult({
        jobId: scrapeJob.jobId,
        ok: Boolean(prepRes && prepRes.ok),
        mode: 'prepare_nomination_view',
        loginRequired: Boolean(prepRes && prepRes.loginRequired),
        switchedBidOffer: Boolean(prepRes && prepRes.switchedBidOffer),
        appliedDate: prepRes && typeof prepRes.dateApplied === 'string' ? prepRes.dateApplied : '',
        actualDate: prepRes && typeof prepRes.actualDate === 'string' ? prepRes.actualDate : '',
        dateMatched: Boolean(prepRes && prepRes.dateMatched),
        switchedNomination: Boolean(prepRes && prepRes.switchedNomination),
        nominationFound: Boolean(prepRes && prepRes.nominationFound),
        nominationSelected: Boolean(prepRes && prepRes.nominationSelected),
        errorCode: prepRes && typeof prepRes.errorCode === 'string' ? prepRes.errorCode : '',
        message: prepRes && typeof prepRes.message === 'string' ? prepRes.message : '',
        method: prepRes && typeof prepRes.method === 'string' ? prepRes.method : '',
        windowBounds,
        capturedAt: new Date().toISOString(),
        browserTabs: [],
      });
      return;
    }

    if (scrapeJob.mode === 'compliance') {
      let bestCompliance = null;
      // Pass 1: Read directly from any MPI tab that already has Compliance open (never disturb Bid/Offer if 2 tabs exist)
      for (const tab of mpiTabs) {
        if (typeof tab.id !== 'number') continue;
        const compRes = await sendToTab(tab.id, {
          type: 'URC_SCRAPE_COMPLIANCE',
          loadIfNeeded: false,
          refreshCompliance: Boolean(scrapeJob.refreshCompliance),
          switchToCompliance: false,
          allowFrameRetry: false,
          targetDate: scrapeJob.targetDate || '',
          targetTime: scrapeJob.targetTime || '',
        });
        if (compRes && compRes.ok) {
          const item = {
            tabId: tab.id,
            activeInFirefox: Boolean(tab.active),
            ...compRes,
          };
          if (
            !bestCompliance ||
            (item.compliancePoints?.length || 0) > (bestCompliance.compliancePoints?.length || 0) ||
            ((item.compliancePoints?.length || 0) === (bestCompliance.compliancePoints?.length || 0) &&
              item.isComplianceSelected &&
              !bestCompliance.isComplianceSelected)
          ) {
            bestCompliance = item;
          }
        }
      }

      // Pass 2: If no tab has Compliance open yet and caller requested switching (manual open/refresh/filter),
      // prefer a tab that actually exposes the Compliance menu tab, switch it directly to Compliance, and keep it there.
      const hasOpenComplianceTab = Boolean(
        bestCompliance && (bestCompliance.isComplianceSelected || (bestCompliance.compliancePoints?.length || 0) > 0)
      );
      const preferredTargetId =
        bestCompliance && bestCompliance.complianceAvailable && typeof bestCompliance.tabId === 'number'
          ? bestCompliance.tabId
          : mpiTabs[0]?.id;
      if (!hasOpenComplianceTab && scrapeJob.switchToCompliance && typeof preferredTargetId === 'number') {
        const targetId = preferredTargetId;
        let switchedRes = await sendToTab(targetId, {
          type: 'URC_SCRAPE_COMPLIANCE',
          loadIfNeeded: false,
          refreshCompliance: Boolean(scrapeJob.refreshCompliance),
          switchToCompliance: true,
          allowFrameRetry: false,
          targetDate: scrapeJob.targetDate || '',
          targetTime: scrapeJob.targetTime || '',
        });
        // If clicking Compliance triggered a full page reload, wait for it to finish and read passively first
        // (avoids double-clicking Compliance or firing overlapping refresh requests that trigger Login Session Error)
        if (!switchedRes) {
          const reloadDeadline = Date.now() + 8000;
          while (Date.now() < reloadDeadline) {
            await new Promise((r) => setTimeout(r, 400));
            try {
              const info = await browser.tabs.get(targetId);
              if (info && info.status === 'complete') break;
            } catch {
              break;
            }
          }
          await ensureContentScriptInjected(targetId);
          await new Promise((r) => setTimeout(r, 700));
          switchedRes = await sendToTab(targetId, {
            type: 'URC_SCRAPE_COMPLIANCE',
            loadIfNeeded: false,
            refreshCompliance: false,
            switchToCompliance: false,
            allowFrameRetry: false,
            targetDate: scrapeJob.targetDate || '',
            targetTime: scrapeJob.targetTime || '',
          });
        }
        if (switchedRes && switchedRes.ok) {
          bestCompliance = {
            tabId: targetId,
            activeInFirefox: Boolean(mpiTabs.find((t) => t.id === targetId)?.active),
            ...switchedRes,
          };
        }
      }

      await reportScrapeResult({
        jobId: scrapeJob.jobId,
        ok: true,
        mode: 'compliance',
        capturedAt: new Date().toISOString(),
        compliancePoints: bestCompliance?.compliancePoints || [],
        complianceColumns: bestCompliance?.complianceColumns || null,
        complianceAvailable: Boolean(bestCompliance?.complianceAvailable),
        isComplianceSelected: Boolean(bestCompliance?.isComplianceSelected),
        loginRequired: Boolean(bestCompliance?.loginRequired),
        method: typeof bestCompliance?.method === 'string' ? bestCompliance.method : '',
        switchDebug: bestCompliance?.switchDebug || null,
        sourceTabTitle: bestCompliance?.title || mpiTabs[0]?.title || '',
        sourceTabUrl: bestCompliance?.url || mpiTabs[0]?.url || '',
        activePortalTab: bestCompliance?.activePortalTab || '',
        appliedDate: bestCompliance?.appliedDate || '',
        appliedMarketEndTime: bestCompliance?.appliedMarketEndTime || '',
        browserTabs: [],
      });
      return;
    }

    const browserTabs = [];
    for (const tab of mpiTabs) {
      if (typeof tab.id !== 'number') continue;
      let data = null;
      if (scrapeJob.activateTabTitle && (!scrapeJob.targetBrowserTabId || scrapeJob.targetBrowserTabId === tab.id)) {
        data = await sendToTab(tab.id, {
          type: 'URC_ACTIVATE_PORTAL_TAB',
          tabTitle: scrapeJob.activateTabTitle,
        });
      }
      if (!data || !data.ok) {
        data = await sendToTab(tab.id, { type: 'URC_SCRAPE_MPI_DATA' });
      }
      if (data && data.ok) {
        browserTabs.push({
          tabId: tab.id,
          activeInFirefox: Boolean(tab.active),
          ...data,
        });
      } else {
        browserTabs.push({
          tabId: tab.id,
          activeInFirefox: Boolean(tab.active),
          title: tab.title || 'MPI Tab',
          url: tab.url || '',
          portalTabs: [],
          tables: [],
          keyValues: [],
          hiddenPanels: [],
          backgroundFetchedTabs: [],
          error: 'Tab is not readable yet (refresh once if suspended).',
        });
      }
    }

    await reportScrapeResult({
      jobId: scrapeJob.jobId,
      ok: true,
      capturedAt: new Date().toISOString(),
      browserTabs,
    });
  } catch (err) {
    await reportScrapeResult({
      jobId: scrapeJob.jobId,
      ok: false,
      message: err && err.message ? err.message : String(err),
      browserTabs: [],
    });
  } finally {
    isScrapingData = false;
  }
}

async function pollBridgeOnce() {
  if (isPolling) {
    if (Date.now() - pollStartedAt < 10000) return;
    isPolling = false;
  }
  isPolling = true;
  pollStartedAt = Date.now();
  try {
    await loadSettings();
    const mpiTab = await findMpiTab();
    state.mpiTabOpen = Boolean(mpiTab);
    state.mpiTabTitle = mpiTab && mpiTab.title ? mpiTab.title : '';
    if (mpiTab && typeof mpiTab.url === 'string' && /^https?:\/\//i.test(mpiTab.url) && !/\/logon\.do\b/i.test(mpiTab.url)) {
      void browser.storage.local.set({ lastMpiUrl: mpiTab.url });
    }

    const data = await postJson(`${state.bridgeUrl}/api/mpi-bridge/heartbeat`, {
      version: EXTENSION_VERSION,
      browserKind: globalThis.__URC_BROWSER_KIND__ || 'chrome',
      mpiTabOpen: state.mpiTabOpen,
      tabTitle: state.mpiTabTitle,
      tabUrl: mpiTab && mpiTab.url ? mpiTab.url : '',
      busyUpload: isProcessingJob,
      activeJobId,
      keepAliveStatus: lastKeepAliveStatus,
    });

    if (data && data.ok) {
      state.connected = true;
      if (typeof data.keepAliveEnabled === 'boolean') {
        const wasEnabled = keepAliveEnabledFromApp;
        keepAliveEnabledFromApp = data.keepAliveEnabled;
        if (typeof data.keepAliveIntervalMs === 'number' && data.keepAliveIntervalMs >= 30000) {
          keepAliveIntervalMs = data.keepAliveIntervalMs;
        }
        if (!keepAliveEnabledFromApp) {
          lastKeepAliveStatus = null;
          lastKeepAliveRunAt = 0;
          try { void browser.storage.local.set({ lastKeepAliveRunAt: 0, lastKeepAliveStatus: null }); } catch {}
        } else if (!wasEnabled) {
          lastKeepAliveRunAt = 0;
          try { void browser.storage.local.set({ lastKeepAliveRunAt: 0 }); } catch {}
        }
      }
      if (data.pendingJob && !isProcessingJob) {
        // Run job asynchronously so the 1.2s heartbeat never stalls while waiting on MPI tabs/dialogs
        void processPendingJob(data.pendingJob, mpiTab);
      }
      // Never start background scrape/keepalive while an XML upload is running
      if (data.pendingScrapeJob && !isScrapingData && !isProcessingJob && !data.pendingJob) {
        void processScrapeJob(data.pendingScrapeJob);
      }
      // Autonomous extension-side Keep-Alive (keeps running even if Option 4 is minimized/unmounted/on Compliance Graph)
      if (
        keepAliveEnabledFromApp &&
        state.mpiTabOpen &&
        !isProcessingJob &&
        !isScrapingData &&
        !isKeepAliveRunning &&
        !data.pendingJob &&
        !data.pendingScrapeJob &&
        Date.now() - lastKeepAliveRunAt >= keepAliveIntervalMs
      ) {
        void runAutonomousKeepAliveTick();
      }
    } else {
      state.connected = false;
      keepAliveEnabledFromApp = false;
    }
  } catch {
    state.connected = false;
    keepAliveEnabledFromApp = false;
  } finally {
    updateBadge();
    isPolling = false;
  }
}

async function runKeepAliveAcrossMpiTabs(existingTabs) {
  const tabs = Array.isArray(existingTabs) ? existingTabs : await findAllMpiTabs();
  let anyServerHit = false;
  let anyOk = false;
  let anyLoginRequired = false;
  let bestMethod = '';
  for (const tab of tabs) {
    if (typeof tab.id !== 'number') continue;
    try {
      const res = await sendToTab(tab.id, { type: 'URC_KEEP_ALIVE_PING' }, 10000);
      if (!res) continue;
      if (res.loginRequired) anyLoginRequired = true;
      if (res.serverHit) {
        anyServerHit = true;
        if (!bestMethod || res.method === 'refresh_current_display') {
          bestMethod = res.method || bestMethod;
        }
      }
      if (res.ok) {
        anyOk = true;
        if (!bestMethod && res.method) bestMethod = res.method;
      }
    } catch {
      // continue keeping remaining MPI tabs alive
    }
  }
  const result = {
    at: new Date().toISOString(),
    ok: anyOk && (!anyLoginRequired || anyServerHit),
    serverHit: anyServerHit,
    loginRequired: !anyServerHit && anyLoginRequired,
    method: bestMethod || (anyLoginRequired ? 'login_page' : ''),
  };
  lastKeepAliveStatus = result;
  try { void browser.storage.local.set({ lastKeepAliveStatus: result }); } catch {}
  return result;
}

async function runAutonomousKeepAliveTick() {
  if (isKeepAliveRunning || isProcessingJob || isScrapingData) return;
  isKeepAliveRunning = true;
  lastKeepAliveRunAt = Date.now();
  try { void browser.storage.local.set({ lastKeepAliveRunAt }); } catch {}
  try {
    await runKeepAliveAcrossMpiTabs(null);
  } catch {
    // silent by design
  } finally {
    isKeepAliveRunning = false;
  }
}

function scheduleNextPoll() {
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = setTimeout(async () => {
    await pollBridgeOnce();
    scheduleNextPoll();
  }, POLL_INTERVAL_MS);
}

function startPolling() {
  void pollBridgeOnce().finally(() => {
    scheduleNextPoll();
  });
}

browser.runtime.onMessage.addListener((msg) => {
  if (!msg || typeof msg !== 'object') return undefined;

  if (msg.type === 'URC_GET_STATE') {
    return loadSettings().then(() => ({ ...state }));
  }

  if (msg.type === 'URC_SET_BRIDGE_URL') {
    const nextUrl = String(msg.bridgeUrl || DEFAULT_BRIDGE_URL).trim().replace(/\/+$/, '');
    return browser.storage.local.set({ bridgeUrl: nextUrl }).then(() => {
      state.bridgeUrl = nextUrl || DEFAULT_BRIDGE_URL;
      void pollBridgeOnce();
      return { ok: true, bridgeUrl: state.bridgeUrl };
    });
  }

  if (msg.type === 'URC_POLL_NOW') {
    return pollBridgeOnce().then(() => ({ ...state }));
  }

  if (msg.type === 'URC_START_PICKER') {
    return findMpiTab().then(async (tab) => {
      if (!tab || typeof tab.id !== 'number') {
        return { ok: false, message: `No open - MPI - tab found in ${BROWSER_LABEL}.` };
      }
      try {
        await browser.tabs.update(tab.id, { active: true });
        if (typeof tab.windowId === 'number') {
          await browser.windows.update(tab.windowId, { focused: true });
        }
        const res = await sendToTab(tab.id, {
          type: 'URC_START_PICKER',
          mode: msg.mode || 'uploadIcon',
        });
        return res || { ok: false, message: 'Refresh the - MPI - tab once and retry.' };
      } catch {
        return {
          ok: false,
          message: 'Refresh the - MPI - window once after reloading this extension.',
        };
      }
    });
  }

  if (msg.type === 'URC_TEST_CLICK_ICON') {
    return findMpiTab().then(async (tab) => {
      if (!tab || typeof tab.id !== 'number') {
        return { ok: false, message: `No open - MPI - tab found in ${BROWSER_LABEL}.` };
      }
      try {
        const res = await sendToTab(tab.id, { type: 'URC_TEST_CLICK_ICON' });
        return res || { ok: false, message: 'Refresh the - MPI - tab once and retry.' };
      } catch {
        return { ok: false, message: 'Refresh the - MPI - tab once and retry.' };
      }
    });
  }

  if (msg.type === 'URC_CLEAR_SELECTORS') {
    return browser.storage.local.remove(['uploadIconSelector', 'bidTabSelector']).then(() => {
      state.uploadIconSaved = false;
      state.bidTabSaved = false;
      return { ok: true };
    });
  }

  if (msg.type === 'URC_INSPECT_MPI_TAB') {
    return browser.tabs.query({}).then(async (allTabs) => {
      const targetTabs = allTabs.filter(
        (t) =>
          typeof t.id === 'number' &&
          ((typeof t.title === 'string' &&
            (MPI_TITLE_RE.test(t.title) || UPLOAD_POPUP_RE.test(t.title) || /upload|bid/i.test(t.title))) ||
            (typeof t.url === 'string' && /mpiuib\.iemop\.ph/i.test(t.url)))
      );
      if (targetTabs.length === 0) {
        return {
          ok: false,
          extensionVersion: EXTENSION_VERSION,
          message: `No open - MPI - or Upload tab found in ${BROWSER_LABEL}.`,
        };
      }
      const results = [];
      for (const tab of targetTabs) {
        try {
          const info = await browser.tabs.sendMessage(
            tab.id,
            { type: 'URC_INSPECT_DOM' },
            { frameId: 0 }
          );
          if (info) {
            results.push(info);
          } else {
            const fallback = await browser.tabs.sendMessage(tab.id, { type: 'URC_INSPECT_DOM' });
            if (fallback) results.push(fallback);
          }
        } catch {
          results.push({
            ok: false,
            title: tab.title,
            url: tab.url || '',
            error: 'Refresh this tab once to load v1.9.33.',
          });
        }
      }
      return { ok: true, extensionVersion: EXTENSION_VERSION, windows: results };
    });
  }

  return undefined;
});

loadSettings().then(() => {
  startPolling();
});

try {
  browser.tabs.onActivated.addListener(() => {
    void pollBridgeOnce();
  });
  browser.tabs.onUpdated.addListener((_tabId, changeInfo) => {
    if (changeInfo.status === 'complete' || typeof changeInfo.title === 'string') {
      void pollBridgeOnce();
    }
  });
  browser.windows.onFocusChanged.addListener(() => {
    void pollBridgeOnce();
  });
} catch {
  // ignore listener setup issues
}
