/* global browser */
'use strict';

(function () {
  const CONTENT_VERSION = '1.9.33';
  if (window.__urcWesmMpiBridgeLoaded && window.__urcWesmMpiBridgeVersion === CONTENT_VERSION) {
    return;
  }
  if (typeof window.__urcWesmMpiBridgeCleanup === 'function') {
    try {
      window.__urcWesmMpiBridgeCleanup();
    } catch {
      // ignore cleanup errors
    }
  }
  // Remove any leftover hidden Compliance iframe from older extension versions
  try {
    document.getElementById('urc-wesm-silent-compliance-frame')?.remove();
  } catch {}
  window.__urcWesmMpiBridgeLoaded = true;
  window.__urcWesmMpiBridgeVersion = CONTENT_VERSION;

  let lastAction = null;
  const actionLog = [];
  function pushActionLog(entry) {
    const item = { at: new Date().toISOString(), ...entry };
    lastAction = item;
    actionLog.push(item);
    if (actionLog.length > 10) actionLog.shift();
  }

  const BID_TAB_RE = /\bbids?\s*(?:\/|&)\s*offers?\b|\bbid\s*offer\b/i;
  const BID_TAB_DENY_RE = /\b(download|history|report|result|summary|compliance|export|log\s*out)\b/i;
  const UPLOAD_BTN_RE = /\bupload[_\s-]*bids?\b|\bupload[_\s-]*file\b|\bimport[_\s-]*bids?\b/i;
  const UPLOAD_HINT_RE = /\bupload\b/i;
  const EXCLUDE_HINT_RE = /\bdownload\b|\bexport\b|\bsubmit\b|\blogout\b|\bdelete\b|\bclear\b|\bcancel\b|\bclose\b/i;

  const SILENT_COMPLIANCE_FRAME_ID = 'urc-wesm-silent-compliance-frame';

  function hasSelectedClassToken(rawCls) {
    const cleaned = String(rawCls || '').replace(
      /(?:un|de|not[-_]?|non[-_]?|in)(?:selected|active)/gi,
      ''
    );
    return /selected/i.test(cleaned);
  }

  function hasActiveClassToken(rawCls, re) {
    const cleaned = String(rawCls || '').replace(
      /(?:un|de|not[-_]?|non[-_]?|in)(?:selected|active)/gi,
      ''
    );
    return re.test(cleaned);
  }

  function isVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    const win = (el.ownerDocument && el.ownerDocument.defaultView) || window;
    const style = win.getComputedStyle(el);
    if (!style || style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    if (el.getAttribute('aria-hidden') === 'true') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function getRichElementSignals(el) {
    const parts = [
      el.innerText,
      el.textContent,
      el.value,
      el.getAttribute('title'),
      el.getAttribute('data-original-title'),
      el.getAttribute('data-bs-original-title'),
      el.getAttribute('data-tooltip'),
      el.getAttribute('tooltip'),
      el.getAttribute('aria-label'),
      el.getAttribute('alt'),
      el.getAttribute('id'),
      el.getAttribute('name'),
      el.getAttribute('class'),
      el.getAttribute('onclick'),
      el.getAttribute('href'),
      el.getAttribute('src'),
      el.getAttribute('data-action'),
      el.getAttribute('data-target'),
    ];

    // Inspect child <img>, <svg>, <i>, <span> attributes for icon-only buttons
    try {
      const icons = el.querySelectorAll('img, svg, i, span, title');
      for (const ic of icons) {
        parts.push(
          ic.textContent,
          ic.getAttribute && ic.getAttribute('alt'),
          ic.getAttribute && ic.getAttribute('title'),
          ic.getAttribute && ic.getAttribute('aria-label'),
          ic.getAttribute && ic.getAttribute('src'),
          ic.getAttribute && ic.getAttribute('class'),
          ic.getAttribute && ic.getAttribute('data-icon'),
          ic.getAttribute && ic.getAttribute('id'),
          ic.getAttribute && ic.getAttribute('name')
        );
      }
    } catch {
      // ignore
    }

    return parts
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function getElementLabel(el) {
    return [
      el.innerText,
      el.textContent,
      el.value,
      el.getAttribute('title'),
      el.getAttribute('aria-label'),
      el.getAttribute('alt'),
      el.id,
      el.name,
    ]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function collectAccessibleDocs(rootDoc, out = [], seen = new Set()) {
    if (!rootDoc || seen.has(rootDoc)) return out;
    seen.add(rootDoc);
    out.push(rootDoc);
    try {
      const frames = rootDoc.querySelectorAll('iframe, frame');
      for (const frame of frames) {
        if (frame.id === SILENT_COMPLIANCE_FRAME_ID) continue;
        try {
          if (frame.contentDocument) {
            collectAccessibleDocs(frame.contentDocument, out, seen);
          }
        } catch {
          // cross-origin frame; extension content_scripts runs inside it too
        }
      }
    } catch {
      // ignore
    }
    return out;
  }

  function isInsideUploadDialog(el) {
    let cur = el;
    let depth = 0;
    while (cur && cur.nodeType === 1 && depth < 12) {
      const idCls = `${cur.id || ''} ${typeof cur.className === 'string' ? cur.className : ''}`;
      const role = cur.getAttribute ? cur.getAttribute('role') || '' : '';
      if (
        role === 'dialog' ||
        /uploadsubmit|ui-dialog|modal-dialog|dialogcontent|popup/i.test(idCls)
      ) {
        return isVisible(cur);
      }
      if (/dialog|modal/i.test(idCls)) {
        try {
          const txt = (cur.innerText || cur.textContent || '').replace(/\s+/g, ' ');
          if (/upload\s*&\s*submit|uploadsubmit|choose\s*file|\bbrowse\b/i.test(txt)) {
            return isVisible(cur);
          }
        } catch {}
      }
      cur = cur.parentElement;
      depth++;
    }
    return false;
  }

  function findFileInputsDeep(root, ownerDoc, out) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    try {
      const inputs = root.querySelectorAll('input[type="file"]');
      for (const inp of inputs) {
        const disabled = Boolean(inp.disabled || (inp.getAttribute && inp.getAttribute('aria-disabled') === 'true'));
        const visible = isVisible(inp);
        const inUploadDialog = isInsideUploadDialog(inp);
        const accept = String((inp.getAttribute && inp.getAttribute('accept')) || '').toLowerCase();
        const xmlFriendly = !accept || /xml|\*\//.test(accept);
        const score =
          (disabled ? -200 : 100) +
          (inUploadDialog ? 60 : 0) +
          (visible ? 25 : 0) +
          (xmlFriendly ? 10 : 0);
        out.push({ input: inp, doc: ownerDoc, visible, disabled, inUploadDialog, score, order: out.length });
      }
      // Also traverse open Shadow DOM roots
      const allEls = root.querySelectorAll('*');
      for (const el of allEls) {
        if (el.shadowRoot) {
          findFileInputsDeep(el.shadowRoot, ownerDoc, out);
        }
      }
    } catch {
      // ignore inaccessible nodes
    }
  }

  function findFileInputs(docs) {
    const all = [];
    for (const doc of docs) {
      findFileInputsDeep(doc, doc, all);
    }
    all.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.order - a.order;
    });
    return all;
  }

  function findClickableBySelector(docs, selector) {
    if (!selector || typeof selector !== 'string') return null;
    for (const doc of docs) {
      try {
        const el = doc.querySelector(selector);
        if (el && isVisible(el)) return el;
      } catch {
        // invalid selector; ignore
      }
    }
    return null;
  }

  function findClickableByPattern(docs, pattern, allowLooseIconHint = false) {
    const selector =
      'button, a, img, input[type="button"], input[type="image"], input[type="submit"], [role="tab"], [role="button"], [onclick], i, li, span, div';
    const matches = [];

    for (const doc of docs) {
      let els = [];
      try {
        els = doc.querySelectorAll(selector);
      } catch {
        continue;
      }
      for (const el of els) {
        if (!isVisible(el)) continue;
        const rect = el.getBoundingClientRect();
        // Skip huge wrapper containers
        if (allowLooseIconHint && (rect.width > 260 || rect.height > 120)) continue;

        const signals = getRichElementSignals(el);
        if (!signals || signals.length > 260) continue;

        const strictHit = pattern.test(signals);
        const looseHit =
          allowLooseIconHint &&
          !strictHit &&
          UPLOAD_HINT_RE.test(signals) &&
          !EXCLUDE_HINT_RE.test(signals);

        if (!strictHit && !looseHit) continue;

        let score = strictHit ? 100 : 30;
        const tag = el.tagName.toLowerCase();
        if (
          tag === 'button' ||
          tag === 'a' ||
          tag === 'input' ||
          el.getAttribute('role') === 'tab' ||
          el.getAttribute('role') === 'button'
        ) {
          score += 50;
        }
        if (tag === 'img' && rect.width <= 64 && rect.height <= 64) score += 35;
        if (el.getAttribute('onclick')) score += 25;
        if (el.getAttribute('title') || el.getAttribute('aria-label')) score += 20;
        if (rect.width <= 120 && rect.height <= 60) score += 15;
        if (el.children.length <= 2) score += 10;

        matches.push({ el, score, label: signals.slice(0, 60) });
      }
    }

    matches.sort((a, b) => b.score - a.score);
    return matches[0] ? matches[0].el : null;
  }

  function resolveClickTarget(el) {
    if (!el) return null;
    const tag = (el.tagName || '').toLowerCase();
    if (tag === 'div' || tag === 'td' || tag === 'li' || tag === 'span') {
      try {
        const inner = el.querySelector('button, a, input[type="button"], input[type="image"], img');
        if (inner && isVisible(inner)) return inner;
      } catch {}
    }
    return el;
  }

  function getWindowCandidates(el) {
    const doc = el?.ownerDocument || document;
    const rawList = [doc.defaultView, window, window.parent, window.top];
    const seen = new Set();
    const out = [];
    for (const w of rawList) {
      if (!w || seen.has(w)) continue;
      seen.add(w);
      out.push(w);
    }
    return out;
  }

  function parseDisplaySendActionArgs(onclickText, useUploadFallback = true) {
    const fallback = {
      arg1: 'DIALOG',
      arg2: 'BUILD_DIALOG',
      arg3: 'titleText=Upload%20%26%20Submit&dialogType=CUSTOM&buttonContainerEnabled=true&coreContentEnabled=false&dialogName=uploadSubmit',
      arg4: '',
      opts: { type: 'FOOTER_PROGRESS_BAR', starting: true, ending: true },
      arg6: true,
    };
    if (!onclickText || typeof onclickText !== 'string') return useUploadFallback ? fallback : null;
    const m = onclickText.match(
      /display_sendAction\(\s*(['"])([^'"]*)\1\s*,\s*(['"])([^'"]*)\3\s*,\s*(['"])([^'"]*)\5\s*,\s*(['"])([^'"]*)\7\s*,\s*(\{[^}]*\})\s*,\s*(true|false)\s*\)/
    );
    if (!m) return useUploadFallback ? fallback : null;
    const opts = {};
    const pairs = m[9].replace(/[{}]/g, '').split(',');
    for (const pair of pairs) {
      const kv = pair.split(':');
      if (kv.length >= 2) {
        const key = kv[0].trim().replace(/^['"]|['"]$/g, '');
        const rawVal = kv.slice(1).join(':').trim();
        if (rawVal === 'true') opts[key] = true;
        else if (rawVal === 'false') opts[key] = false;
        else if (/^-?\d+(\.\d+)?$/.test(rawVal)) opts[key] = Number(rawVal);
        else opts[key] = rawVal.replace(/^['"]|['"]$/g, '');
      }
    }
    return {
      arg1: m[2],
      arg2: m[4],
      arg3: m[6],
      arg4: m[8],
      opts: Object.keys(opts).length > 0 ? opts : fallback.opts,
      arg6: m[10] === 'true',
    };
  }

  function findDisplaySendActionHost(el) {
    const wins = getWindowCandidates(el);
    for (const w of wins) {
      try {
        const pw = w.wrappedJSObject || w;
        if (pw && typeof pw.display_sendAction === 'function') {
          return { win: w, pageWin: pw, fn: pw.display_sendAction };
        }
      } catch {
        // cross-origin window
      }
    }
    return null;
  }

  function invokeIemopUploadDialog(el, useUploadFallback = true) {
    const errors = [];
    const args = parseDisplaySendActionArgs(
      el && el.getAttribute ? el.getAttribute('onclick') : '',
      useUploadFallback
    );
    const doc = el?.ownerDocument || document;
    const win = doc.defaultView || window;
    const rect = el ? el.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
    const cx = Math.round(rect.left + rect.width / 2);
    const cy = Math.round(rect.top + rect.height / 2);

    // Strategy A: Execute the page's own compiled onclick handler directly (no cloneInto needed)
    try {
      const pageEl = el && (el.wrappedJSObject || el);
      if (pageEl && typeof pageEl.onclick === 'function') {
        let evt;
        try {
          evt = new win.MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            view: win,
            clientX: cx,
            clientY: cy,
            button: 0,
            buttons: 0,
            detail: 1,
          });
        } catch {
          evt = undefined;
        }
        const ret = pageEl.onclick.call(pageEl, evt);
        pushActionLog({
          method: 'pageEl.onclick',
          ok: true,
          returnType: typeof ret,
          returnVal: ret === undefined ? 'undefined' : String(ret).slice(0, 120),
          errors,
        });
        return { ok: true, method: 'pageEl.onclick', errors };
      }
      errors.push(`pageEl.onclick is ${typeof (pageEl && pageEl.onclick)}`);
    } catch (err) {
      errors.push(`pageEl.onclick: ${err && err.message ? err.message : String(err)}`);
    }

    // Strategy B: Invoke display_sendAction directly in Firefox page compartment (only if args parsed cleanly or upload fallback allowed)
    const host = findDisplaySendActionHost(el);
    if (host && args) {
      try {
        const opts =
          typeof cloneInto === 'function' ? cloneInto(args.opts, host.pageWin) : args.opts;
        const ret = host.fn.call(
          host.pageWin,
          args.arg1,
          args.arg2,
          args.arg3,
          args.arg4,
          opts,
          args.arg6
        );
        pushActionLog({
          method: 'display_sendAction',
          ok: true,
          returnType: typeof ret,
          returnVal: ret === undefined ? 'undefined' : String(ret).slice(0, 120),
          errors,
        });
        return { ok: true, method: 'display_sendAction', errors };
      } catch (err) {
        errors.push(`display_sendAction: ${err && err.message ? err.message : String(err)}`);
      }
    } else if (!args) {
      errors.push('display_sendAction args did not match safe pattern');
    } else {
      errors.push('display_sendAction not found on page window');
    }

    // Strategy C: Native pageEl.click()
    try {
      const pageEl = el && (el.wrappedJSObject || el);
      if (pageEl && typeof pageEl.click === 'function') {
        pageEl.click();
        pushActionLog({ method: 'pageEl.click', ok: true, errors });
        return { ok: true, method: 'pageEl.click', errors };
      }
    } catch (err) {
      errors.push(`pageEl.click: ${err && err.message ? err.message : String(err)}`);
    }

    pushActionLog({ method: 'none', ok: false, errors });
    return { ok: false, method: 'none', errors };
  }

  function dispatchPageMouseClick(el) {
    if (!el) return false;
    const doc = el.ownerDocument || document;
    const win = doc.defaultView || window;
    const rect = el.getBoundingClientRect();
    const cx = Math.round(rect.left + rect.width / 2);
    const cy = Math.round(rect.top + rect.height / 2);
    const makeEvt = (type, buttons) =>
      new win.MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: win,
        clientX: cx,
        clientY: cy,
        button: 0,
        buttons,
        detail: 1,
      });
    try {
      const PointerCtor = win.PointerEvent;
      if (typeof PointerCtor === 'function') {
        el.dispatchEvent(
          new PointerCtor('pointerdown', {
            bubbles: true,
            cancelable: true,
            composed: true,
            view: win,
            clientX: cx,
            clientY: cy,
            button: 0,
            buttons: 1,
            pointerType: 'mouse',
            isPrimary: true,
          })
        );
      }
      const d1 = el.dispatchEvent(makeEvt('mousedown', 1));
      if (typeof PointerCtor === 'function') {
        el.dispatchEvent(
          new PointerCtor('pointerup', {
            bubbles: true,
            cancelable: true,
            composed: true,
            view: win,
            clientX: cx,
            clientY: cy,
            button: 0,
            buttons: 0,
            pointerType: 'mouse',
            isPrimary: true,
          })
        );
      }
      const d2 = el.dispatchEvent(makeEvt('mouseup', 0));
      const d3 = el.dispatchEvent(makeEvt('click', 0));
      pushActionLog({
        method: 'dispatchMouseEvents',
        ok: true,
        dispatched: [d1, d2, d3],
        coords: [cx, cy],
      });
      return true;
    } catch (err) {
      pushActionLog({
        method: 'dispatchMouseEvents',
        ok: false,
        error: err && err.message ? err.message : String(err),
      });
      return false;
    }
  }

  function hasUploadSubmitDialog(docs) {
    for (const doc of docs) {
      try {
        const els = doc.querySelectorAll(
          '[role="dialog"], [id*="uploadSubmit" i], [class*="uploadSubmit" i], [id*="dialog" i], [class*="dialog" i], [class*="modal" i], [id*="popup" i], [class*="popup" i]'
        );
        for (const el of els) {
          if (el.id === 'NewMaster1_UPLOAD' || /_UPLOAD$/i.test(el.id || '')) continue;
          if (!isVisible(el)) continue;
          const rect = el.getBoundingClientRect();
          if (rect.width < 80 || rect.height < 40) continue;
          // Skip giant full-page layout wrappers that only incidentally mention "Upload"
          const idCls = `${el.id || ''} ${typeof el.className === 'string' ? el.className : ''}`;
          const isExplicitUploadDialog = /uploadsubmit/i.test(idCls);
          if (!isExplicitUploadDialog) {
            const win = doc.defaultView || window;
            const vw = win.innerWidth || 1280;
            const vh = win.innerHeight || 720;
            if (rect.width > vw * 0.96 && rect.height > vh * 0.92 && !el.querySelector('input[type="file"]')) {
              continue;
            }
          }
          if (isExplicitUploadDialog || el.querySelector('input[type="file"]')) {
            return true;
          }
          const txt = (el.innerText || el.textContent || '').replace(/\s+/g, ' ');
          if (/upload\s*&\s*submit|choose\s*file|\bbrowse\b/i.test(txt)) {
            return true;
          }
        }
      } catch {}
    }
    return false;
  }

  function triggerElementClick(el) {
    if (!el) return false;
    const target = resolveClickTarget(el) || el;
    const doc = target.ownerDocument || document;
    const win = doc.defaultView || window;

    // 1. Prefer Firefox page-world wrappedJSObject so inline onclick handlers run with full page scope
    try {
      const pageEl = target.wrappedJSObject || target;
      if (typeof pageEl.onclick === 'function') {
        let evt;
        try {
          evt = new win.MouseEvent('click', { bubbles: true, cancelable: true, view: win });
        } catch {
          evt = undefined;
        }
        pageEl.onclick.call(pageEl, evt);
        return true;
      }
      if (typeof pageEl.click === 'function') {
        pageEl.click();
        return true;
      }
    } catch {
      // fall back to MouseEvent dispatch
    }

    // 2. Fallback MouseEvent sequence with real center coordinates
    const rect = target.getBoundingClientRect();
    const cx = Math.round(rect.left + rect.width / 2);
    const cy = Math.round(rect.top + rect.height / 2);
    const baseOpts = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: win,
      clientX: cx,
      clientY: cy,
      button: 0,
      detail: 1,
    };
    try {
      target.dispatchEvent(new win.MouseEvent('mousedown', { ...baseOpts, buttons: 1 }));
      target.dispatchEvent(new win.MouseEvent('mouseup', { ...baseOpts, buttons: 0 }));
      target.dispatchEvent(new win.MouseEvent('click', { ...baseOpts, buttons: 0 }));
      return true;
    } catch {
      try {
        if (typeof target.click === 'function') {
          target.click();
          return true;
        }
      } catch {}
    }
    return false;
  }

  function describeElement(el) {
    if (!el) return 'none';
    const parts = [el.tagName.toLowerCase()];
    if (el.id) parts.push(`#${el.id}`);
    const title = el.getAttribute && (el.getAttribute('title') || el.getAttribute('aria-label'));
    if (title) parts.push(`"${title.slice(0, 30)}"`);
    const txt = getElementLabel(el).slice(0, 24);
    if (txt && txt !== title) parts.push(`[${txt}]`);
    return parts.join('');
  }

  function buildUniqueSelector(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.id) {
      const idSel = `#${CSS.escape(el.id)}`;
      try {
        if (el.ownerDocument.querySelectorAll(idSel).length === 1) return idSel;
      } catch {}
    }

    const attrs = ['title', 'aria-label', 'name', 'alt', 'data-action', 'data-target', 'src'];
    const tag = el.tagName.toLowerCase();
    for (const attr of attrs) {
      const val = el.getAttribute(attr);
      if (val && val.length <= 120) {
        const escaped = val.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        const sel = `${tag}[${attr}="${escaped}"]`;
        try {
          if (el.ownerDocument.querySelectorAll(sel).length === 1) return sel;
        } catch {}
      }
    }

    const parts = [];
    let cur = el;
    let depth = 0;
    while (cur && cur.nodeType === 1 && cur.tagName.toLowerCase() !== 'body' && depth < 8) {
      const curTag = cur.tagName.toLowerCase();
      if (cur.id) {
        parts.unshift(`#${CSS.escape(cur.id)}`);
        break;
      }
      const parent = cur.parentElement;
      if (!parent) break;
      const sameTagSiblings = Array.from(parent.children).filter(
        (c) => c.tagName === cur.tagName
      );
      if (sameTagSiblings.length > 1) {
        const idx = sameTagSiblings.indexOf(cur) + 1;
        parts.unshift(`${curTag}:nth-of-type(${idx})`);
      } else {
        parts.unshift(curTag);
      }
      cur = parent;
      depth++;
    }
    return parts.join(' > ');
  }

  function getSavedSelectors() {
    return browser.storage.local
      .get(['uploadIconSelector', 'bidTabSelector'])
      .then((res) => ({
        uploadIconSelector:
          res && typeof res.uploadIconSelector === 'string' ? res.uploadIconSelector : '',
        bidTabSelector:
          res && typeof res.bidTabSelector === 'string' ? res.bidTabSelector : '',
      }))
      .catch(() => ({ uploadIconSelector: '', bidTabSelector: '' }));
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function showPageBanner(text, isError = false) {
    try {
      if (window.frameElement && window.frameElement.id === SILENT_COMPLIANCE_FRAME_ID) {
        return;
      }
      const existing = document.getElementById('urc-wesm-mpi-banner');
      if (existing) existing.remove();

      const bar = document.createElement('div');
      bar.id = 'urc-wesm-mpi-banner';
      bar.setAttribute('role', 'status');
      bar.style.position = 'fixed';
      bar.style.top = '12px';
      bar.style.right = '12px';
      bar.style.zIndex = '2147483647';
      bar.style.display = 'flex';
      bar.style.alignItems = 'center';
      bar.style.gap = '10px';
      bar.style.maxWidth = '420px';
      bar.style.padding = '10px 14px';
      bar.style.borderRadius = '10px';
      bar.style.fontFamily = 'Segoe UI, Arial, sans-serif';
      bar.style.fontSize = '12.5px';
      bar.style.fontWeight = '700';
      bar.style.color = '#FFFFFF';
      bar.style.backgroundColor = isError ? '#DC2626' : '#059669';
      bar.style.boxShadow = '0 10px 25px rgba(0,0,0,0.35)';
      bar.style.border = '1px solid rgba(255,255,255,0.25)';

      const msgSpan = document.createElement('span');
      msgSpan.textContent = text;
      bar.appendChild(msgSpan);

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.textContent = '×';
      closeBtn.setAttribute('aria-label', 'Dismiss notification');
      closeBtn.style.background = 'rgba(255,255,255,0.18)';
      closeBtn.style.color = '#FFFFFF';
      closeBtn.style.border = 'none';
      closeBtn.style.borderRadius = '6px';
      closeBtn.style.cursor = 'pointer';
      closeBtn.style.fontSize = '14px';
      closeBtn.style.lineHeight = '1';
      closeBtn.style.padding = '3px 7px';
      closeBtn.addEventListener('click', () => bar.remove());
      bar.appendChild(closeBtn);

      document.body.appendChild(bar);
      setTimeout(() => {
        if (bar.parentNode) bar.remove();
      }, 15000);
    } catch {
      // ignore banner errors
    }
  }

  // One-time interactive element picker for icon-only buttons / custom tabs
  let activePickerCleanup = null;

  function startElementPicker(mode) {
    if (activePickerCleanup) {
      activePickerCleanup();
      activePickerCleanup = null;
    }

    const storageKey = mode === 'bidTab' ? 'bidTabSelector' : 'uploadIconSelector';
    const promptLabel =
      mode === 'bidTab'
        ? 'Click the Bid/Offer tab once (Press Esc to cancel)'
        : 'Click the Upload Bid icon once (Press Esc to cancel)';

    const tip = document.createElement('div');
    tip.id = 'urc-wesm-picker-tip';
    tip.textContent = promptLabel;
    tip.style.position = 'fixed';
    tip.style.top = '12px';
    tip.style.left = '50%';
    tip.style.transform = 'translateX(-50%)';
    tip.style.zIndex = '2147483647';
    tip.style.background = '#F59E0B';
    tip.style.color = '#0F172A';
    tip.style.padding = '10px 18px';
    tip.style.borderRadius = '10px';
    tip.style.fontFamily = 'Segoe UI, Arial, sans-serif';
    tip.style.fontSize = '13px';
    tip.style.fontWeight = '800';
    tip.style.boxShadow = '0 10px 25px rgba(0,0,0,0.4)';
    document.body.appendChild(tip);

    let lastHover = null;
    let prevOutline = '';

    const clearHover = () => {
      if (lastHover) {
        try {
          lastHover.style.outline = prevOutline;
        } catch {}
        lastHover = null;
      }
    };

    const onMove = (e) => {
      const target = e.target;
      if (!target || target === tip || target === document.body || target === document.documentElement) {
        return;
      }
      if (lastHover !== target) {
        clearHover();
        lastHover = target;
        prevOutline = target.style.outline || '';
        target.style.outline = '3px solid #F59E0B';
      }
    };

    const cleanup = () => {
      clearHover();
      document.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey, true);
      if (tip.parentNode) tip.remove();
      activePickerCleanup = null;
    };

    const onClick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const raw = e.target;
      // Only climb up if user clicked inside an SVG/path; preserve exact icon/img/button otherwise
      const rawTag = raw && raw.tagName ? raw.tagName.toLowerCase() : '';
      const picked =
        rawTag === 'path' || rawTag === 'rect' || rawTag === 'circle' || rawTag === 'polygon' || rawTag === 'svg'
          ? (raw.closest && raw.closest('button, a, [role="tab"], [role="button"], [onclick], div')) || raw
          : (raw && raw.closest && raw.closest('button, a, [role="tab"], [role="button"]')) || raw;
      clearHover();
      const selector = buildUniqueSelector(picked);
      cleanup();
      if (selector) {
        browser.storage.local.set({ [storageKey]: selector }).then(() => {
          showPageBanner(
            `Saved ${mode === 'bidTab' ? 'Bid/Offer tab' : 'Upload Bid icon'}! You are ready to upload.`
          );
        });
      }
    };

    const onKey = (e) => {
      if (e.key === 'Escape') {
        cleanup();
      }
    };

    document.addEventListener('mousemove', onMove, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey, true);
    activePickerCleanup = cleanup;
    return { ok: true, mode };
  }

  function readInputFileCount(input) {
    try {
      const pageInput = input.wrappedJSObject || input;
      const len = pageInput && pageInput.files ? pageInput.files.length : 0;
      const rawLen = input && input.files ? input.files.length : 0;
      return Math.max(len, rawLen);
    } catch {
      try {
        return input && input.files ? input.files.length : 0;
      } catch {
        return 0;
      }
    }
  }

  function assignXmlFileToInput(input, fileName, xmlText) {
    if (!input) return { ok: false, error: 'Missing file input element.' };
    const doc = input.ownerDocument || document;
    const pageWin = doc.defaultView || window;
    const rawPageWin = pageWin.wrappedJSObject || pageWin;
    const pageInput = input.wrappedJSObject || input;

    // Clear any previously attached file so re-uploading the same filename triggers onchange cleanly
    try {
      if (readInputFileCount(input) > 0) {
        input.value = '';
      }
    } catch {}

    const fireEvents = (EventCtor) => {
      try {
        input.dispatchEvent(new EventCtor('input', { bubbles: true, composed: true }));
      } catch {}
      try {
        input.dispatchEvent(new EventCtor('change', { bubbles: true, composed: true }));
      } catch {
        try {
          const ev = doc.createEvent('Event');
          ev.initEvent('change', true, true);
          input.dispatchEvent(ev);
        } catch {}
      }
      // Some legacy ASP.NET/JSP portals bind directly to onchange property without addEventListener
      try {
        if (typeof pageInput.onchange === 'function') {
          let ev;
          try {
            ev = new rawPageWin.Event('change', { bubbles: true });
          } catch {
            ev = undefined;
          }
          pageInput.onchange.call(pageInput, ev);
        }
      } catch {}
    };

    const attempts = [
      // 1. Content-script File + DataTransfer (avoids Firefox Xray Permission denied on raw [xmlText])
      () => {
        const xmlFile = new File([xmlText], fileName, {
          type: 'application/xml',
          lastModified: Date.now(),
        });
        const dt = new DataTransfer();
        dt.items.add(xmlFile);
        input.files = dt.files;
        return Event;
      },
      // 2. Page-window File + DataTransfer with cloneInto (true page-compartment File for strict page checks)
      () => {
        const FileCtor = rawPageWin.File || pageWin.File || File;
        const DataTransferCtor = rawPageWin.DataTransfer || pageWin.DataTransfer || DataTransfer;
        const parts = typeof cloneInto === 'function' ? cloneInto([xmlText], rawPageWin) : [xmlText];
        const opts =
          typeof cloneInto === 'function'
            ? cloneInto({ type: 'application/xml', lastModified: Date.now() }, rawPageWin)
            : { type: 'application/xml', lastModified: Date.now() };
        const xmlFile = new FileCtor(parts, fileName, opts);
        const dt = new DataTransferCtor();
        dt.items.add(xmlFile);
        try {
          pageInput.files = dt.files;
        } catch {
          input.files = dt.files;
        }
        return rawPageWin.Event || pageWin.Event || Event;
      },
      // 3. Prototype files setter fallback (bypasses shadowed input.files properties)
      () => {
        const xmlFile = new File([xmlText], fileName, {
          type: 'text/xml',
          lastModified: Date.now(),
        });
        const dt = new DataTransfer();
        dt.items.add(xmlFile);
        const proto = (pageWin.HTMLInputElement && pageWin.HTMLInputElement.prototype) || HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'files')?.set;
        if (setter) {
          setter.call(input, dt.files);
        } else {
          input.files = dt.files;
        }
        return Event;
      },
    ];

    let lastErr = '';
    for (let i = 0; i < attempts.length; i++) {
      try {
        const evCtor = attempts[i]();
        if (readInputFileCount(input) > 0) {
          fireEvents(evCtor);
          try {
            input.style.outline = '2px solid #10B981';
            input.style.outlineOffset = '2px';
          } catch {}
          return { ok: true, method: `assign_${i + 1}` };
        }
      } catch (err) {
        lastErr = err && err.message ? err.message : String(err);
      }
    }

    return { ok: false, error: lastErr || 'Browser left input.files empty after assignment.' };
  }

  function tryAttachToCandidates(candidates, fileName, xmlText) {
    let lastError = '';
    for (const cand of candidates) {
      if (!cand || !cand.input || cand.disabled) continue;
      const res = assignXmlFileToInput(cand.input, fileName, xmlText);
      if (res && res.ok) {
        return { ok: true, target: cand, method: res.method };
      }
      if (res && res.error) lastError = res.error;
    }
    return { ok: false, target: null, error: lastError };
  }

  async function waitForFileInput(timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const docs = collectAccessibleDocs(document);
      const found = findFileInputs(docs).filter((f) => !f.disabled);
      if (found.length > 0 && (found[0].inUploadDialog || found[0].visible || Date.now() + 300 >= deadline)) {
        return found;
      }
      await sleep(220);
    }
    const finalDocs = collectAccessibleDocs(document);
    return findFileInputs(finalDocs).filter((f) => !f.disabled);
  }

  function findIemopUploadIcon(docs) {
    const exactSelectors = [
      '#NewMaster1_UPLOAD',
      'div[id$="_UPLOAD"][title*="Upload" i]',
      'div.uploadEnabled[title*="Upload" i]',
      '[id$="_UPLOAD"]',
    ];
    for (const sel of exactSelectors) {
      const hit = findClickableBySelector(docs, sel);
      if (hit) return hit;
    }
    return null;
  }

  function handleAttachOnlySync(job) {
    try {
      const docs = collectAccessibleDocs(document);
      const candidates = findFileInputs(docs).filter((f) => !f.disabled);
      if (candidates.length === 0) return null;
      const attached = tryAttachToCandidates(candidates, job.fileName, job.xmlText);
      if (!attached.ok) {
        lastAction = {
          at: new Date().toISOString(),
          method: 'attach_only',
          ok: false,
          error: attached.error,
          fileName: job.fileName,
        };
        return {
          ok: false,
          handledByFrame: true,
          code: 'ATTACH_FAILED',
          message: `Found the file input, but attaching ${job.fileName} failed: ${attached.error}`,
        };
      }
      showPageBanner(`Attached ${job.fileName} — Review and click Upload/Submit manually.`, false);
      lastAction = {
        at: new Date().toISOString(),
        method: attached.method || 'attach_only',
        ok: true,
        fileName: job.fileName,
      };
      return {
        ok: true,
        handledByFrame: true,
        code: 'ATTACHED',
        message: `Attached ${job.fileName} in Firefox! Stopped safely before Submit.`,
      };
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      return {
        ok: false,
        handledByFrame: true,
        code: 'ATTACH_FAILED',
        message: `Error attaching ${job.fileName}: ${msg}`,
      };
    }
  }

  async function waitForUploadButton(savedSelector, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const docs = collectAccessibleDocs(document);
      const savedBtn = findClickableBySelector(docs, savedSelector);
      const iemopBtn = findIemopUploadIcon(docs);
      const hit = savedBtn || iemopBtn || findClickableByPattern(docs, UPLOAD_BTN_RE, true);
      if (hit) return { btn: hit, source: savedBtn ? 'saved' : iemopBtn ? 'iemop' : 'auto' };
      await sleep(250);
    }
    return { btn: null, source: '' };
  }

  async function waitForFileInputOrDialog(timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    let sawDialog = false;
    while (Date.now() < deadline) {
      const docs = collectAccessibleDocs(document);
      const found = findFileInputs(docs).filter((f) => !f.disabled);
      if (found.length > 0 && (found[0].inUploadDialog || found[0].visible || Date.now() + 250 >= deadline)) {
        return { targets: found, sawDialog: true };
      }
      if (hasUploadSubmitDialog(docs)) sawDialog = true;
      await sleep(200);
    }
    const finalDocs = collectAccessibleDocs(document);
    const finalFound = findFileInputs(finalDocs).filter((f) => !f.disabled);
    return { targets: finalFound, sawDialog: sawDialog || hasUploadSubmitDialog(finalDocs) };
  }

  function isMpiWindowTitle(title) {
    return /-\s*MPI\s*-/i.test(title || '') && !/\/logon\.do\b/i.test(window.location.href || '');
  }

  function findBidOfferTab(docs) {
    // 1. Exact IEMOP Bid/Offer tab ID (#Menu.mainMenu) when its text matches Bid/Offer
    for (const doc of docs) {
      try {
        const exact = doc.getElementById('Menu.mainMenu');
        if (exact && isVisible(exact)) {
          const txt = (exact.innerText || exact.textContent || '').replace(/\s+/g, ' ').trim();
          if (BID_TAB_RE.test(txt) && !BID_TAB_DENY_RE.test(txt)) return exact;
        }
      } catch {}
    }

    // 2. Top menu tab items matching Bid/Offer
    const tabSelectors =
      '.TabMenuItem, .TabMenuItemSelected, [id^="Menu."], [role="tab"], .nav-tabs a, .nav-tabs li';
    for (const doc of docs) {
      try {
        const els = doc.querySelectorAll(tabSelectors);
        for (const el of els) {
          if (!isVisible(el)) continue;
          const rect = el.getBoundingClientRect();
          if (rect.width > 280 || rect.height > 90) continue;
          const txt = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
          if (BID_TAB_RE.test(txt) && !BID_TAB_DENY_RE.test(txt) && txt.length <= 45) return el;
        }
      } catch {}
    }

    // 3. Fallback: compact clickable element whose exact text is Bid/Offer
    for (const doc of docs) {
      try {
        const els = doc.querySelectorAll('div, li, td, a, button, span');
        for (const el of els) {
          if (!isVisible(el)) continue;
          const rect = el.getBoundingClientRect();
          if (rect.width > 240 || rect.height > 70) continue;
          const txt = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
          if (/^bids?\s*(?:\/|&)?\s*offers?(?:\s*submission)?$/i.test(txt) && !BID_TAB_DENY_RE.test(txt)) {
            return el;
          }
        }
      } catch {}
    }
    return null;
  }

  function isBidOfferTabSelected(el) {
    if (!el) return false;
    const cls = String(el.className || '');
    if (hasSelectedClassToken(cls)) return true;
    if (el.getAttribute && el.getAttribute('aria-selected') === 'true') return true;
    try {
      const parent = el.parentElement;
      if (parent && hasActiveClassToken(parent.className || '', /\b(active|selected|current)\b/i)) {
        return true;
      }
    } catch {}
    return false;
  }

  function hasAnyUploadButtonNow(docs, savedUploadSelector) {
    const savedBtn = findClickableBySelector(docs, savedUploadSelector);
    const iemopBtn = findIemopUploadIcon(docs);
    return Boolean(savedBtn || iemopBtn || findClickableByPattern(docs, UPLOAD_BTN_RE, true));
  }

  function isUnsafePopupElement(el) {
    if (!el || !el.getAttribute) return false;
    const tgt = String(el.getAttribute('target') || '').toLowerCase();
    if (tgt === '_blank' || tgt === '_new') return true;
    const rawOnclick = String(el.getAttribute('onclick') || '');
    const rawHref = String(el.getAttribute('href') || '');
    return /window\.open|openwindow|showmodaldialog/i.test(`${rawOnclick} ${rawHref}`);
  }

  function buildTabClickCandidates(el) {
    if (!el) return [];
    const seen = new Set();
    const out = [];
    const add = (node) => {
      if (!node || node.nodeType !== 1 || seen.has(node)) return;
      if (isUnsafePopupElement(node)) return;
      seen.add(node);
      out.push(node);
    };

    try {
      const innerInteractive = el.querySelector('a, button, [onclick], [role="tab"]');
      if (innerInteractive && isVisible(innerInteractive)) {
        add(innerInteractive);
      }
    } catch {}

    add(el);

    try {
      const closestInteractive = el.closest('a, button, [onclick], [role="tab"], li, td');
      if (closestInteractive && closestInteractive !== el && isVisible(closestInteractive)) {
        add(closestInteractive);
      }
    } catch {}

    try {
      const innerSpan = el.querySelector('span, img');
      if (innerSpan && isVisible(innerSpan)) add(innerSpan);
    } catch {}

    return out;
  }

  function invokeSingleTabClick(target, preferNativeClick = true) {
    if (!target || isUnsafePopupElement(target)) return false;
    const doc = target.ownerDocument || document;
    const win = doc.defaultView || window;
    const pageEl = target.wrappedJSObject || target;

    if (preferNativeClick) {
      try {
        if (typeof pageEl.click === 'function') {
          pageEl.click();
          pushActionLog({ method: 'tab.pageClick', ok: true, id: target.id || '', tag: target.tagName });
          return true;
        }
      } catch (err) {
        pushActionLog({
          method: 'tab.pageClick',
          ok: false,
          error: err && err.message ? err.message : String(err),
        });
      }
    }

    try {
      if (typeof pageEl.onclick === 'function') {
        let evt;
        try {
          evt = new win.MouseEvent('click', { bubbles: true, cancelable: true, view: win });
        } catch {
          evt = undefined;
        }
        pageEl.onclick.call(pageEl, evt);
        pushActionLog({ method: 'tab.onclick', ok: true, id: target.id || '', tag: target.tagName });
        return true;
      }
    } catch (err) {
      pushActionLog({
        method: 'tab.onclick',
        ok: false,
        error: err && err.message ? err.message : String(err),
      });
    }

    return dispatchPageMouseClick(target);
  }

  function clickTabOnce(el) {
    const candidates = buildTabClickCandidates(el);
    if (candidates.length === 0) return false;
    return invokeSingleTabClick(candidates[0], true);
  }

  function clickTabFallback(el) {
    const candidates = buildTabClickCandidates(el);
    if (candidates.length === 0) return false;
    let tried = false;
    for (let i = 0; i < candidates.length; i++) {
      const cand = candidates[i];
      if (i === 0) {
        // First candidate already got native click; try mouse dispatch + explicit onclick
        if (dispatchPageMouseClick(cand)) tried = true;
        invokeSingleTabClick(cand, false);
      } else {
        if (invokeSingleTabClick(cand, true)) tried = true;
      }
    }
    return tried;
  }

  async function ensureBidOfferTab(savedUploadSelector) {
    const docs = collectAccessibleDocs(document);
    const bidTab = findBidOfferTab(docs);
    if (!bidTab) {
      return { switched: false, foundTab: false, alreadySelected: false };
    }
    if (isBidOfferTabSelected(bidTab) && hasAnyUploadButtonNow(docs, savedUploadSelector)) {
      return { switched: false, foundTab: true, alreadySelected: true };
    }
    if (isBidOfferTabSelected(bidTab)) {
      // Tab looks selected; wait briefly in case Upload Bid button is still mounting
      const quickHit = await waitForUploadButton(savedUploadSelector, 1500);
      if (quickHit.btn) {
        return { switched: false, foundTab: true, alreadySelected: true };
      }
    }

    clickTabOnce(bidTab);
    const deadline = Date.now() + 8000;
    const startedAt = Date.now();
    let firedFallback = false;

    while (Date.now() < deadline) {
      await sleep(250);
      const nowDocs = collectAccessibleDocs(document);
      if (hasAnyUploadButtonNow(nowDocs, savedUploadSelector)) {
        await sleep(150);
        return { switched: true, foundTab: true, alreadySelected: false };
      }
      const nowBidTab = findBidOfferTab(nowDocs);
      if (nowBidTab && isBidOfferTabSelected(nowBidTab)) {
        // Bid/Offer is now selected; give Upload Bid icon a moment to finish rendering
        const btnAfter = await waitForUploadButton(savedUploadSelector, 2500);
        if (btnAfter.btn) {
          await sleep(150);
          return { switched: true, foundTab: true, alreadySelected: false };
        }
      }
      if (!firedFallback && Date.now() - startedAt >= 1200) {
        firedFallback = true;
        clickTabFallback(nowBidTab || bidTab);
      }
    }

    return { switched: true, foundTab: true, alreadySelected: false };
  }

  async function handleAttachJob(job) {
    try {
      const saved = await getSavedSelectors();

      // 1. Always switch to the Bid/Offer tab first if the user is on Compliance or any other tab
      const tabRes = await ensureBidOfferTab(saved.uploadIconSelector);

      const docs = collectAccessibleDocs(document);
      let candidates = findFileInputs(docs).filter((f) => !f.disabled);
      const hasReadyInputNow = () =>
        candidates.length > 0 && (candidates[0].inUploadDialog || candidates[0].visible);

      // 2. If the Upload & Submit dialog is already open, wait directly for its file input (do NOT re-click Upload Bid)
      let clickedUploadIcon = false;
      let clickedInfo = '';
      let sawDialog = hasUploadSubmitDialog(docs);
      if (!hasReadyInputNow() && sawDialog) {
        candidates = await waitForFileInput(4000);
      }

      // 3. Trigger Upload Bid icon (#NewMaster1_UPLOAD / saved selector) once (with safe fallback only if no dialog opened)
      if (!hasReadyInputNow()) {
        const foundBtn = await waitForUploadButton(saved.uploadIconSelector, 5000);
        const uploadBtn = foundBtn.btn;
        if (uploadBtn) {
          clickedUploadIcon = true;
          clickedInfo = `${foundBtn.source}:${describeElement(uploadBtn)}`;

          const isIemopUpload =
            uploadBtn.id === 'NewMaster1_UPLOAD' ||
            /_UPLOAD$/i.test(uploadBtn.id || '') ||
            /uploadSubmit|display_sendAction/i.test(uploadBtn.getAttribute('onclick') || '');

          let usedMethod = '';
          if (isIemopUpload) {
            const res = invokeIemopUploadDialog(uploadBtn);
            if (res.ok) {
              usedMethod = res.method;
              clickedInfo += `+${res.method}`;
            } else {
              dispatchPageMouseClick(uploadBtn) || triggerElementClick(uploadBtn);
              usedMethod = 'pageClick';
              clickedInfo += `+pageClick(${res.errors.join('; ')})`;
            }
          } else {
            dispatchPageMouseClick(uploadBtn) || triggerElementClick(uploadBtn);
            usedMethod = 'pageClick';
          }

          // First wait 2.5s; if neither file input nor Upload & Submit dialog appeared at all, retry ONCE via alternate method
          let check = await waitForFileInputOrDialog(2500);
          candidates = check.targets;
          sawDialog = check.sawDialog;

          if (candidates.length === 0 && !sawDialog) {
            const retryBtn =
              findClickableBySelector(collectAccessibleDocs(document), saved.uploadIconSelector) ||
              findIemopUploadIcon(collectAccessibleDocs(document)) ||
              uploadBtn;
            if (retryBtn) {
              if (isIemopUpload && usedMethod === 'pageEl.onclick') {
                const host = findDisplaySendActionHost(retryBtn);
                if (host) {
                  try {
                    const args = parseDisplaySendActionArgs(retryBtn.getAttribute ? retryBtn.getAttribute('onclick') : '');
                    const opts =
                      typeof cloneInto === 'function' ? cloneInto(args.opts, host.pageWin) : args.opts;
                    host.fn.call(host.pageWin, args.arg1, args.arg2, args.arg3, args.arg4, opts, args.arg6);
                    clickedInfo += '+retry:display_sendAction';
                  } catch {
                    dispatchPageMouseClick(retryBtn) || triggerElementClick(retryBtn);
                    clickedInfo += '+retry:pageClick';
                  }
                } else {
                  dispatchPageMouseClick(retryBtn) || triggerElementClick(retryBtn);
                  clickedInfo += '+retry:pageClick';
                }
              } else {
                triggerElementClick(retryBtn);
                clickedInfo += '+retry:triggerClick';
              }
            }
            check = await waitForFileInputOrDialog(6500);
            candidates = check.targets;
            sawDialog = check.sawDialog;
          } else if (candidates.length === 0 && sawDialog) {
            // Dialog IS open — just wait patiently for its file input (never click Upload Bid again)
            check = await waitForFileInputOrDialog(6500);
            candidates = check.targets;
            sawDialog = check.sawDialog || sawDialog;
          }
        }
      }

      if (candidates.length === 0) {
        const finalDocs = collectAccessibleDocs(document);
        return {
          ok: false,
          handledByFrame: true,
          clickedUploadIcon,
          clickedInfo,
          sawDialog,
          frameCount: finalDocs.length,
          code: clickedUploadIcon ? 'WAIT_FOR_POPUP' : 'INPUT_NOT_FOUND',
          message: clickedUploadIcon
            ? `Clicked (${clickedInfo})${sawDialog ? ' and Upload & Submit opened' : ''}, waiting for file input.`
            : 'Could not find the Upload Bid button in the Bid/Offer tab. Click the Firefox extension icon → "Pick Upload Bid Icon", click that icon once, and try Upload File again.',
        };
      }

      // 4. Attach XML directly to the best Browse <input type="file"> (tries all ranked candidates cleanly)
      const attached = tryAttachToCandidates(candidates, job.fileName, job.xmlText);
      if (!attached.ok) {
        return {
          ok: false,
          handledByFrame: true,
          clickedUploadIcon,
          clickedInfo,
          code: 'ATTACH_FAILED',
          message: `Found ${candidates.length} file input(s), but Firefox did not accept ${job.fileName} (${attached.error}). Refresh the - MPI - tab once and retry.`,
        };
      }
      const switchPrefix = tabRes.switched ? 'Switched to Bid/Offer tab and attached' : 'Attached';
      const doneMsg = `${switchPrefix} ${job.fileName} directly via Browse input — Review and click Submit manually.`;
      showPageBanner(doneMsg, false);

      return {
        ok: true,
        handledByFrame: true,
        switchedToBidOffer: Boolean(tabRes.switched),
        code: 'ATTACHED',
        message: `${switchPrefix} ${job.fileName} in Firefox (no OS file dialog needed)! Stopped safely before Submit.`,
      };
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      return {
        ok: false,
        handledByFrame: true,
        code: 'ATTACH_ERROR',
        message: `Error while attaching ${job.fileName} in Firefox: ${msg}`,
      };
    }
  }

  function inspectDomSummary() {
    const docs = collectAccessibleDocs(document);
    const inputs = findFileInputs(docs).map((f) => ({
      id: f.input.id || '',
      name: f.input.name || '',
      accept: f.input.accept || '',
      visible: f.visible,
    }));

    const iconCandidates = [];
    for (const doc of docs) {
      let els = [];
      try {
        els = doc.querySelectorAll('button, a, img, input[type="button"], input[type="image"], [onclick]');
      } catch {
        continue;
      }
      for (const el of els) {
        if (!isVisible(el)) continue;
        const signals = getRichElementSignals(el);
        if (/upload|bid|offer|import|file/i.test(signals)) {
          iconCandidates.push({
            tag: el.tagName,
            id: el.id || '',
            title: el.getAttribute('title') || '',
            alt: el.getAttribute('alt') || '',
            src: el.getAttribute('src') || '',
            cls: String(el.className || '').slice(0, 60),
            text: getElementLabel(el).slice(0, 40),
            selector: buildUniqueSelector(el),
          });
        }
        if (iconCandidates.length >= 25) break;
      }
    }

    return {
      ok: true,
      title: document.title,
      url: window.location.href,
      frameCount: docs.length,
      fileInputs: inputs,
      iconCandidates,
    };
  }

  function collectFramesSummary(rootDoc) {
    const out = [];
    try {
      const frames = rootDoc.querySelectorAll('iframe, frame');
      for (const f of frames) {
        let sameOrigin = false;
        let childTitle = '';
        let childUrl = '';
        let childFileInputs = 0;
        try {
          if (f.contentDocument) {
            sameOrigin = true;
            childTitle = f.contentDocument.title || '';
            childUrl = f.contentWindow?.location?.href || '';
            childFileInputs = f.contentDocument.querySelectorAll('input[type="file"]').length;
          }
        } catch {
          sameOrigin = false;
        }
        out.push({
          tag: f.tagName,
          id: f.id || '',
          name: f.name || '',
          src: (f.getAttribute('src') || '').slice(0, 180),
          visible: isVisible(f),
          sameOrigin,
          childTitle,
          childUrl: childUrl.slice(0, 180),
          childFileInputs,
        });
      }
    } catch {
      // ignore
    }
    return out;
  }

  function collectUploadInputsAndDialogs(docs) {
    const uploadRelatedInputs = [];
    const dialogs = [];
    const seenDialog = new Set();

    for (const doc of docs) {
      try {
        const inputs = doc.querySelectorAll('input, textarea, object, embed');
        for (const inp of inputs) {
          const sig = [
            inp.type,
            inp.id,
            inp.name,
            inp.className,
            inp.getAttribute('title'),
            inp.getAttribute('accept'),
          ]
            .filter(Boolean)
            .join(' ');
          if (inp.type === 'file' || /file|upload|browse|submit|xml|attach/i.test(sig)) {
            uploadRelatedInputs.push({
              tag: inp.tagName,
              type: inp.type || '',
              id: inp.id || '',
              name: inp.name || '',
              accept: inp.getAttribute('accept') || '',
              cls: String(inp.className || '').slice(0, 80),
              visible: isVisible(inp),
              valueLen: inp.type === 'file' ? (inp.files ? inp.files.length : 0) : undefined,
            });
          }
          if (uploadRelatedInputs.length >= 25) break;
        }
      } catch {}

      try {
        const candidates = doc.querySelectorAll(
          '[role="dialog"], [id*="dialog" i], [class*="dialog" i], [class*="modal" i], [id*="uploadSubmit" i], [id*="upload" i], [class*="popup" i], form[enctype*="multipart" i]'
        );
        for (const el of candidates) {
          if (seenDialog.has(el)) continue;
          seenDialog.add(el);
          if (el.id === 'NewMaster1_UPLOAD') continue;
          const visible = isVisible(el);
          const html = String(el.outerHTML || '');
          const important =
            /uploadSubmit|multipart|type=["']file["']|Upload\s*&\s*Submit/i.test(html) ||
            (visible && /dialog|modal|popup/i.test(`${el.id} ${el.className}`));
          if (!important) continue;
          dialogs.push({
            tag: el.tagName,
            id: el.id || '',
            cls: String(el.className || '').slice(0, 80),
            visible,
            text: (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 160),
            htmlSnippet: html.slice(0, 600),
          });
          if (dialogs.length >= 10) break;
        }
      } catch {}
    }

    return { uploadRelatedInputs, dialogs };
  }

  async function inspectDomSummaryWithSaved() {
    const base = inspectDomSummary();
    const saved = await getSavedSelectors();
    const docs = collectAccessibleDocs(document);
    const savedUploadEl = saved.uploadIconSelector
      ? findClickableBySelector(docs, saved.uploadIconSelector)
      : null;
    const iemopUploadEl = savedUploadEl || findIemopUploadIcon(docs);
    const host = findDisplaySendActionHost(iemopUploadEl || document.body);
    let pageOnclickType = 'missing';
    let uploadOnclickPreview = '';
    try {
      const pageEl = iemopUploadEl && (iemopUploadEl.wrappedJSObject || iemopUploadEl);
      pageOnclickType = pageEl ? typeof pageEl.onclick : 'no-element';
      if (pageEl && typeof pageEl.onclick === 'function') {
        uploadOnclickPreview = String(pageEl.onclick).slice(0, 400);
      }
    } catch (err) {
      pageOnclickType = `error:${err && err.message ? err.message : String(err)}`;
    }
    let displaySendActionPreview = '';
    try {
      if (host && host.fn) {
        displaySendActionPreview = String(host.fn).slice(0, 800);
      }
    } catch {}
    const hasUploadTextVisible = (() => {
      try {
        const bodyTxt = (document.body?.innerText || '').replace(/\s+/g, ' ');
        return /upload\s*&\s*submit/i.test(bodyTxt);
      } catch {
        return false;
      }
    })();
    const extra = collectUploadInputsAndDialogs(docs);
    const complianceFilterControls = (() => {
      const out = [];
      for (const doc of docs) {
        try {
          const els = doc.querySelectorAll('select, input, button, a, input[type="button"], input[type="submit"], input[type="image"]');
          for (const el of els) {
            const visible = isVisible(el);
            if (!visible && el.tagName !== 'SELECT') continue;
            const tag = el.tagName.toLowerCase();
            if (tag === 'input' && ['hidden', 'file', 'checkbox', 'radio'].includes((el.type || '').toLowerCase())) continue;
            const rect = el.getBoundingClientRect();
            if (rect.width > 320 || rect.height > 90) continue;
            const ctx = typeof getControlContextText === 'function' ? getControlContextText(el, doc) : '';
            const val = cleanText(el.value || el.innerText || el.textContent || '');
            const sig = getRichElementSignals(el).slice(0, 120);
            if (!/time|date|end|start|search|refresh|retrieve|query|filter|load|view|update|go/i.test(`${ctx} ${val} ${sig}`)) {
              continue;
            }
            out.push({
              tag,
              type: el.type || '',
              id: el.id || '',
              name: el.name || '',
              visible,
              readOnly: Boolean(el.readOnly),
              disabled: Boolean(el.disabled),
              val: val.slice(0, 60),
              ctx: ctx.slice(0, 90),
              optionsSample:
                tag === 'select'
                  ? Array.from(el.options || []).slice(0, 8).map((o) => cleanText(o.textContent || o.value || ''))
                  : undefined,
            });
            if (out.length >= 25) break;
          }
        } catch {}
        if (out.length >= 25) break;
      }
      return out;
    })();
    const bidOfferDiag = (() => {
      const tablesSummary = [];
      const nominationCandidates = [];
      const validKeywordHits = [];
      const activeTabs = [];
      for (const doc of docs) {
        try {
          for (const el of doc.querySelectorAll('.TabMenuItemSelected, [aria-selected="true"]')) {
            if (!isVisible(el)) continue;
            activeTabs.push({
              tag: el.tagName,
              id: el.id || '',
              cls: String(el.className || '').slice(0, 80),
              text: cleanText(el.innerText || el.textContent || '').slice(0, 60),
            });
            if (activeTabs.length >= 6) break;
          }
        } catch {}
        try {
          for (const tbl of Array.from(doc.querySelectorAll('table'))) {
            if (!isVisible(tbl)) continue;
            const idCls = `${tbl.id || ''} ${typeof tbl.className === 'string' ? tbl.className : ''}`;
            const rows = Array.from(tbl.rows || []);
            const sampleTxt = cleanText(tbl.innerText || tbl.textContent || '').slice(0, 500);
            const hasInterest =
              /NewMaster|master|grid|list|bid|offer|nomination/i.test(idCls) ||
              /\bvalid(?:ated)?\b|\bnominations?\b/i.test(sampleTxt) ||
              STRICT_DATE_LIKE_RE.test(sampleTxt);
            if (!hasInterest || rows.length === 0) continue;
            const sampleRows = [];
            for (const tr of rows.slice(0, 8)) {
              if (!isVisible(tr)) continue;
              const cells = Array.from(tr.children)
                .filter((c) => c.tagName === 'TD' || c.tagName === 'TH')
                .slice(0, 10)
                .map((c) => cleanText(c.innerText || c.textContent || '').slice(0, 48));
              const win = (doc && doc.defaultView) || window;
              let bg = '';
              try { bg = String(win.getComputedStyle(tr).backgroundColor || ''); } catch {}
              sampleRows.push({
                id: tr.id || '',
                cls: String(tr.className || '').slice(0, 80),
                ariaSelected: tr.getAttribute?.('aria-selected') || '',
                bg,
                hasNestedTable: Boolean(tr.querySelector?.('table')),
                onclick: String(tr.getAttribute?.('onclick') || '').slice(0, 180),
                onmousedown: String(tr.getAttribute?.('onmousedown') || '').slice(0, 120),
                cells,
              });
              if (sampleRows.length >= 6) break;
            }
            tablesSummary.push({
              id: tbl.id || '',
              cls: String(tbl.className || '').slice(0, 80),
              rowCount: rows.length,
              sampleRows,
            });
            if (tablesSummary.length >= 8) break;
          }
        } catch {}
        try {
          for (const el of doc.querySelectorAll('a, button, [role="tab"], .TabMenuItem, .TabMenuItemSelected, [onclick], li, td, div, span')) {
            if (!isVisible(el)) continue;
            const txt = cleanText(el.innerText || el.textContent || '');
            if (!txt || txt.length > 40) continue;
            if (/\bnominations?\b/i.test(txt) && nominationCandidates.length < 8) {
              const r = getTopViewportRect(el);
              nominationCandidates.push({
                tag: el.tagName,
                id: el.id || '',
                cls: String(el.className || '').slice(0, 80),
                text: txt,
                onclick: String(el.getAttribute?.('onclick') || '').slice(0, 180),
                rect: r ? { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left) } : null,
                parentId: el.parentElement?.id || '',
                parentCls: String(el.parentElement?.className || '').slice(0, 60),
              });
            }
            if (/^valid(?:ated|ity)?$/i.test(txt) && validKeywordHits.length < 8) {
              const tr = el.closest?.('tr');
              validKeywordHits.push({
                tag: el.tagName,
                id: el.id || '',
                cls: String(el.className || '').slice(0, 60),
                text: txt,
                trId: tr?.id || '',
                trCls: String(tr?.className || '').slice(0, 80),
                trOnclick: String(tr?.getAttribute?.('onclick') || '').slice(0, 180),
                trHtml: tr ? String(tr.outerHTML || '').slice(0, 420) : '',
              });
            }
          }
        } catch {}
      }
      return { activeTabs, tablesSummary, nominationCandidates, validKeywordHits };
    })();
    return {
      ...base,
      contentVersion: CONTENT_VERSION,
      isTopFrame: window === window.top,
      lastAction,
      actionLog,
      displaySendActionFound: Boolean(host),
      displaySendActionOnTop: Boolean(window.top?.wrappedJSObject?.display_sendAction),
      displaySendActionPreview,
      uploadOnclickType: pageOnclickType,
      uploadOnclickPreview,
      hasUploadTextVisible,
      frames: collectFramesSummary(document),
      uploadRelatedInputs: extra.uploadRelatedInputs,
      dialogs: extra.dialogs,
      complianceFilterControls,
      bidOfferDiag,
      savedUploadSelector: saved.uploadIconSelector || '',
      savedUploadHtml: savedUploadEl ? String(savedUploadEl.outerHTML || '').slice(0, 600) : '',
      savedBidTabSelector: saved.bidTabSelector || '',
    };
  }

  async function handleTestClickIcon() {
    const saved = await getSavedSelectors();
    await ensureBidOfferTab(saved.uploadIconSelector);
    const docs = collectAccessibleDocs(document);
    const savedBtn = findClickableBySelector(docs, saved.uploadIconSelector);
    const iemopBtn = findIemopUploadIcon(docs);
    const uploadBtn = savedBtn || iemopBtn || findClickableByPattern(docs, UPLOAD_BTN_RE, true);
    if (!uploadBtn) {
      return {
        ok: false,
        message: 'No Upload Bid icon found on the Bid/Offer tab. Use "Pick Upload Bid Icon" first.',
      };
    }
    const isIemopUpload =
      uploadBtn.id === 'NewMaster1_UPLOAD' ||
      /_UPLOAD$/i.test(uploadBtn.id || '') ||
      /uploadSubmit|display_sendAction/i.test(uploadBtn.getAttribute('onclick') || '');

    let method = 'click';
    let detail = '';
    if (isIemopUpload) {
      const res = invokeIemopUploadDialog(uploadBtn);
      if (res.ok) {
        method = res.method;
      } else {
        dispatchPageMouseClick(uploadBtn) || triggerElementClick(uploadBtn);
        method = 'pageClick';
      }
      if (res.errors && res.errors.length > 0) {
        detail = ` (${res.errors.join('; ')})`;
      }
      const check = await waitForFileInputOrDialog(3500);
      detail += check.target
        ? ' — file input ready!'
        : check.sawDialog
          ? ' — Upload & Submit dialog opened!'
          : ' — waiting for popup (click Copy Selectors while popup is open).';
    } else {
      dispatchPageMouseClick(uploadBtn) || triggerElementClick(uploadBtn);
    }
    const msg = `v${CONTENT_VERSION} triggered ${describeElement(uploadBtn)} via ${method}${detail}`;
    showPageBanner(msg, false);
    return {
      ok: true,
      contentVersion: CONTENT_VERSION,
      method,
      message: msg,
    };
  }

  const SAFE_PORTAL_TAB_DENY_RE = /\b(logout|logoff|sign\s*out|submit|delete|remove|clear|upload|reset)\b/i;

  function cleanText(raw) {
    return String(raw || '').replace(/\s+/g, ' ').trim();
  }

  function extractTablesFromDoc(doc, seenTables = new Set()) {
    const tables = [];
    if (!doc || typeof doc.querySelectorAll !== 'function') return tables;
    let tableEls = [];
    try {
      tableEls = doc.querySelectorAll('table');
    } catch {
      return tables;
    }

    for (const tbl of tableEls) {
      if (seenTables.has(tbl)) continue;
      seenTables.add(tbl);

      let rowEls = [];
      try {
        rowEls = Array.from(tbl.querySelectorAll('tr')).filter((tr) => tr.closest('table') === tbl);
      } catch {
        continue;
      }
      if (rowEls.length === 0) continue;

      const parsedRows = [];
      for (const tr of rowEls) {
        const cellEls = Array.from(tr.children).filter(
          (c) => c.tagName === 'TD' || c.tagName === 'TH'
        );
        if (cellEls.length === 0) continue;
        // Skip wrapper rows whose cells mostly contain nested tables
        const hasNestedTable = cellEls.some((c) => {
          try {
            return Boolean(c.querySelector('table'));
          } catch {
            return false;
          }
        });
        if (hasNestedTable && cellEls.length <= 2) continue;

        const cells = cellEls.map((c) => {
          const txt = cleanText(c.innerText || c.textContent);
          if (txt) return txt;
          try {
            const box = c.querySelector('input[type="checkbox"], input[type="radio"]');
            if (box) return box.checked ? 'Yes' : 'No';
            const aria = c.querySelector('[aria-checked]');
            if (aria) return aria.getAttribute('aria-checked') === 'true' ? 'Yes' : 'No';
            const img = c.querySelector('img');
            if (img) {
              const alt = cleanText(img.getAttribute('alt') || img.getAttribute('title') || '');
              if (alt) return alt;
              const src = String(img.getAttribute('src') || '').toLowerCase();
              if (/check|tick|yes|true|flag|warn|breach|red|alert/.test(src)) return 'Yes';
              if (/cross|no|false|unchecked|empty|blank/.test(src)) return 'No';
            }
          } catch {}
          return '';
        });
        if (cells.every((txt) => !txt)) continue;
        parsedRows.push({
          isHeader: cellEls.every((c) => c.tagName === 'TH') || Boolean(tr.closest('thead')),
          cells,
        });
        if (parsedRows.length >= 340) break;
      }

      if (parsedRows.length === 0) continue;
      const maxCols = Math.max(...parsedRows.map((r) => r.cells.length));
      // Filter out tiny single-cell layout chrome tables unless multi-row key/value
      if (maxCols <= 1 && parsedRows.length < 2) continue;

      let headers = [];
      let bodyRows = [];
      if (parsedRows[0].isHeader || parsedRows.length > 1) {
        headers = parsedRows[0].cells;
        bodyRows = parsedRows.slice(1).map((r) => r.cells);
      } else {
        bodyRows = parsedRows.map((r) => r.cells);
      }

      if (headers.length === 0 && bodyRows.length === 0) continue;
      tables.push({
        id: tbl.id || '',
        caption: cleanText(tbl.caption?.textContent || ''),
        headers: headers.slice(0, 48),
        rows: bodyRows.slice(0, 340).map((r) => r.slice(0, 48)),
        totalRows: rowEls.length,
      });
      if (tables.length >= 16) break;
    }
    return tables;
  }

  function extractKeyValuesFromDoc(doc) {
    const pairs = [];
    const seen = new Set();
    const pushPair = (k, v) => {
      const key = cleanText(k).replace(/:$/, '');
      const val = cleanText(v);
      if (!key || !val || key.length > 60 || val.length > 140) return;
      if (SAFE_PORTAL_TAB_DENY_RE.test(key) && key.length < 18) return;
      const sig = `${key}|${val}`;
      if (seen.has(sig)) return;
      seen.add(sig);
      pairs.push({ label: key, value: val });
    };

    try {
      const rows = doc.querySelectorAll('tr');
      for (const tr of rows) {
        const cells = Array.from(tr.children).filter((c) => c.tagName === 'TD' || c.tagName === 'TH');
        if (cells.length === 2 || cells.length === 4 || cells.length === 6) {
          for (let i = 0; i + 1 < cells.length; i += 2) {
            const c1 = cells[i];
            const c2 = cells[i + 1];
            if (c1.querySelector('table') || c2.querySelector('table')) continue;
            const t1 = cleanText(c1.innerText || c1.textContent);
            const t2 = cleanText(c2.innerText || c2.textContent);
            if (t1 && t2 && (c1.tagName === 'TH' || /:$/.test(t1) || t1.length <= 32)) {
              pushPair(t1, t2);
            }
          }
        }
        if (pairs.length >= 24) break;
      }
    } catch {}

    return pairs.slice(0, 24);
  }

  function extractHiddenPanels(docs) {
    const panels = [];
    const seen = new Set();
    for (const doc of docs) {
      let candidates = [];
      try {
        candidates = doc.querySelectorAll('[role="tabpanel"], .TabContent, [id*="tab" i][id*="panel" i], [class*="tab-pane" i]');
      } catch {
        continue;
      }
      for (const el of candidates) {
        if (seen.has(el)) continue;
        seen.add(el);
        const st = window.getComputedStyle(el);
        const hidden = st && (st.display === 'none' || st.visibility === 'hidden');
        if (!hidden) continue;
        const tables = extractTablesFromDoc({ querySelectorAll: (q) => el.querySelectorAll(q) });
        const text = cleanText(el.innerText || el.textContent);
        if (tables.length === 0 && text.length < 25) continue;
        panels.push({
          id: el.id || '',
          label: cleanText(el.getAttribute('aria-label') || el.getAttribute('data-title') || el.id || 'Hidden Panel').slice(0, 50),
          tables,
          textPreview: text.slice(0, 800),
        });
        if (panels.length >= 8) break;
      }
    }
    return panels;
  }

  function discoverPortalTabs(docs) {
    const tabs = [];
    const seen = new Set();
    const selectors = '.TabMenuItem, .TabMenuItemSelected, [id^="Menu."], [role="tab"], .nav-tabs a, .nav-tabs li';

    for (const doc of docs) {
      let els = [];
      try {
        els = doc.querySelectorAll(selectors);
      } catch {
        continue;
      }
      for (const el of els) {
        if (!isVisible(el)) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width > 320 || rect.height > 90) continue;
        const title = cleanText(el.innerText || el.textContent);
        if (!title || title.length > 48) continue;
        if (SAFE_PORTAL_TAB_DENY_RE.test(title)) continue;
        const key = title.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);

        let rawHref = el.getAttribute('href') || '';
        if (!rawHref) {
          const innerLink = el.querySelector && el.querySelector('a[href]');
          if (innerLink) rawHref = innerLink.getAttribute('href') || '';
        }
        let resolvedUrl = '';
        if (rawHref && !/^#|javascript:/i.test(rawHref.trim())) {
          try {
            const parsed = new URL(rawHref, doc.baseURI || window.location.href);
            if (parsed.origin === window.location.origin && !SAFE_PORTAL_TAB_DENY_RE.test(parsed.pathname)) {
              resolvedUrl = parsed.href;
            }
          } catch {}
        }

        const cls = String(el.className || '');
        const selected =
          hasActiveClassToken(cls, /Selected|\bactive\b/i) || el.getAttribute('aria-selected') === 'true';

        tabs.push({
          id: el.id || '',
          title,
          selected,
          href: resolvedUrl,
          hasOnclick: Boolean(el.getAttribute('onclick') || (el.wrappedJSObject && typeof el.wrappedJSObject.onclick === 'function')),
        });
      }
    }
    return tabs;
  }

  async function fetchReadOnlyPortalTab(tabInfo) {
    if (!tabInfo || !tabInfo.href) return null;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(tabInfo.href, {
        method: 'GET',
        credentials: 'include',
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) return null;
      const html = await res.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      return {
        title: tabInfo.title,
        url: tabInfo.href,
        tables: extractTablesFromDoc(doc),
        keyValues: extractKeyValuesFromDoc(doc),
        textPreview: cleanText(doc.body?.innerText || doc.body?.textContent || '').slice(0, 1200),
      };
    } catch {
      return null;
    }
  }

  function scrapeCurrentDomSnapshot() {
    const docs = collectAccessibleDocs(document);
    const portalTabs = discoverPortalTabs(docs);
    const seenTables = new Set();
    const tables = [];
    const keyValues = [];

    for (const doc of docs) {
      for (const tbl of extractTablesFromDoc(doc, seenTables)) {
        tables.push(tbl);
        if (tables.length >= 20) break;
      }
      for (const kv of extractKeyValuesFromDoc(doc)) {
        if (!keyValues.some((x) => x.label === kv.label && x.value === kv.value)) {
          keyValues.push(kv);
        }
        if (keyValues.length >= 24) break;
      }
    }

    const activePortalTab = portalTabs.find((t) => t.selected)?.title || '';
    const hiddenPanels = extractHiddenPanels(docs);

    return {
      ok: true,
      title: cleanText(document.title),
      url: window.location.href,
      activePortalTab,
      portalTabs,
      tables,
      keyValues,
      hiddenPanels,
      textPreview: cleanText(document.body?.innerText || '').slice(0, 1200),
      capturedAt: new Date().toISOString(),
    };
  }

  async function scrapeMpiWindow() {
    const snap = scrapeCurrentDomSnapshot();
    // Do NOT background-fetch unclicked portal tabs via fetch():
    // on mTLS/certificate-protected portals (IEMOP MPI), raw fetch() triggers Firefox's
    // "User Identification Request" certificate popup repeatedly.
    return {
      ...snap,
      backgroundFetchedTabs: [],
    };
  }

  async function activatePortalTabAndScrape(targetTitle) {
    const cleanTarget = cleanText(targetTitle).toLowerCase();
    if (!cleanTarget || SAFE_PORTAL_TAB_DENY_RE.test(cleanTarget)) {
      return { ok: false, message: 'Invalid or unsafe tab target.' };
    }
    const docs = collectAccessibleDocs(document);
    const selectors = '.TabMenuItem, .TabMenuItemSelected, [id^="Menu."], [role="tab"], .nav-tabs a, .nav-tabs li';
    let matchEl = null;

    for (const doc of docs) {
      let els = [];
      try {
        els = doc.querySelectorAll(selectors);
      } catch {
        continue;
      }
      for (const el of els) {
        if (!isVisible(el)) continue;
        const txt = cleanText(el.innerText || el.textContent).toLowerCase();
        if (txt === cleanTarget) {
          matchEl = el;
          break;
        }
      }
      if (matchEl) break;
    }

    if (!matchEl) {
      return { ok: false, message: `Portal tab "${targetTitle}" was not found.` };
    }

    const beforeSig = cleanText(document.body?.innerText || '').slice(0, 400);
    clickTabOnce(matchEl);

    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      await sleep(250);
      const nowDocs = collectAccessibleDocs(document);
      const nowTabs = discoverPortalTabs(nowDocs);
      const nowSelected = nowTabs.find((t) => t.selected)?.title?.toLowerCase() || '';
      const afterSig = cleanText(document.body?.innerText || '').slice(0, 400);
      if (nowSelected === cleanTarget || afterSig !== beforeSig) {
        await sleep(350);
        break;
      }
    }

    return scrapeMpiWindow();
  }

  const COMPLIANCE_TAB_RE = /\bcompli?a?nce\b/i;
  const INTERVAL_COL_RE = /interval\s*end|end\s*interval|end\s*time|delivery\s*interval|^interval$/i;
  const DOT_COL_RE = /market\s*dot|\bdot\b|dispatch\s*target/i;
  const ACTUAL_COL_RE = /actual\s*(output|gen|generation|export|mw)|\bactual\b/i;
  const PROBABLE_BREACH_COL_RE =
    /probable\s*breach(?:\s*(?:flag|status|ind(?:icator)?))?|prob\.?\s*breach|\bbreach\s*flag\b/i;
  const NON_COMPLIANCE_COL_RE =
    /non[-\s]*compli?an(?:ce|t)(?:\s*(?:flag|counter|cnt|count|status|ind(?:icator)?))?|\bnc\s*(?:flag|counter|cnt)\b|\bnon[-\s]*comp\b/i;
  const PROBATION_COL_RE =
    /\bprobation(?:ary)?(?:\s*(?:flag|counter|cnt|count|status|ind(?:icator)?))?|\bprob\.?\s*(?:flag|counter|cnt)\b/i;
  const SUB_FLAG_COUNTER_RE =
    /^(?:flag|flg|counter|count|cnt|status|ind(?:icator)?|streak|no\.?|number|y\/n)$/i;
  const SAFE_REFRESH_BTN_RE =
    /\b(refresh|reload|search|query|retrieve|view|update|go|filter|apply|show|display|get\s*data|load|fetch|find)\b/i;

  function parseNumericCell(raw) {
    if (raw === null || raw === undefined) return null;
    const cleaned = String(raw).replace(/,/g, '').replace(/\s*mw\b/gi, '').trim();
    if (!cleaned || cleaned === '-' || cleaned === '--' || /^n\/?a$/i.test(cleaned)) return null;
    const num = parseFloat(cleaned);
    return Number.isFinite(num) ? num : null;
  }

  function getRichComplianceCellText(c) {
    if (!c) return '';
    try {
      // Nested table inside a single cell (e.g., Flag | Counter rendered as a tiny 2-cell inner table)
      const nestedTable = c.querySelector('table');
      if (nestedTable) {
        const innerCells = Array.from(nestedTable.querySelectorAll('td, th'))
          .filter((ic) => !ic.querySelector('table'))
          .map((ic) => cleanText(ic.innerText || ic.textContent))
          .filter(Boolean);
        if (innerCells.length >= 2 && innerCells.length <= 4) {
          return innerCells.join(' / ');
        }
        if (innerCells.length === 1) return innerCells[0];
      }

      // Check multiple <br> or block children for Flag / Counter stacked inside a single cell
      const rawInner = typeof c.innerText === 'string' ? c.innerText : '';
      if (rawInner.includes('\n')) {
        const parts = rawInner
          .split(/\n+/)
          .map((s) => cleanText(s))
          .filter(Boolean);
        if (parts.length >= 2 && parts.length <= 3 && parts.every((p) => p.length <= 20)) {
          return parts.join(' / ');
        }
      }

      const txt = cleanText(rawInner || c.textContent);
      if (txt) return txt;

      const box = c.querySelector('input[type="checkbox"], input[type="radio"]');
      if (box) return box.checked ? 'Yes' : 'No';
      const aria = c.querySelector('[aria-checked]');
      if (aria) return aria.getAttribute('aria-checked') === 'true' ? 'Yes' : 'No';
      const sel = c.querySelector('select');
      if (sel && sel.options && sel.selectedIndex >= 0) {
        const selTxt = cleanText(sel.options[sel.selectedIndex]?.text || sel.value || '');
        if (selTxt) return selTxt;
      }
      const inp = c.querySelector('input[type="text"], input[type="number"], input[type="hidden"]');
      if (inp && typeof inp.value === 'string' && cleanText(inp.value)) {
        return cleanText(inp.value);
      }
      const img = c.querySelector('img');
      if (img) {
        const alt = cleanText(img.getAttribute('alt') || img.getAttribute('title') || '');
        if (alt) return alt;
        const src = String(img.getAttribute('src') || '').toLowerCase();
        if (/check|tick|yes|true|flag|warn|breach|red|alert/.test(src)) return 'Yes';
        if (/cross|no|false|unchecked|empty|blank/.test(src)) return 'No';
      }
      const metaLabel = cleanText(
        c.getAttribute('title') || c.getAttribute('aria-label') || c.getAttribute('data-value') || ''
      );
      if (metaLabel) return metaLabel;
    } catch {}
    return '';
  }

  function getDirectTableRows(tbl) {
    try {
      const scoped = Array.from(
        tbl.querySelectorAll(':scope > thead > tr, :scope > tbody > tr, :scope > tfoot > tr, :scope > tr')
      );
      if (scoped.length > 0) return scoped;
    } catch {}
    try {
      if (tbl.rows && tbl.rows.length > 0) return Array.from(tbl.rows);
    } catch {}
    try {
      return Array.from(tbl.querySelectorAll('tr'));
    } catch {
      return [];
    }
  }

  function expandTableToGrid(tbl, maxRows = 360, maxCols = 48) {
    const rowEls = getDirectTableRows(tbl).slice(0, maxRows);
    const grid = [];
    const isHeaderRow = [];
    let nextCellId = 1;
    let maxColSeen = 0;

    for (let r = 0; r < rowEls.length; r++) {
      const tr = rowEls[r];
      const cellEls = Array.from(tr.children).filter(
        (el) => el.tagName === 'TD' || el.tagName === 'TH'
      );
      if (cellEls.length === 0) continue;

      const rowIsHeader =
        cellEls.every((el) => el.tagName === 'TH') ||
        Boolean(tr.closest && tr.closest('thead'));

      if (!grid[r]) grid[r] = [];
      isHeaderRow[r] = rowIsHeader;

      let c = 0;
      for (const el of cellEls) {
        while (grid[r][c] !== undefined) c++;
        if (c >= maxCols) break;
        const colSpan = Math.min(24, Math.max(1, parseInt(el.getAttribute('colspan') || '1', 10) || 1));
        const rowSpan = Math.min(12, Math.max(1, parseInt(el.getAttribute('rowspan') || '1', 10) || 1));
        const text = getRichComplianceCellText(el);
        const cellId = nextCellId++;
        const cellIsHeader = rowIsHeader || el.tagName === 'TH';

        for (let dr = 0; dr < rowSpan; dr++) {
          const rr = r + dr;
          if (rr >= maxRows) break;
          if (!grid[rr]) grid[rr] = [];
          for (let dc = 0; dc < colSpan; dc++) {
            const cc = c + dc;
            if (cc >= maxCols) break;
            if (grid[rr][cc] === undefined) {
              grid[rr][cc] = {
                text,
                id: cellId,
                isHeader: cellIsHeader,
                colSpan,
                rowSpan,
              };
            }
            if (cc + 1 > maxColSeen) maxColSeen = cc + 1;
          }
        }
        c += colSpan;
      }
    }

    // Compact sparse rows caused by skipped empty <tr> elements
    const compactGrid = [];
    const compactHeaderFlags = [];
    for (let r = 0; r < grid.length; r++) {
      if (!grid[r]) continue;
      const hasAny = grid[r].some((cell) => cell && cell.text);
      if (!hasAny) continue;
      compactGrid.push(grid[r]);
      compactHeaderFlags.push(Boolean(isHeaderRow[r]));
    }

    return { grid: compactGrid, isHeaderRow: compactHeaderFlags, maxCols: maxColSeen };
  }

  function buildCompositeHeaderRow(grid, startRow, depth, maxCols) {
    const out = [];
    for (let c = 0; c < maxCols; c++) {
      const parts = [];
      const seenIds = new Set();
      for (let r = startRow; r < Math.min(grid.length, startRow + depth); r++) {
        const cell = grid[r]?.[c];
        if (!cell) continue;
        if (seenIds.has(cell.id)) continue;
        seenIds.add(cell.id);
        const t = cleanText(cell.text);
        if (!t) continue;
        if (parts.length > 0 && parts[parts.length - 1].toLowerCase() === t.toLowerCase()) continue;
        parts.push(t);
      }
      out.push(parts.join(' '));
    }
    return out;
  }

  function collectSubFlagCounterCols(cells, matchedCols, usedCols) {
    const cols = [...matchedCols];
    if (cols.length === 1) {
      const nextIdx = cols[0] + 1;
      if (nextIdx < cells.length && !usedCols.has(nextIdx)) {
        const nextText = cleanText(cells[nextIdx]);
        if (SUB_FLAG_COUNTER_RE.test(nextText)) {
          cols.push(nextIdx);
          usedCols.add(nextIdx);
        }
      }
    }
    return cols;
  }

  function matchComplianceHeaderRow(cells) {
    if (!Array.isArray(cells) || cells.length < 2) return null;
    let intervalCol = -1;
    let dotCol = -1;
    let actualCol = -1;
    let probableBreachCol = -1;
    const nonComplianceMatched = [];
    const probationMatched = [];
    const usedCols = new Set();

    for (let i = 0; i < cells.length; i++) {
      const h = cleanText(cells[i]);
      if (!h || h.length > 120) continue;
      if (intervalCol === -1 && INTERVAL_COL_RE.test(h)) {
        intervalCol = i;
        usedCols.add(i);
      } else if (probableBreachCol === -1 && PROBABLE_BREACH_COL_RE.test(h)) {
        probableBreachCol = i;
        usedCols.add(i);
      } else if (NON_COMPLIANCE_COL_RE.test(h)) {
        nonComplianceMatched.push(i);
        usedCols.add(i);
      } else if (PROBATION_COL_RE.test(h)) {
        probationMatched.push(i);
        usedCols.add(i);
      } else if (dotCol === -1 && DOT_COL_RE.test(h)) {
        dotCol = i;
        usedCols.add(i);
      } else if (actualCol === -1 && ACTUAL_COL_RE.test(h)) {
        actualCol = i;
        usedCols.add(i);
      }
    }

    if (intervalCol >= 0 && (dotCol >= 0 || actualCol >= 0)) {
      const nonComplianceCols = collectSubFlagCounterCols(cells, nonComplianceMatched, usedCols);
      const probationCols = collectSubFlagCounterCols(cells, probationMatched, usedCols);
      return {
        intervalCol,
        dotCol,
        actualCol,
        probableBreachCol,
        nonComplianceCol: nonComplianceCols.length > 0 ? nonComplianceCols[0] : -1,
        nonComplianceCols,
        probationCol: probationCols.length > 0 ? probationCols[0] : -1,
        probationCols,
      };
    }
    return null;
  }

  function formatMultiColFlagValue(rowValues, colIndices) {
    if (!Array.isArray(colIndices) || colIndices.length === 0) return '';
    if (colIndices.length === 1) {
      return cleanText(rowValues[colIndices[0]] || '');
    }
    const vals = colIndices.map((ci) => cleanText(rowValues[ci] || ''));
    if (vals.every((v) => !v)) return '';
    return vals.map((v) => v || '-').join(' / ');
  }

  function formatMultiColHeader(cells, colIndices, baseFallback) {
    if (!Array.isArray(colIndices) || colIndices.length === 0) return baseFallback;
    if (colIndices.length === 1) {
      return cleanText(cells[colIndices[0]] || baseFallback);
    }
    return `${baseFallback} (Flag / Counter)`;
  }

  function scoreComplianceCandidate(pts, cols) {
    let nonEmptyFlags = 0;
    for (const p of pts) {
      if (p.probableBreach) nonEmptyFlags++;
      if (p.nonCompliance) nonEmptyFlags++;
      if (p.probation) nonEmptyFlags++;
    }
    const extraCols =
      (cols.probableBreachCol >= 0 ? 1 : 0) +
      Math.min(2, cols.nonComplianceCols?.length || 0) +
      Math.min(2, cols.probationCols?.length || 0);
    return { rowCount: pts.length, nonEmptyFlags, extraCols };
  }

  function isBetterComplianceScore(nextScore, bestScore) {
    if (!bestScore) return true;
    if (nextScore.rowCount !== bestScore.rowCount) return nextScore.rowCount > bestScore.rowCount;
    if (nextScore.nonEmptyFlags !== bestScore.nonEmptyFlags) {
      return nextScore.nonEmptyFlags > bestScore.nonEmptyFlags;
    }
    return nextScore.extraCols > bestScore.extraCols;
  }

  function evaluateComplianceCandidate(headerCells, dataRows) {
    const cols = matchComplianceHeaderRow(headerCells);
    if (!cols) return null;

    const pts = [];
    const seenInterval = new Set();
    for (const row of dataRows) {
      if (!Array.isArray(row)) continue;
      const intervalEnd = cleanText(row[cols.intervalCol] || '');
      if (!intervalEnd || intervalEnd.length > 48) continue;
      if (/^(total|average|avg|sum|min|max|interval\s*end)$/i.test(intervalEnd)) continue;

      const marketDot = cols.dotCol >= 0 ? parseNumericCell(row[cols.dotCol]) : null;
      const actualOutput = cols.actualCol >= 0 ? parseNumericCell(row[cols.actualCol]) : null;
      if (marketDot === null && actualOutput === null) continue;

      const probableBreach =
        cols.probableBreachCol >= 0 ? cleanText(row[cols.probableBreachCol] || '') : '';
      const nonCompliance = formatMultiColFlagValue(row, cols.nonComplianceCols);
      const probation = formatMultiColFlagValue(row, cols.probationCols);

      if (seenInterval.has(intervalEnd)) continue;
      seenInterval.add(intervalEnd);
      pts.push({
        intervalEnd,
        marketDot,
        actualOutput,
        probableBreach,
        nonCompliance,
        probation,
      });
    }

    if (pts.length === 0) return null;
    const score = scoreComplianceCandidate(pts, cols);
    const columns = {
      intervalHeader: cleanText(headerCells[cols.intervalCol] || 'Interval End'),
      dotHeader: cols.dotCol >= 0 ? cleanText(headerCells[cols.dotCol] || 'Market DOT') : 'Market DOT',
      actualHeader:
        cols.actualCol >= 0 ? cleanText(headerCells[cols.actualCol] || 'Actual Output') : 'Actual Output',
      probableBreachHeader:
        cols.probableBreachCol >= 0
          ? cleanText(headerCells[cols.probableBreachCol] || 'Probable Breach Flag')
          : 'Probable Breach Flag',
      nonComplianceHeader: formatMultiColHeader(
        headerCells,
        cols.nonComplianceCols,
        'Non-Compliance'
      ),
      probationHeader: formatMultiColHeader(headerCells, cols.probationCols, 'Probation'),
    };
    return { points: pts, columns, score };
  }

  function extractComplianceFromTableElements(tableEls) {
    let bestPoints = [];
    let bestCols = null;
    let bestScore = null;

    for (const tbl of tableEls || []) {
      const { grid, maxCols } = expandTableToGrid(tbl, 360, 48);
      if (grid.length < 2 || maxCols < 2) continue;

      const maxStart = Math.min(5, grid.length - 1);
      for (let startRow = 0; startRow <= maxStart; startRow++) {
        const maxDepth = Math.min(3, grid.length - startRow - 1);
        for (let depth = 1; depth <= maxDepth; depth++) {
          const headerCells = buildCompositeHeaderRow(grid, startRow, depth, maxCols);
          const dataRows = grid
            .slice(startRow + depth)
            .map((r) => Array.from({ length: maxCols }, (_, ci) => (r[ci] ? r[ci].text : '')));
          const res = evaluateComplianceCandidate(headerCells, dataRows);
          if (res && isBetterComplianceScore(res.score, bestScore)) {
            bestPoints = res.points;
            bestCols = res.columns;
            bestScore = res.score;
          }
        }
      }
    }

    return { points: bestPoints, columns: bestCols, score: bestScore };
  }

  function extractComplianceFromTables(tables) {
    let bestPoints = [];
    let bestCols = null;
    let bestScore = null;

    for (const tbl of tables || []) {
      const candidates = [
        { cells: tbl.headers || [], dataRows: tbl.rows || [] },
        ...(tbl.rows || []).slice(0, 5).map((r, idx) => ({
          cells: r,
          dataRows: (tbl.rows || []).slice(idx + 1),
        })),
      ];

      for (const cand of candidates) {
        const res = evaluateComplianceCandidate(cand.cells, cand.dataRows);
        if (res && isBetterComplianceScore(res.score, bestScore)) {
          bestPoints = res.points;
          bestCols = res.columns;
          bestScore = res.score;
        }
      }
    }

    return { points: bestPoints, columns: bestCols };
  }

  function findComplianceMenuTabEl(docs) {
    const isGoodCandidate = (el, txt) => {
      if (!el || !txt || !COMPLIANCE_TAB_RE.test(txt)) return false;
      if (SAFE_PORTAL_TAB_DENY_RE.test(txt)) return false;
      if (isUnsafePopupElement(el)) return false;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0 || rect.width > 340 || rect.height > 90) return false;
      return true;
    };

    // Tier 1: Standard IEMOP / portal tab menu selectors
    const tier1Selectors =
      '.TabMenuItem, .TabMenuItemSelected, [id^="Menu."], [role="tab"], .nav-tabs a, .nav-tabs li';
    for (const doc of docs) {
      let els = [];
      try {
        els = doc.querySelectorAll(tier1Selectors);
      } catch {
        continue;
      }
      for (const el of els) {
        if (!isVisible(el)) continue;
        const txt = cleanText(el.innerText || el.textContent);
        if (txt.length <= 50 && isGoodCandidate(el, txt)) return el;
      }
    }

    // Tier 2: Compact clickable item inside a menu/nav/header container
    const navContainerSel =
      '[id*="menu" i], [class*="menu" i], [class*="tab" i], [class*="nav" i], header, nav';
    for (const doc of docs) {
      let els = [];
      try {
        els = doc.querySelectorAll('a, button, li, td, div, span');
      } catch {
        continue;
      }
      for (const el of els) {
        if (!isVisible(el)) continue;
        const txt = cleanText(el.innerText || el.textContent);
        if (!txt || txt.length > 40 || !isGoodCandidate(el, txt)) continue;
        try {
          if (el.closest(navContainerSel)) {
            const innerMatch = el.querySelector('a, button');
            return innerMatch && isVisible(innerMatch) ? innerMatch : el;
          }
        } catch {}
      }
    }

    // Tier 3: Exact short "Compliance" label near top/left navigation region
    const exactCompRe = /^compli?a?nce(?:\s*(?:monitoring|status|summary|tab|report|page))?$/i;
    for (const doc of docs) {
      let els = [];
      try {
        els = doc.querySelectorAll('a, button, li, td, div, span');
      } catch {
        continue;
      }
      for (const el of els) {
        if (!isVisible(el)) continue;
        const txt = cleanText(el.innerText || el.textContent);
        if (!exactCompRe.test(txt) || !isGoodCandidate(el, txt)) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top < 260 || rect.left < 320) return el;
      }
    }

    return null;
  }

  const POPUP_OR_UNSAFE_BTN_RE =
    /\b(upload|submit|save|delete|clear|cancel|close|logout|log\s*out|login|log\s*in|sign\s*out|export|download|print|help|detail|details|popup|modal|window\.open|openwindow|showmodaldialog)\b/i;

  function findSafeComplianceRefreshBtn(docs) {
    const sel =
      'button, input[type="button"], input[type="submit"], input[type="image"], a, [role="button"], img[title], div[title], [onclick]';
    const matches = [];
    for (const doc of docs) {
      let els = [];
      try {
        els = doc.querySelectorAll(sel);
      } catch {
        continue;
      }
      for (const el of els) {
        if (!isVisible(el)) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width > 240 || rect.height > 75) continue;
        const tgt = String(el.getAttribute('target') || '').toLowerCase();
        if (tgt === '_blank' || tgt === '_new') continue;
        const rawOnclick = String(el.getAttribute('onclick') || '');
        const rawHref = String(el.getAttribute('href') || '');
        if (/window\.open|openwindow|showmodaldialog/i.test(`${rawOnclick} ${rawHref}`)) continue;

        const visibleText = cleanText(
          el.value || el.innerText || el.textContent || el.getAttribute('title') || el.getAttribute('alt') || el.getAttribute('aria-label') || ''
        );
        const richSignals = getRichElementSignals(el);
        const combined = visibleText || richSignals;
        if (!combined || combined.length > 180) continue;
        if (SAFE_PORTAL_TAB_DENY_RE.test(combined) || POPUP_OR_UNSAFE_BTN_RE.test(combined)) continue;
        if (!SAFE_REFRESH_BTN_RE.test(combined)) continue;

        let score = visibleText && SAFE_REFRESH_BTN_RE.test(visibleText) ? 100 : 40;
        const tag = (el.tagName || '').toLowerCase();
        if (tag === 'button' || tag === 'input' || el.getAttribute('role') === 'button') score += 30;
        if (/\b(search|retrieve|refresh|query|filter|view|go)\b/i.test(visibleText)) score += 25;
        if (el.getAttribute('onclick')) score += 10;
        matches.push({ el, score });
      }
    }
    matches.sort((a, b) => b.score - a.score);
    return matches[0] ? matches[0].el : null;
  }

  function setNativeControlValue(el, nextValue) {
    if (!el) return false;
    const proto =
      el.tagName === 'SELECT'
        ? HTMLSelectElement.prototype
        : el.tagName === 'TEXTAREA'
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    const prevValue = String(el.value ?? '');
    const hadReadOnly = el.tagName === 'INPUT' && el.hasAttribute('readonly');
    try {
      if (hadReadOnly) el.removeAttribute('readonly');
    } catch {}
    try {
      el.focus?.({ preventScroll: true });
    } catch {}
    if (descriptor && typeof descriptor.set === 'function') {
      descriptor.set.call(el, nextValue);
    } else {
      el.value = nextValue;
    }
    try {
      if (el.tagName === 'SELECT') {
        const idx = Array.from(el.options || []).findIndex((o) => o.value === nextValue);
        if (idx >= 0) {
          el.selectedIndex = idx;
          el.options[idx].selected = true;
        }
      }
    } catch {}
    try {
      const pageEl = el.wrappedJSObject;
      if (pageEl) {
        pageEl.value = nextValue;
        if (el.tagName === 'SELECT' && el.selectedIndex >= 0) {
          pageEl.selectedIndex = el.selectedIndex;
        }
      }
    } catch {}
    const view = el.ownerDocument?.defaultView || window;
    const EventCtor = view.Event || Event;
    try {
      el.dispatchEvent(new EventCtor('input', { bubbles: true, cancelable: true }));
    } catch {}
    try {
      el.dispatchEvent(new EventCtor('change', { bubbles: true, cancelable: true }));
    } catch {}
    try {
      const pageEl = el.wrappedJSObject;
      if (pageEl && typeof pageEl.onchange === 'function') {
        pageEl.onchange();
      }
      const pw = view.wrappedJSObject || view;
      const jq = pw && (pw.jQuery || pw.$);
      if (jq && typeof jq === 'function' && pageEl) {
        jq(pageEl).trigger('change');
      }
    } catch {}
    try {
      el.dispatchEvent(new EventCtor('blur', { bubbles: true }));
    } catch {}
    try {
      if (hadReadOnly) el.setAttribute('readonly', 'readonly');
    } catch {}
    return String(el.value ?? '') !== prevValue || nextValue === String(el.value ?? '');
  }

  function getShallowText(node) {
    if (!node) return '';
    try {
      const clone = node.cloneNode(true);
      clone.querySelectorAll?.('select, option, input, textarea, table, button').forEach((n) => n.remove());
      return cleanText(clone.innerText || clone.textContent || '');
    } catch {
      return cleanText(node.innerText || node.textContent || '');
    }
  }

  function getControlContextText(el, doc) {
    const ownParts = [
      el.id,
      el.name,
      el.getAttribute('placeholder'),
      el.getAttribute('title'),
      el.getAttribute('aria-label'),
      el.getAttribute('data-label'),
      el.className,
    ];
    let labelText = '';
    try {
      if (el.id && doc && typeof doc.querySelector === 'function') {
        const lbl = doc.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        if (lbl) labelText += ` ${cleanText(lbl.innerText || lbl.textContent)}`;
      }
    } catch {}
    try {
      const parentLabel = el.closest?.('label');
      if (parentLabel) {
        labelText += ` ${getShallowText(parentLabel)}`;
      }
      // Walk up from input/select through small inline wrappers to find preceding label/caption
      let cursor = el;
      for (let step = 0; step < 3 && cursor; step++) {
        const prev = cursor.previousElementSibling;
        if (prev && !prev.querySelector?.('input, select, textarea, table')) {
          const pt = getShallowText(prev);
          if (pt && pt.length <= 60) labelText += ` ${pt}`;
        }
        cursor = cursor.parentElement;
      }

      // Check containing table cell (<td> or <th>), left cell, and header cell in row above
      const cell = el.closest?.('td, th');
      if (cell) {
        const cellSelf = getShallowText(cell);
        if (cellSelf && cellSelf.length <= 60) labelText += ` ${cellSelf}`;

        const prevCell = cell.previousElementSibling;
        if (prevCell && !prevCell.querySelector?.('input, select, textarea, table')) {
          const leftTxt = cleanText(prevCell.innerText || prevCell.textContent);
          if (leftTxt && leftTxt.length <= 60) labelText += ` ${leftTxt}`;
        }

        const tr = cell.closest?.('tr');
        const prevTr = tr?.previousElementSibling;
        if (tr && prevTr && typeof cell.cellIndex === 'number' && prevTr.children[cell.cellIndex]) {
          const aboveCell = prevTr.children[cell.cellIndex];
          if (!aboveCell.querySelector?.('input, select, textarea, table')) {
            const aboveTxt = cleanText(aboveCell.innerText || aboveCell.textContent);
            if (aboveTxt && aboveTxt.length <= 60) labelText += ` ${aboveTxt}`;
          }
        }
      }
    } catch {}

    return cleanText([labelText, ...ownParts].filter(Boolean).join(' '));
  }

  function isTodayDateValue(raw, now) {
    const s = cleanText(raw);
    if (!s) return false;
    const yyyy = now.getFullYear();
    const mm = now.getMonth() + 1;
    const dd = now.getDate();

    const datePart = (s.match(/^\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4}|\d{1,2}[-\s][A-Za-z]{3}[-\s]\d{4}/) || [''])[0];
    if (!datePart) return false;

    const iso = datePart.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (iso) {
      return Number(iso[1]) === yyyy && Number(iso[2]) === mm && Number(iso[3]) === dd;
    }

    const slash = datePart.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (slash) {
      const a = Number(slash[1]);
      const b = Number(slash[2]);
      const y = Number(slash[3]);
      return y === yyyy && ((a === mm && b === dd) || (a === dd && b === mm));
    }

    const monthsShort = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const mmm = datePart.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[-\s](\d{4})$/);
    if (mmm) {
      return (
        Number(mmm[3]) === yyyy &&
        monthsShort.indexOf(mmm[2].toLowerCase()) + 1 === mm &&
        Number(mmm[1]) === dd
      );
    }

    return false;
  }

  function formatDatePartMatchingPattern(sample, now, contextText, preferDayFirst = false) {
    const yyyy = String(now.getFullYear());
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const monthsShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const mmm = monthsShort[now.getMonth()];
    const ctx = `${sample} ${contextText || ''}`;

    if (/^\d{4}-\d{1,2}-\d{1,2}/.test(sample) || /yyyy[-_]mm[-_]dd/i.test(ctx)) {
      return `${yyyy}-${mm}-${dd}`;
    }
    if (/^\d{4}\/\d{1,2}\/\d{1,2}/.test(sample) || /yyyy\/mm\/dd/i.test(ctx)) {
      return `${yyyy}/${mm}/${dd}`;
    }
    if (/^\d{4}\.\d{1,2}\.\d{1,2}/.test(sample) || /yyyy\.mm\.dd/i.test(ctx)) {
      return `${yyyy}.${mm}.${dd}`;
    }
    if (/^[A-Za-z]{3}[A-Za-z]*\s+\d{1,2},\s*\d{4}/.test(sample)) {
      return `${mmm} ${dd}, ${yyyy}`;
    }
    if (/^[A-Za-z]{3}[A-Za-z]*[-\s]+\d{1,2}[-\s]+\d{4}/.test(sample)) {
      const sep = sample.includes('-') ? '-' : ' ';
      return `${mmm}${sep}${dd}${sep}${yyyy}`;
    }
    if (/^\d{1,2}[-\s][A-Za-z]{3}[-\s]\d{4}/.test(sample) || /dd[-\s]mmm[-\s]yyyy/i.test(ctx)) {
      const sep = sample.includes('-') ? '-' : ' ';
      return `${dd}${sep}${mmm}${sep}${yyyy}`;
    }
    if (/^\d{1,2}[-\s][A-Za-z]{3}[-\s]\d{2}\b/.test(sample) || /dd[-\s]mmm[-\s]yy\b/i.test(ctx)) {
      const sep = sample.includes('-') ? '-' : ' ';
      return `${dd}${sep}${mmm}${sep}${yyyy.slice(-2)}`;
    }
    if (/dd[-/.]mm[-/.]yyyy/i.test(ctx)) {
      const sep = sample.includes('-') ? '-' : sample.includes('.') ? '.' : '/';
      return `${dd}${sep}${mm}${sep}${yyyy}`;
    }
    if (/mm[-/.]dd[-/.]yyyy/i.test(ctx)) {
      const sep = sample.includes('-') ? '-' : sample.includes('.') ? '.' : '/';
      return `${mm}${sep}${dd}${sep}${yyyy}`;
    }
    const existingSlash = sample.match(/^(\d{1,2})([-/.])(\d{1,2})\2(\d{4})/);
    if (existingSlash) {
      const sep = existingSlash[2];
      const first = Number(existingSlash[1]);
      const second = Number(existingSlash[3]);
      if (first > 12 && second <= 12) {
        return `${dd}${sep}${mm}${sep}${yyyy}`;
      }
      if (second > 12 && first <= 12) {
        return `${mm}${sep}${dd}${sep}${yyyy}`;
      }
      return preferDayFirst ? `${dd}${sep}${mm}${sep}${yyyy}` : `${mm}${sep}${dd}${sep}${yyyy}`;
    }
    return preferDayFirst ? `${dd}/${mm}/${yyyy}` : `${mm}/${dd}/${yyyy}`;
  }

  function formatTodayForControl(el, now, contextText, preferDayFirst = false) {
    const existing = cleanText(el.value || '');
    if (existing && doesTextMatchTargetDate(existing, now, preferDayFirst)) {
      return { value: existing, alreadyToday: true };
    }

    if ((el.type || '').toLowerCase() === 'date') {
      const yyyy = String(now.getFullYear());
      const mm = String(now.getMonth() + 1).padStart(2, '0');
      const dd = String(now.getDate()).padStart(2, '0');
      return { value: `${yyyy}-${mm}-${dd}`, alreadyToday: false };
    }

    const sample = cleanText(
      existing ||
        el.getAttribute('placeholder') ||
        el.getAttribute('data-date-format') ||
        el.getAttribute('data-format') ||
        ''
    );

    const newDatePart = formatDatePartMatchingPattern(sample, now, contextText, preferDayFirst);
    const trailingTime = existing.match(/(?:^|\s|T)(\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?)$/i);
    if (trailingTime) {
      return { value: `${newDatePart} ${trailingTime[1]}`.trim(), alreadyToday: false };
    }
    return { value: newDatePart, alreadyToday: false };
  }

  function resolveComplianceTargetSpec(targetDateStr, targetTimeStr) {
    const liveNow = new Date();
    let hasCustomDate = false;
    let hasCustomTime = false;
    let exactTargetMin = null;
    let year = liveNow.getFullYear();
    let monthIdx = liveNow.getMonth();
    let day = liveNow.getDate();

    const dateMatch = String(targetDateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dateMatch) {
      const y = Number(dateMatch[1]);
      const m = Number(dateMatch[2]);
      const d = Number(dateMatch[3]);
      if (y >= 2000 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        year = y;
        monthIdx = m - 1;
        day = d;
        hasCustomDate = true;
      }
    }

    const timeClean = String(targetTimeStr || '').trim();
    if (/^24:00$/.test(timeClean)) {
      exactTargetMin = 1440;
      hasCustomTime = true;
    } else {
      const tm = timeClean.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
      if (tm) {
        exactTargetMin = Number(tm[1]) * 60 + Number(tm[2]);
        hasCustomTime = true;
      }
    }

    const dateObj =
      hasCustomDate || hasCustomTime
        ? new Date(
            year,
            monthIdx,
            day,
            exactTargetMin !== null ? Math.min(23, Math.floor(exactTargetMin / 60)) : liveNow.getHours(),
            exactTargetMin !== null ? exactTargetMin % 60 : liveNow.getMinutes(),
            0,
            0
          )
        : liveNow;

    return { dateObj, hasCustomDate, hasCustomTime, exactTargetMin };
  }

  function getTargetMarketEndCandidates(now, exactTargetMin = null) {
    if (exactTargetMin !== null && Number.isFinite(exactTargetMin)) {
      const clamped = Math.max(0, Math.min(1440, exactTargetMin));
      return { totalMin: clamped, ceilEndMin: clamped, prevEndMin: clamped };
    }
    const totalMin = now.getHours() * 60 + now.getMinutes();
    const ceilEndMin = Math.min(1440, (Math.floor(totalMin / 5) + 1) * 5);
    const prevEndMin = Math.floor(totalMin / 5) * 5;
    return { totalMin, ceilEndMin, prevEndMin };
  }

  function parseOptionTimeMinutes(text) {
    const s = cleanText(text);
    if (!s) return null;
    if (/\b24:00(?::00)?\b/.test(s)) return 1440;
    const m = s.match(/(?:^|\s|T)(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?(?:\b|$)/i);
    if (!m) return null;
    let h = Number(m[1]);
    const min = Number(m[2]);
    if (!Number.isFinite(h) || !Number.isFinite(min) || min < 0 || min > 59) return null;
    const ampm = (m[4] || '').toUpperCase();
    if (ampm === 'PM' && h < 12) h += 12;
    if (ampm === 'AM' && h === 12) h = 0;
    if (h < 0 || h > 24) return null;
    if (h === 24 && min > 0) return null;
    return h * 60 + min;
  }

  function formatMinutesForInput(el, targetMin, now) {
    const inputType = (el.type || '').toLowerCase();
    const existing = cleanText(el.value || el.getAttribute('placeholder') || '');
    const safeMin = inputType === 'time' && targetMin >= 1440 ? 1439 : targetMin;
    const h24 = Math.floor(safeMin / 60);
    const mm = safeMin % 60;
    const hhStr = String(h24).padStart(2, '0');
    const mmStr = String(mm).padStart(2, '0');

    if (inputType === 'time') {
      return `${hhStr}:${mmStr}`;
    }

    let formattedTime = '';
    const ampmMatch = existing.match(/(\d{1,2}):\d{2}(?::\d{2})?(\s*)(am|pm)\b/i);
    if (ampmMatch) {
      const mFor12 = safeMin >= 1440 ? 0 : safeMin;
      const hRaw = Math.floor(mFor12 / 60);
      const isPm = hRaw >= 12;
      const h12 = hRaw % 12 || 12;
      const padHour = ampmMatch[1].length >= 2;
      const h12Str = padHour ? String(h12).padStart(2, '0') : String(h12);
      const secPart = /:\d{2}:\d{2}/.test(existing) ? ':00' : '';
      const space = ampmMatch[2];
      const suffix = ampmMatch[3] === ampmMatch[3].toLowerCase()
        ? (isPm ? 'pm' : 'am')
        : (isPm ? 'PM' : 'AM');
      formattedTime = `${h12Str}:${String(mFor12 % 60).padStart(2, '0')}${secPart}${space}${suffix}`;
    } else if (/^\d{1,2}:\d{2}:\d{2}$/.test(existing) || /\s\d{1,2}:\d{2}:\d{2}$/.test(existing)) {
      formattedTime = `${hhStr}:${mmStr}:00`;
    } else {
      formattedTime = `${hhStr}:${mmStr}`;
    }

    // Preserve leading date if combined Date+Time input
    const datePrefixMatch = existing.match(/^(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4}|\d{1,2}[-\s][A-Za-z]{3}[-\s]\d{4})(\s+|T)/);
    if (datePrefixMatch && now) {
      const todayPrefix = formatDatePartMatchingPattern(datePrefixMatch[1], now, '');
      return `${todayPrefix}${datePrefixMatch[2]}${formattedTime}`;
    }
    return formattedTime;
  }

  function selectBestMarketEndOption(selectEl, now, targets) {
    const opts = Array.from(selectEl.options || []).filter((o) => !o.disabled);
    if (opts.length === 0) return null;

    const todayStrs = (() => {
      const yyyy = String(now.getFullYear());
      const mm = String(now.getMonth() + 1).padStart(2, '0');
      const dd = String(now.getDate()).padStart(2, '0');
      return [`${yyyy}-${mm}-${dd}`, `${yyyy}/${mm}/${dd}`, `${mm}/${dd}/${yyyy}`, `${dd}/${mm}/${yyyy}`];
    })();

    const parsed = [];
    let anyOptionHasDate = false;
    for (const opt of opts) {
      const txt = cleanText(opt.textContent || '');
      const val = cleanText(opt.value || '');
      if (!val && (!txt || /^(select|choose|--|all)/i.test(txt))) continue;
      const mins = parseOptionTimeMinutes(txt) ?? parseOptionTimeMinutes(val);
      if (mins === null) continue;
      const combined = `${txt} ${val}`;
      const hasDate = /\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4}/.test(combined);
      if (hasDate) anyOptionHasDate = true;
      const matchesToday = hasDate ? todayStrs.some((d) => combined.includes(d)) : true;
      parsed.push({ opt, mins, label: txt || val, matchesToday });
    }

    if (parsed.length === 0) return null;
    const pool =
      anyOptionHasDate && parsed.some((p) => p.matchesToday)
        ? parsed.filter((p) => p.matchesToday)
        : parsed;

    const exactCeil = pool.find((p) => p.mins === targets.ceilEndMin);
    if (exactCeil) return exactCeil;

    const exactPrev = pool.find((p) => p.mins === targets.prevEndMin);
    if (exactPrev) return exactPrev;

    const exactNow = pool.find((p) => p.mins === targets.totalMin);
    if (exactNow) return exactNow;

    const notFuture = pool
      .filter((p) => p.mins <= targets.ceilEndMin)
      .sort((a, b) => b.mins - a.mins);
    if (notFuture.length > 0) return notFuture[0];

    const nearest = [...pool].sort(
      (a, b) => Math.abs(a.mins - targets.ceilEndMin) - Math.abs(b.mins - targets.ceilEndMin)
    );
    return nearest[0] || null;
  }

  function tryUpdateSplitHourMinuteSelects(container, now, targets) {
    if (!container) return null;
    const selects = Array.from(container.querySelectorAll('select')).filter((s) => !s.disabled);
    if (selects.length < 2) return null;

    let hourSel = null;
    let minSel = null;
    let ampmSel = null;

    for (const s of selects) {
      const optTexts = Array.from(s.options || []).map((o) => cleanText(o.textContent || o.value || ''));
      const nonBlank = optTexts.filter((t) => /^\d{1,2}$/.test(t) || /^(am|pm)$/i.test(t));
      if (nonBlank.length === 0) continue;
      if (nonBlank.every((t) => /^(am|pm)$/i.test(t)) && !ampmSel) {
        ampmSel = s;
      } else {
        const nums = nonBlank.map(Number).filter(Number.isFinite);
        const maxNum = Math.max(...nums);
        if (maxNum >= 45 && !minSel) {
          minSel = s;
        } else if (maxNum >= 11 && maxNum <= 24 && !hourSel) {
          hourSel = s;
        }
      }
    }

    if (!hourSel || !minSel) return null;
    const targetMin = targets.ceilEndMin >= 1440 ? 1435 : targets.ceilEndMin;
    const h24 = Math.floor(targetMin / 60);
    const mm = targetMin % 60;
    const use12Hr = Boolean(ampmSel);
    const isPm = h24 >= 12;
    const targetHour = use12Hr ? (h24 % 12 || 12) : h24;

    const pickNumOpt = (sel, targetNum) => {
      const opts = Array.from(sel.options || []).filter((o) => !o.disabled);
      const hit = opts.find((o) => Number(cleanText(o.textContent || o.value)) === targetNum || Number(o.value) === targetNum);
      return hit || null;
    };

    const hOpt = pickNumOpt(hourSel, targetHour);
    const mOpt = pickNumOpt(minSel, mm);
    if (!hOpt || !mOpt) return null;

    let changed = false;
    if (hourSel.value !== hOpt.value) {
      setNativeControlValue(hourSel, hOpt.value);
      changed = true;
    }
    if (minSel.value !== mOpt.value) {
      setNativeControlValue(minSel, mOpt.value);
      changed = true;
    }
    let ampmLabel = '';
    if (ampmSel) {
      const desired = isPm ? 'PM' : 'AM';
      const aOpt = Array.from(ampmSel.options || []).find(
        (o) => new RegExp(`^${desired}$`, 'i').test(cleanText(o.textContent || o.value || ''))
      );
      if (aOpt) {
        ampmLabel = ` ${desired}`;
        if (ampmSel.value !== aOpt.value) {
          setNativeControlValue(ampmSel, aOpt.value);
          changed = true;
        }
      }
    }

    return {
      changed,
      label: `${String(targetHour).padStart(2, '0')}:${String(mm).padStart(2, '0')}${ampmLabel}`,
    };
  }

  const COMPLIANCE_DATE_FIELD_RE =
    /\b(delivery|market|trading|compliance|dispatch|settlement|schedule)?\s*date\b/i;
  const COMPLIANCE_DATE_DENY_RE = /\b(birth|expir|created|updated|modified|start\s*time|end\s*time)\b/i;
  const COMPLIANCE_END_TIME_RE =
    /(?:market|mkt|delivery|dispatch|interval|trading)?\s*end\s*time|\bmarket\s*end\b|\binterval\s*end\b|\bend\s*time\b|\bto\s*time\b/i;
  const COMPLIANCE_START_TIME_RE = /\b(start\s*time|begin\s*time|from\s*time|market\s*start)\b/i;

  function applyComplianceDateFilters(docs, now) {
    let dateChanged = false;
    let appliedDate = '';

    for (const doc of docs) {
      let inputs = [];
      try {
        inputs = Array.from(doc.querySelectorAll('input'));
      } catch {
        continue;
      }
      for (const el of inputs) {
        if (el.disabled || !isVisible(el)) continue;
        const type = (el.type || 'text').toLowerCase();
        if (!['text', 'date', 'search', ''].includes(type)) continue;

        const ctx = getControlContextText(el, doc);
        if (COMPLIANCE_DATE_DENY_RE.test(ctx)) continue;
        const looksLikeDate =
          type === 'date' ||
          COMPLIANCE_DATE_FIELD_RE.test(ctx) ||
          /^\d{4}[-/]\d{2}[-/]\d{2}(?:\s|$)|^\d{1,2}[-/]\d{1,2}[-/]\d{4}(?:\s|$)/.test(cleanText(el.value || ''));
        if (!looksLikeDate) continue;

        const formatted = formatTodayForControl(el, now, ctx);
        appliedDate = formatted.value;
        if (!formatted.alreadyToday && cleanText(el.value || '') !== formatted.value) {
          setNativeControlValue(el, formatted.value);
          dateChanged = true;
        }
        break;
      }
      if (appliedDate) break;
    }

    return { dateChanged, appliedDate };
  }

  function applyComplianceMarketEndTimeFilters(docs, now, exactTargetMin = null) {
    let timeChanged = false;
    let appliedMarketEndTime = '';
    const targets = getTargetMarketEndCandidates(now, exactTargetMin);

    const tryApplyOnElement = (el) => {
      if (el.tagName === 'SELECT') {
        const chosen = selectBestMarketEndOption(el, now, targets);
        if (chosen) {
          appliedMarketEndTime = chosen.label;
          if (el.value !== chosen.opt.value) {
            setNativeControlValue(el, chosen.opt.value);
            timeChanged = true;
          }
          return true;
        }
        return false;
      }
      const nextTimeStr = formatMinutesForInput(el, targets.ceilEndMin, now);
      appliedMarketEndTime = nextTimeStr;
      if (cleanText(el.value || '') !== nextTimeStr) {
        setNativeControlValue(el, nextTimeStr);
        timeChanged = true;
      }
      return true;
    };

    // Pass 1: Explicit Market End Time label/attribute match (visible or Select2/Chosen-wrapped <select>)
    for (const doc of docs) {
      let controls = [];
      try {
        controls = Array.from(doc.querySelectorAll('select, input'));
      } catch {
        continue;
      }
      for (const el of controls) {
        if (el.disabled) continue;
        if (el.tagName === 'INPUT') {
          if (!isVisible(el)) continue;
          const t = (el.type || 'text').toLowerCase();
          if (!['text', 'time', 'search', ''].includes(t)) continue;
        } else if (!isVisible(el)) {
          // Only allow hidden <select> if it looks wrapped by Select2/Chosen/custom widget or explicitly labeled End Time
          const hasEndSignal = COMPLIANCE_END_TIME_RE.test(getControlContextText(el, doc));
          if (!hasEndSignal) continue;
        }

        const ctx = getControlContextText(el, doc);
        if (COMPLIANCE_START_TIME_RE.test(ctx) && !COMPLIANCE_END_TIME_RE.test(ctx)) continue;
        if (!COMPLIANCE_END_TIME_RE.test(ctx)) continue;

        if (tryApplyOnElement(el)) break;
      }
      if (appliedMarketEndTime) break;
    }

    // Pass 2: Fallback if label wording didn't match standard text — look for time-valued selects/inputs (e.g., 9:40am)
    if (!appliedMarketEndTime) {
      const timeCandidates = [];
      for (const doc of docs) {
        let controls = [];
        try {
          controls = Array.from(doc.querySelectorAll('select, input'));
        } catch {
          continue;
        }
        for (const el of controls) {
          if (el.disabled || !isVisible(el)) continue;
          if (el.tagName === 'INPUT') {
            const t = (el.type || 'text').toLowerCase();
            if (!['text', 'time', 'search', ''].includes(t)) continue;
          }
          const ctx = getControlContextText(el, doc);
          if (COMPLIANCE_START_TIME_RE.test(ctx)) continue;

          if (el.tagName === 'SELECT') {
            const timeOptCount = Array.from(el.options || []).filter(
              (o) => parseOptionTimeMinutes(o.textContent || o.value || '') !== null
            ).length;
            if (timeOptCount >= 3) {
              timeCandidates.push(el);
            }
          } else {
            const val = cleanText(el.value || '');
            if (/^\d{1,2}:\d{2}(?::\d{2})?\s*(am|pm)?$/i.test(val) || (el.type || '').toLowerCase() === 'time') {
              timeCandidates.push(el);
            }
          }
        }
      }
      if (timeCandidates.length > 0) {
        // Prefer the last time control (e.g., [Start Time] ... [End Time])
        tryApplyOnElement(timeCandidates[timeCandidates.length - 1]);
      }
    }

    // Pass 3: Split [Hour] [Minute] [AM/PM] dropdowns inside an End Time cell/container
    if (!appliedMarketEndTime) {
      for (const doc of docs) {
        let cells = [];
        try {
          cells = Array.from(doc.querySelectorAll('td, th, div, span, fieldset'));
        } catch {
          continue;
        }
        for (const box of cells) {
          if (!isVisible(box)) continue;
          const selects = box.querySelectorAll?.('select');
          if (!selects || selects.length < 2 || selects.length > 4) continue;
          const ctx = cleanText(
            `${box.previousElementSibling ? box.previousElementSibling.textContent : ''} ${getShallowText(box)} ${box.id} ${box.className}`
          );
          if (COMPLIANCE_START_TIME_RE.test(ctx) && !COMPLIANCE_END_TIME_RE.test(ctx)) continue;
          if (!COMPLIANCE_END_TIME_RE.test(ctx)) continue;
          const splitRes = tryUpdateSplitHourMinuteSelects(box, now, targets);
          if (splitRes) {
            appliedMarketEndTime = splitRes.label;
            timeChanged = splitRes.changed;
            break;
          }
        }
        if (appliedMarketEndTime) break;
      }
    }

    return { timeChanged, appliedMarketEndTime };
  }

  function readComplianceFromDocsNow(docs) {
    const seenTableEls = new Set();
    const liveTableEls = [];
    for (const doc of docs) {
      let tbls = [];
      try {
        tbls = Array.from(doc.querySelectorAll('table'));
      } catch {
        continue;
      }
      for (const tbl of tbls) {
        if (seenTableEls.has(tbl)) continue;
        seenTableEls.add(tbl);
        liveTableEls.push(tbl);
      }
    }
    const liveResult = extractComplianceFromTableElements(liveTableEls);
    if (liveResult.points.length > 0) {
      return { points: liveResult.points, columns: liveResult.columns };
    }

    const seenTables = new Set();
    const allTables = [];
    for (const doc of docs) {
      for (const tbl of extractTablesFromDoc(doc, seenTables)) {
        allTables.push(tbl);
      }
    }
    for (const hp of extractHiddenPanels(docs)) {
      for (const tbl of hp.tables || []) {
        allTables.push(tbl);
      }
    }
    return extractComplianceFromTables(allTables);
  }

  function parseHtmlSafe(html, baseUrl) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    try {
      if (baseUrl && !doc.querySelector('base')) {
        const baseEl = doc.createElement('base');
        baseEl.href = baseUrl;
        doc.head?.appendChild(baseEl);
      }
    } catch {}
    return doc;
  }

  async function trySilentFetchCompliance(targetUrl, targetSpec) {
    if (!targetUrl || /^#|javascript:/i.test(targetUrl)) return null;
    if (/\/logon\.do\b/i.test(targetUrl)) return null;
    try {
      const ctrl1 = new AbortController();
      const t1 = setTimeout(() => ctrl1.abort(), 5000);
      const res1 = await fetch(targetUrl, {
        method: 'GET',
        credentials: 'include',
        signal: ctrl1.signal,
      });
      clearTimeout(t1);
      if (!res1.ok || (res1.url && /\/logon\.do\b/i.test(res1.url))) return null;
      const html1 = await res1.text();
      if (!html1 || /\/logon\.do\b|j_username|password/i.test(html1.slice(0, 1500))) return null;

      const doc1 = parseHtmlSafe(html1, res1.url || targetUrl);
      const initExtracted = extractComplianceFromTables(extractTablesFromDoc(doc1));
      const spec = targetSpec || resolveComplianceTargetSpec('', '');
      const now = spec.dateObj;
      const targets = getTargetMarketEndCandidates(now, spec.exactTargetMin);

      let appliedDate = '';
      let appliedMarketEndTime = '';
      let finalExtracted = initExtracted;
      let finalUrl = res1.url || targetUrl;

      // Look for Compliance Date / Market End Time form in fetched HTML and replay silently via HTTP if present
      const forms = Array.from(doc1.querySelectorAll('form'));
      for (const form of forms) {
        const controls = Array.from(form.querySelectorAll('input, select')).filter((el) => !el.disabled);
        let dateEl = null;
        let endTimeEl = null;
        const timeControls = [];

        for (const el of controls) {
          const type = (el.type || 'text').toLowerCase();
          if (el.tagName === 'INPUT' && ['hidden', 'submit', 'button', 'image', 'reset', 'file'].includes(type)) {
            continue;
          }
          const ctx = getControlContextText(el, doc1);
          if (!dateEl && el.tagName === 'INPUT' && !COMPLIANCE_DATE_DENY_RE.test(ctx)) {
            const looksDate =
              type === 'date' ||
              COMPLIANCE_DATE_FIELD_RE.test(ctx) ||
              /^\d{4}[-/]\d{2}[-/]\d{2}$|^\d{1,2}[-/]\d{1,2}[-/]\d{4}$/.test(cleanText(el.value || ''));
            if (looksDate) dateEl = el;
          }
          if (el.tagName === 'SELECT' || ['text', 'time', 'search', ''].includes(type)) {
            if (!COMPLIANCE_START_TIME_RE.test(ctx)) {
              if (COMPLIANCE_END_TIME_RE.test(ctx)) {
                endTimeEl = el;
              } else if (
                (el.tagName === 'SELECT' &&
                  Array.from(el.options || []).filter(
                    (o) => parseOptionTimeMinutes(o.textContent || o.value || '') !== null
                  ).length >= 3) ||
                /^\d{1,2}:\d{2}(?::\d{2})?\s*(am|pm)?$/i.test(cleanText(el.value || ''))
              ) {
                timeControls.push(el);
              }
            }
          }
        }
        if (!endTimeEl && timeControls.length > 0) {
          endTimeEl = timeControls[timeControls.length - 1];
        }
        if (!dateEl && !endTimeEl) continue;

        const params = new URLSearchParams();
        let nextDateVal = '';
        let nextTimeVal = '';

        if (dateEl) {
          const fmt = formatTodayForControl(dateEl, now, getControlContextText(dateEl, doc1));
          appliedDate = fmt.value;
          nextDateVal = fmt.value;
        }
        if (endTimeEl) {
          if (endTimeEl.tagName === 'SELECT') {
            const chosen = selectBestMarketEndOption(endTimeEl, now, targets);
            if (chosen) {
              appliedMarketEndTime = chosen.label;
              nextTimeVal = chosen.opt.value;
            }
          } else {
            nextTimeVal = formatMinutesForInput(endTimeEl, targets.ceilEndMin, now);
            appliedMarketEndTime = nextTimeVal;
          }
        }

        const dateNeedsSubmit = Boolean(dateEl && nextDateVal && cleanText(dateEl.value || '') !== nextDateVal);
        const timeNeedsSubmit = Boolean(endTimeEl && nextTimeVal && String(endTimeEl.value || '') !== String(nextTimeVal));
        let submittedOk = false;

        if (dateNeedsSubmit || timeNeedsSubmit || initExtracted.points.length === 0) {
          let submitBtn = null;
          const btns = Array.from(
            form.querySelectorAll('button, input[type="submit"], input[type="button"], input[type="image"], a[onclick]')
          );
          for (const b of btns) {
            const lbl = cleanText(b.value || b.innerText || b.textContent || b.getAttribute('title') || '');
            if (lbl && !SAFE_PORTAL_TAB_DENY_RE.test(lbl) && SAFE_REFRESH_BTN_RE.test(lbl)) {
              submitBtn = b;
              break;
            }
          }

          for (const el of controls) {
            if (!el.name) continue;
            const type = (el.type || '').toLowerCase();
            if (['submit', 'button', 'image', 'reset', 'file'].includes(type)) continue;
            if ((type === 'checkbox' || type === 'radio') && !el.checked) continue;

            if (el === dateEl && nextDateVal) {
              params.append(el.name, nextDateVal);
            } else if (el === endTimeEl && nextTimeVal !== '') {
              params.append(el.name, nextTimeVal);
            } else if (el.tagName === 'SELECT') {
              const selOpts = Array.from(el.options || []).filter((o) => o.selected);
              if (selOpts.length > 0) {
                selOpts.forEach((o) => params.append(el.name, o.value));
              } else if (el.options?.[0]) {
                params.append(el.name, el.options[0].value);
              }
            } else {
              params.append(el.name, el.value ?? '');
            }
          }

          if (submitBtn) {
            const postBackMatch = (
              `${submitBtn.getAttribute('href') || ''} ${submitBtn.getAttribute('onclick') || ''}`
            ).match(/__doPostBack\(\s*'([^']*)'\s*,\s*'([^']*)'\s*\)/);
            if (postBackMatch) {
              params.set('__EVENTTARGET', postBackMatch[1]);
              params.set('__EVENTARGUMENT', postBackMatch[2]);
            } else if (submitBtn.name) {
              params.append(submitBtn.name, submitBtn.value || 'Search');
            }
          }

          const rawAction = form.getAttribute('action') || finalUrl;
          let actionUrl = finalUrl;
          try {
            actionUrl = new URL(rawAction, finalUrl).href;
          } catch {}
          if (new URL(actionUrl).origin === window.location.origin) {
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
              res2 = await fetch(u.href, {
                method: 'GET',
                credentials: 'include',
                signal: ctrl2.signal,
              });
            }
            clearTimeout(t2);
            if (res2 && res2.ok && !/\/logon\.do\b/i.test(res2.url || '')) {
              const html2 = await res2.text();
              const doc2 = parseHtmlSafe(html2, res2.url || actionUrl);
              const postedExtracted = extractComplianceFromTables(extractTablesFromDoc(doc2));
              if (postedExtracted.points.length > 0) {
                finalExtracted = postedExtracted;
                finalUrl = res2.url || actionUrl;
                submittedOk = true;
              }
            }
          }
        }
        if ((dateNeedsSubmit || timeNeedsSubmit) && !submittedOk) {
          return null;
        }
        break;
      }

      if (finalExtracted.points.length === 0) return null;
      return {
        ok: true,
        url: finalUrl,
        appliedDate,
        appliedMarketEndTime,
        compliancePoints: finalExtracted.points,
        complianceColumns: finalExtracted.columns,
        complianceAvailable: true,
        isComplianceSelected: true,
        method: 'silent_fetch',
      };
    } catch {
      return null;
    }
  }

  function sanitizeIframeTargets(docsList) {
    for (const d of docsList || []) {
      try {
        for (const el of d.querySelectorAll('a[target], form[target], base[target]')) {
          const tgt = String(el.getAttribute('target') || '').toLowerCase();
          if (tgt === '_top' || tgt === '_parent') {
            el.setAttribute('target', '_self');
          }
        }
      } catch {}
    }
  }

  async function ensureHiddenComplianceIframe(targetUrl, allowRetry = true) {
    if (window.frameElement && window.frameElement.id === SILENT_COMPLIANCE_FRAME_ID) {
      return null;
    }
    let iframe = document.getElementById(SILENT_COMPLIANCE_FRAME_ID);
    let created = false;
    if (!iframe) {
      iframe = document.createElement('iframe');
      iframe.id = SILENT_COMPLIANCE_FRAME_ID;
      iframe.setAttribute('aria-hidden', 'true');
      iframe.tabIndex = -1;
      iframe.dataset.urcLoadState = 'idle';
      iframe.style.cssText =
        'position:fixed !important;left:-99999px !important;top:-99999px !important;width:1280px !important;height:800px !important;opacity:0 !important;pointer-events:none !important;border:0 !important;z-index:-9999 !important;';
      (document.body || document.documentElement).appendChild(iframe);
      created = true;
    }

    // Never overwrite iframe.src while a previous load is still in progress
    // (avoids cascading certificate prompts if Firefox is waiting for user approval)
    if (iframe.dataset.urcLoadState === 'loading') {
      return { blocked: true, loading: true, loginRequired: false, iframe, docs: [] };
    }

    const isDocUsable = (() => {
      try {
        const idoc = iframe.contentDocument;
        if (!idoc || !idoc.body || idoc.body.children.length === 0) return false;
        const loc = iframe.contentWindow?.location?.href || '';
        if (!loc || loc === 'about:blank' || /\/logon\.do\b/i.test(loc)) return false;
        return true;
      } catch {
        return false;
      }
    })();

    const needNavigate = created || !iframe.getAttribute('src') || !isDocUsable;

    if (needNavigate) {
      // Do NOT retry a failed/cert-blocked iframe on silent 1-minute auto-refreshes
      if (!created && iframe.dataset.urcLoadState === 'failed' && !allowRetry) {
        return { blocked: true, loginRequired: false, iframe, docs: [] };
      }
      iframe.dataset.urcLoadState = 'loading';
      iframe.src = targetUrl || window.location.href;
      const loadDeadline = Date.now() + 9000;
      let loadedOk = false;
      while (Date.now() < loadDeadline) {
        await sleep(250);
        try {
          const idoc = iframe.contentDocument;
          const loc = iframe.contentWindow?.location?.href || '';
          if (loc && /\/logon\.do\b/i.test(loc)) {
            iframe.dataset.urcLoadState = 'failed';
            return { blocked: false, loginRequired: true, iframe, docs: [] };
          }
          if (idoc && idoc.readyState === 'complete' && idoc.body && idoc.body.children.length > 0) {
            loadedOk = true;
            await sleep(250);
            break;
          }
        } catch {
          iframe.dataset.urcLoadState = 'failed';
          return { blocked: true, loginRequired: false, iframe, docs: [] };
        }
      }
      if (!loadedOk) {
        iframe.dataset.urcLoadState = 'failed';
        return { blocked: true, loginRequired: false, iframe, docs: [] };
      }
    }

    try {
      const idoc = iframe.contentDocument;
      if (!idoc || !idoc.body || idoc.body.children.length === 0) {
        iframe.dataset.urcLoadState = 'failed';
        return { blocked: true, loginRequired: false, iframe, docs: [] };
      }
      const idocs = collectAccessibleDocs(idoc);
      sanitizeIframeTargets(idocs);
      iframe.dataset.urcLoadState = 'ready';
      return {
        blocked: false,
        loginRequired: false,
        iframe,
        docs: idocs,
      };
    } catch {
      iframe.dataset.urcLoadState = 'failed';
      return { blocked: true, loginRequired: false, iframe, docs: [] };
    }
  }

  async function scrapeComplianceInHiddenIframe(targetUrl, refreshCompliance, targetSpec, allowRetry = true) {
    const host = await ensureHiddenComplianceIframe(targetUrl, allowRetry);
    if (!host || host.blocked || host.loginRequired || host.docs.length === 0) {
      return host;
    }

    let iframeDocs = host.docs;
    const iframeTabs = discoverPortalTabs(iframeDocs);
    const iframeCompTabInfo = iframeTabs.find((t) => COMPLIANCE_TAB_RE.test(t.title)) || null;
    const isIframeCompSelected = Boolean(iframeCompTabInfo && iframeCompTabInfo.selected);
    let extracted = readComplianceFromDocsNow(iframeDocs);

    const hasFilterControls = (docsList) =>
      docsList.some((d) => {
        try {
          return Array.from(d.querySelectorAll('select, input')).some(
            (el) => isVisible(el) && COMPLIANCE_END_TIME_RE.test(getControlContextText(el, d))
          );
        } catch {
          return false;
        }
      });

    if (!isIframeCompSelected && extracted.points.length === 0 && !hasFilterControls(iframeDocs)) {
      const compEl = findComplianceMenuTabEl(iframeDocs);
      if (compEl) {
        clickTabOnce(compEl);
        const tabDeadline = Date.now() + 5000;
        while (Date.now() < tabDeadline) {
          await sleep(250);
          try {
            const curDocs = collectAccessibleDocs(host.iframe.contentDocument);
            sanitizeIframeTargets(curDocs);
            const curTabs = discoverPortalTabs(curDocs);
            const curCompSel = Boolean(curTabs.find((t) => COMPLIANCE_TAB_RE.test(t.title) && t.selected));
            if (curCompSel || hasFilterControls(curDocs) || readComplianceFromDocsNow(curDocs).points.length > 0) {
              iframeDocs = curDocs;
              await sleep(250);
              break;
            }
          } catch {}
        }
      }
    }

    iframeDocs = collectAccessibleDocs(host.iframe.contentDocument);
    sanitizeIframeTargets(iframeDocs);
    const spec = targetSpec || resolveComplianceTargetSpec('', '');
    const now = spec.dateObj;
    const dateRes = applyComplianceDateFilters(iframeDocs, now);
    const appliedDate = dateRes.appliedDate;
    if (dateRes.dateChanged) {
      await sleep(350);
    }

    const docsForTime = collectAccessibleDocs(host.iframe.contentDocument);
    sanitizeIframeTargets(docsForTime);
    const timeRes = applyComplianceMarketEndTimeFilters(
      docsForTime,
      spec.hasCustomDate || spec.hasCustomTime ? spec.dateObj : new Date(),
      spec.exactTargetMin
    );
    const appliedMarketEndTime = timeRes.appliedMarketEndTime;

    const currentDocs = collectAccessibleDocs(host.iframe.contentDocument);
    sanitizeIframeTargets(currentDocs);
    extracted = readComplianceFromDocsNow(currentDocs);

    const needRefresh =
      dateRes.dateChanged ||
      timeRes.timeChanged ||
      refreshCompliance ||
      extracted.points.length === 0;

    if (needRefresh) {
      const refreshBtn = findSafeComplianceRefreshBtn(currentDocs);
      const currentCompEl = findComplianceMenuTabEl(currentDocs);
      const buildTableSig = (pts) =>
        (pts || [])
          .map(
            (p) =>
              `${p.intervalEnd}:${p.marketDot ?? ''}:${p.actualOutput ?? ''}:${p.probableBreach ?? ''}:${p.nonCompliance ?? ''}:${p.probation ?? ''}`
          )
          .join('|');
      const beforeTableSig = buildTableSig(extracted.points);
      const hadExistingPoints = extracted.points.length > 0;

      if (refreshBtn) {
        triggerElementClick(refreshBtn);
      } else if (currentCompEl && !dateRes.dateChanged && !timeRes.timeChanged) {
        clickTabOnce(currentCompEl);
      } else if (dateRes.dateChanged || timeRes.timeChanged) {
        await sleep(800);
      }

      if (refreshBtn || (currentCompEl && !dateRes.dateChanged && !timeRes.timeChanged)) {
        let fallbackMouseFired = false;
        const waitDeadline = Date.now() + 4000;
        const startedAt = Date.now();
        while (Date.now() < waitDeadline) {
          await sleep(250);
          try {
            const attempt = readComplianceFromDocsNow(collectAccessibleDocs(host.iframe.contentDocument));
            const nowTableSig = buildTableSig(attempt.points);
            if (hadExistingPoints) {
              if (nowTableSig && nowTableSig !== beforeTableSig) {
                await sleep(250);
                break;
              }
            } else if (attempt.points.length > 0) {
              await sleep(250);
              break;
            }
            if (refreshBtn && !fallbackMouseFired && Date.now() - startedAt >= 900) {
              fallbackMouseFired = true;
              dispatchPageMouseClick(refreshBtn);
            }
          } catch {}
        }
      }
      extracted = readComplianceFromDocsNow(collectAccessibleDocs(host.iframe.contentDocument));
    }

    let iframeUrl = targetUrl;
    try {
      const loc = host.iframe.contentWindow?.location?.href;
      if (loc && loc !== 'about:blank') iframeUrl = loc;
    } catch {}

    return {
      ok: true,
      blocked: false,
      url: iframeUrl,
      appliedDate,
      appliedMarketEndTime,
      compliancePoints: extracted.points,
      complianceColumns: extracted.columns,
      complianceAvailable: Boolean(iframeCompTabInfo || extracted.points.length > 0),
      isComplianceSelected: true,
      method: 'hidden_iframe',
    };
  }

  function hasLoginOrSessionError(docsList) {
    try {
      if (/\/logon\.do\b|\/login\b/i.test(window.location.href || '')) return true;
      return docsList.some((d) => {
        try {
          if (d.querySelector('input[type="password"]')) {
            const pw = d.querySelector('input[type="password"]');
            if (pw && isVisible(pw)) return true;
          }
          const bodyTxt = cleanText(d.body?.innerText || '').slice(0, 1200);
          if (/login\s+session\s+error|session\s+(?:has\s+)?expired|invalid\s+session/i.test(bodyTxt)) {
            return true;
          }
        } catch {
          // ignore frame access errors
        }
        return false;
      });
    } catch {
      return false;
    }
  }

  function inferDayFirstFromDocs(docsList) {
    let dayFirstVotes = 0;
    let monthFirstVotes = 0;
    const scanText = (txt) => {
      const matches = String(txt || '').match(/\b(\d{1,2})[-/](\d{1,2})[-/](\d{4})\b/g) || [];
      for (const m of matches) {
        const p = m.split(/[-/]/).map(Number);
        if (p[0] > 12 && p[1] <= 12) dayFirstVotes++;
        else if (p[1] > 12 && p[0] <= 12) monthFirstVotes++;
      }
    };
    for (const d of docsList) {
      try {
        scanText(d.body?.innerText || '');
        d.querySelectorAll('input, select').forEach((el) => {
          scanText(el.value || '');
        });
      } catch {}
    }
    return dayFirstVotes > monthFirstVotes;
  }

  function doesTextMatchTargetDate(rawText, targetDateObj, preferDayFirst) {
    const s = cleanText(rawText);
    if (!s || s.length > 64) return false;
    const tY = targetDateObj.getFullYear();
    const tM = targetDateObj.getMonth() + 1;
    const tD = targetDateObj.getDate();
    const monthsShort = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

    // YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD
    let m = s.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
    if (m) {
      return Number(m[1]) === tY && Number(m[2]) === tM && Number(m[3]) === tD;
    }

    // DD-MMM-YYYY or DD/MMM/YYYY or DD MMM YYYY
    m = s.match(/\b(\d{1,2})[-\s,/]+([A-Za-z]{3})[A-Za-z]*[-\s,/]+(\d{4})\b/);
    if (m) {
      const mi = monthsShort.indexOf(m[2].toLowerCase()) + 1;
      if (mi > 0) return Number(m[3]) === tY && mi === tM && Number(m[1]) === tD;
    }

    // DD-MMM-YY or DD/MMM/YY (2-digit year)
    m = s.match(/\b(\d{1,2})[-\s,/]+([A-Za-z]{3})[A-Za-z]*[-\s,/]+(\d{2})\b/);
    if (m) {
      const mi = monthsShort.indexOf(m[2].toLowerCase()) + 1;
      if (mi > 0) return 2000 + Number(m[3]) === tY && mi === tM && Number(m[1]) === tD;
    }

    // MMM DD, YYYY or MMM/DD/YYYY or MMM DD YYYY
    m = s.match(/\b([A-Za-z]{3})[A-Za-z]*\.?[-\s,/]+(\d{1,2})(?:st|nd|rd|th)?[-\s,/]+(\d{4})\b/);
    if (m) {
      const mi = monthsShort.indexOf(m[1].toLowerCase()) + 1;
      if (mi > 0) return Number(m[3]) === tY && mi === tM && Number(m[2]) === tD;
    }

    // MMM DD, YY or MMM/DD/YY (2-digit year)
    m = s.match(/\b([A-Za-z]{3})[A-Za-z]*\.?[-\s,/]+(\d{1,2})(?:st|nd|rd|th)?[-\s,/]+(\d{2})\b/);
    if (m) {
      const mi = monthsShort.indexOf(m[1].toLowerCase()) + 1;
      if (mi > 0) return 2000 + Number(m[3]) === tY && mi === tM && Number(m[2]) === tD;
    }

    // MM/DD/YYYY or DD/MM/YYYY or DD.MM.YYYY
    m = s.match(/\b(\d{1,2})([-/.])(\d{1,2})\2(\d{4})\b/);
    if (m) {
      if (Number(m[4]) !== tY) return false;
      const a = Number(m[1]);
      const b = Number(m[3]);
      if (a > 12) return a === tD && b === tM;
      if (b > 12) return a === tM && b === tD;
      return preferDayFirst ? a === tD && b === tM : a === tM && b === tD;
    }

    // MM/DD/YY or DD/MM/YY or DD-MM-YY (2-digit year)
    m = s.match(/\b(\d{1,2})([-/.])(\d{1,2})\2(\d{2})\b/);
    if (m) {
      const yy = 2000 + Number(m[4]);
      if (yy !== tY) return false;
      const a = Number(m[1]);
      const b = Number(m[3]);
      if (a >= 1 && a <= 31 && b >= 1 && b <= 31) {
        if (a > 12) return a === tD && b === tM;
        if (b > 12) return a === tM && b === tD;
        return preferDayFirst ? a === tD && b === tM : a === tM && b === tD;
      }
    }

    // Compact MM/DD or DD/MM without year (allow surrounding weekday/label text)
    m = s.match(/(?:^|[\s,(])(\d{1,2})[-/](\d{1,2})(?:$|[\s,)-])/);
    if (m) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      if (a >= 1 && a <= 31 && b >= 1 && b <= 31 && !/^\d{1,2}:\d{2}/.test(s)) {
        if (a > 12) return a === tD && b === tM;
        if (b > 12) return a === tM && b === tD;
        return preferDayFirst ? a === tD && b === tM : a === tM && b === tD;
      }
    }

    // Compact DD-MMM or MMM DD without year (allow weekday/label text like "Thu 31 Dec" or "31 Dec (DA)")
    m = s.match(/\b(\d{1,2})[-\s,/]+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i);
    if (m) {
      const mi = monthsShort.indexOf(m[2].toLowerCase().slice(0, 3)) + 1;
      return mi === tM && Number(m[1]) === tD;
    }
    m = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?[-\s,/]+(\d{1,2})(?:st|nd|rd|th)?\b/i);
    if (m) {
      const mi = monthsShort.indexOf(m[1].toLowerCase().slice(0, 3)) + 1;
      return mi === tM && Number(m[2]) === tD;
    }

    // Compact DDMMMYYYY or DDMMMYY (glued, e.g. 30DEC2026 or 30DEC26)
    m = s.match(/\b(\d{1,2})(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)(\d{2}|\d{4})\b/i);
    if (m) {
      const mi = monthsShort.indexOf(m[2].toLowerCase()) + 1;
      const yr = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
      if (mi > 0) return yr === tY && mi === tM && Number(m[1]) === tD;
    }

    // Compact MMMDDYYYY or MMMDDYY (glued, e.g. DEC302026)
    m = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)(\d{2})(\d{2}|\d{4})\b/i);
    if (m) {
      const mi = monthsShort.indexOf(m[1].toLowerCase()) + 1;
      const yr = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
      if (mi > 0) return yr === tY && mi === tM && Number(m[2]) === tD;
    }

    // Compact YYYYMMDD (exact 8-digit token starting with 20xx)
    m = s.match(/\b(20\d{2})(\d{2})(\d{2})\b/);
    if (m) {
      return Number(m[1]) === tY && Number(m[2]) === tM && Number(m[3]) === tD;
    }

    return false;
  }

  function getTopViewportRect(el) {
    if (!el || typeof el.getBoundingClientRect !== 'function') return null;
    try {
      const r = el.getBoundingClientRect();
      let left = r.left;
      let top = r.top;
      let curWin = (el.ownerDocument && el.ownerDocument.defaultView) || window;
      let guard = 0;
      while (curWin && curWin !== window.top && guard < 6) {
        guard++;
        const frameEl = curWin.frameElement;
        if (!frameEl || typeof frameEl.getBoundingClientRect !== 'function') break;
        const fr = frameEl.getBoundingClientRect();
        left += fr.left;
        top += fr.top;
        curWin = curWin.parent;
      }
      return {
        left,
        top,
        right: left + r.width,
        bottom: top + r.height,
        width: r.width,
        height: r.height,
      };
    } catch {
      return null;
    }
  }

  function getDatePanelViewportRect(el) {
    const baseRect = getTopViewportRect(el);
    if (!el || !el.closest) return baseRect;
    try {
      const panel = el.closest(
        'fieldset, form, .panel, .card, [class*="panel" i], [class*="date" i], [id*="date" i], table'
      );
      if (panel && panel !== el) {
        const pr = getTopViewportRect(panel);
        if (pr && pr.height > 0 && pr.height <= 360) {
          return pr;
        }
      }
    } catch {}
    return baseRect;
  }

  function isPortalTabOrSubTabSelected(el) {
    if (!el) return false;
    if (isBidOfferTabSelected(el)) return true;
    const ACTIVE_CLS_RE =
      /Selected|tab[-_]?on|tab[-_]?selected|is[-_]?active|is[-_]?selected|active[-_]?tab|selected[-_]?date|\bactive\b|\bcurrent\b|ui-tabs-active|ui-tabs-selected|ui-state-active/i;
    const hasActiveAttr = (node) => {
      if (!node || !node.getAttribute) return false;
      if (node.getAttribute('aria-selected') === 'true') return true;
      if (/^(true|date|page)$/i.test(node.getAttribute('aria-current') || '')) return true;
      if (node.getAttribute('data-active') === 'true') return true;
      if (node.getAttribute('data-selected') === 'true') return true;
      return hasActiveClassToken(node.className || '', ACTIVE_CLS_RE);
    };
    if (hasActiveAttr(el)) return true;
    try {
      const tabNode = el.closest(
        '.TabMenuItem, .TabMenuItemSelected, [role="tab"], li, td, a, button'
      );
      if (tabNode && tabNode !== el) {
        const ownTxt = cleanText(el.innerText || el.textContent || '');
        const nodeTxt = cleanText(tabNode.innerText || tabNode.textContent || '');
        if (ownTxt && nodeTxt && nodeTxt.length <= ownTxt.length + 14 && hasActiveAttr(tabNode)) {
          return true;
        }
      }
    } catch {}
    return false;
  }

  function getElementDateCandidateText(el) {
    if (!el) return '';
    return cleanText(
      [
        el.innerText || el.textContent || '',
        el.value || '',
        el.getAttribute?.('data-date') || '',
        el.getAttribute?.('title') || '',
        el.getAttribute?.('aria-label') || '',
      ]
        .filter(Boolean)
        .join(' ')
    );
  }

  function resolveDateTabTargetNode(el, targetDateObj, preferDayFirst) {
    if (!el || !el.closest) return el;
    try {
      const ownTxt = cleanText(el.innerText || el.textContent || el.value || '');
      const wrapper = el.closest(
        '.TabMenuItem, .TabMenuItemSelected, [role="tab"], a, button, [onclick], [data-date], li, td'
      );
      if (wrapper && wrapper !== el && isVisible(wrapper) && !isUnsafePopupElement(wrapper)) {
        const wTxt = cleanText(wrapper.innerText || wrapper.textContent || wrapper.value || '');
        if (
          wTxt &&
          wTxt.length <= Math.max(40, ownTxt.length + 10) &&
          doesTextMatchTargetDate(wTxt, targetDateObj, preferDayFirst)
        ) {
          return wrapper;
        }
      }
    } catch {}
    return el;
  }

  function findClickableTargetDateEl(docsList, targetDateObj, preferDayFirst) {
    const seen = new Set();
    let best = null;
    let bestScore = -1;
    const sel =
      'a, button, input[type="button"], [role="tab"], .TabMenuItem, .TabMenuItemSelected, [onclick], [data-date], li, td, th, div, span';
    for (const d of docsList) {
      let els = [];
      try {
        els = d.querySelectorAll(sel);
      } catch {
        continue;
      }
      for (const rawEl of els) {
        if (!isVisible(rawEl) || isUnsafePopupElement(rawEl)) continue;
        const rect = rawEl.getBoundingClientRect();
        if (rect.height < 14 || rect.height > 64 || rect.width < 26 || rect.width > 280) continue;
        if (rawEl.querySelector && rawEl.querySelector('select, input, textarea, table')) continue;
        const ownTxt = cleanText(rawEl.innerText || rawEl.textContent || rawEl.value || '');
        const candidateTxt = getElementDateCandidateText(rawEl);
        if (!candidateTxt || candidateTxt.length > 68) continue;
        const matched =
          doesTextMatchTargetDate(ownTxt, targetDateObj, preferDayFirst) ||
          doesTextMatchTargetDate(rawEl.getAttribute?.('data-date') || '', targetDateObj, preferDayFirst) ||
          doesTextMatchTargetDate(rawEl.getAttribute?.('title') || '', targetDateObj, preferDayFirst) ||
          doesTextMatchTargetDate(rawEl.getAttribute?.('aria-label') || '', targetDateObj, preferDayFirst);
        if (!matched) continue;

        const el = resolveDateTabTargetNode(rawEl, targetDateObj, preferDayFirst);
        if (!el || seen.has(el) || !isVisible(el) || isUnsafePopupElement(el)) continue;
        seen.add(el);

        const tag = (el.tagName || '').toLowerCase();
        const cls = String(el.className || '');
        const isNativeInteractive =
          tag === 'a' ||
          tag === 'button' ||
          tag === 'input' ||
          el.getAttribute?.('role') === 'tab' ||
          Boolean(el.getAttribute?.('onclick')) ||
          Boolean(el.getAttribute?.('data-date')) ||
          /TabMenuItem|ui-tabs|gwt-TabBar/i.test(cls);

        let hasDateSiblings = false;
        try {
          const parent = el.parentElement;
          if (parent && parent.children && parent.children.length >= 2 && parent.children.length <= 20) {
            let sibDateCount = 0;
            for (const sib of parent.children) {
              if (sib === el) continue;
              const st = cleanText(sib.innerText || sib.textContent || sib.getAttribute?.('data-date') || '');
              if (st && st.length <= 48 && STRICT_DATE_LIKE_RE.test(st)) {
                sibDateCount++;
              }
            }
            if (sibDateCount >= 1) hasDateSiblings = true;
          }
        } catch {}

        // Avoid picking random static date cells deep inside big data tables unless interactive or in a date tab strip
        if (!isNativeInteractive && !hasDateSiblings) {
          if (tag === 'td' || tag === 'th') {
            const tbl = el.closest?.('table');
            if (tbl && tbl.rows && tbl.rows.length > 4) continue;
          }
          if (rect.top > 420) continue;
        }

        let score = 100 - Math.min(40, ownTxt.length || candidateTxt.length);
        if (isNativeInteractive) score += 120;
        if (hasDateSiblings) score += 110;
        if (rect.top <= 420) score += 35;
        if (isPortalTabOrSubTabSelected(el)) score += 15;

        if (score > bestScore) {
          bestScore = score;
          best = el;
        }
      }
    }
    return best;
  }

  function resolveTabTargetNode(el) {
    if (!el || !el.closest) return el;
    try {
      const ownTxt = cleanText(el.innerText || el.textContent || '');
      const wrapper = el.closest(
        '.TabMenuItem, .TabMenuItemSelected, [role="tab"], a, button, [onclick], li, td'
      );
      if (wrapper && wrapper !== el && isVisible(wrapper) && !isUnsafePopupElement(wrapper)) {
        const wTxt = cleanText(wrapper.innerText || wrapper.textContent || '');
        if (wTxt && wTxt.length <= Math.max(32, ownTxt.length + 6) && /\bnominations?\b/i.test(wTxt)) {
          return wrapper;
        }
      }
    } catch {}
    return el;
  }

  function findNominationsSubTabEl(docsList, dateControlRect, datePanelRect) {
    const seen = new Set();
    let best = null;
    let bestScore = -1;
    const sel =
      'a, button, [role="tab"], .TabMenuItem, .TabMenuItemSelected, .ui-tabs-anchor, .gwt-TabBarItem, [onclick], li, td, th, div, span';
    const DENY_RE =
      /\b(download|upload|export|submit|history|help|logout|log\s*out|cancel|close|delete|search|summary|report|filter|filters)\b/i;

    const anchorBottom = datePanelRect
      ? datePanelRect.bottom
      : dateControlRect
        ? dateControlRect.bottom
        : null;
    const anchorTop = dateControlRect
      ? dateControlRect.top
      : datePanelRect
        ? datePanelRect.top
        : null;

    for (const d of docsList) {
      let els = [];
      try {
        els = d.querySelectorAll(sel);
      } catch {
        continue;
      }
      for (const rawEl of els) {
        if (!isVisible(rawEl) || isUnsafePopupElement(rawEl)) continue;
        const txt = cleanText(rawEl.innerText || rawEl.textContent || '');
        if (!txt || txt.length > 32) continue;
        if (DENY_RE.test(txt)) continue;
        if (
          /filter/i.test(
            `${rawEl.id || ''} ${rawEl.name || ''} ${rawEl.getAttribute?.('title') || ''} ${rawEl.getAttribute?.('aria-label') || ''}`
          )
        ) {
          continue;
        }
        if (!/\bnominations?\b/i.test(txt)) continue;
        if (rawEl.querySelector && rawEl.querySelector('select, input, textarea, table')) continue;

        const el = resolveTabTargetNode(rawEl);
        if (!el || seen.has(el) || !isVisible(el) || isUnsafePopupElement(el)) continue;
        seen.add(el);

        const elTxt = cleanText(el.innerText || el.textContent || '');
        if (!elTxt || elTxt.length > 32 || DENY_RE.test(elTxt)) continue;

        const topRect = getTopViewportRect(el);
        if (!topRect || topRect.height < 12 || topRect.height > 76 || topRect.width < 28 || topRect.width > 320) {
          continue;
        }

        let score = 0;
        if (/^nominations?$/i.test(elTxt)) score += 160;
        else score += 60;

        const tag = (el.tagName || '').toLowerCase();
        const cls = String(el.className || '');
        const hasInteractive =
          tag === 'a' ||
          tag === 'button' ||
          el.getAttribute('role') === 'tab' ||
          Boolean(el.getAttribute('onclick')) ||
          /TabMenuItem|ui-tabs|gwt-TabBar/i.test(cls);
        if (hasInteractive) score += 90;
        else if (tag === 'td' || tag === 'li') score += 45;

        // Bonus if sitting inside a tab bar / strip with sibling tabs on the same row
        try {
          const strip = el.parentElement;
          if (strip && strip.children && strip.children.length >= 2 && strip.children.length <= 16) {
            score += 55;
          }
        } catch {}

        if (anchorBottom !== null && anchorTop !== null) {
          // Strongly favor the Nomination tab directly BELOW the Date Panel / date controls
          if (topRect.top >= anchorBottom - 18 && topRect.top <= anchorBottom + 280) {
            score += 240;
          } else if (topRect.top >= anchorTop && topRect.top <= anchorBottom + 320) {
            score += 170;
          } else if (topRect.top < anchorTop - 25) {
            score -= 80;
          }
        }

        if (score > bestScore) {
          bestScore = score;
          best = el;
        }
      }
    }
    return best;
  }

  const BID_OFFER_REFRESH_ALLOW_RE =
    /\b(refresh|reload|retrieve|search|query|get\s*data|load|go)\b/i;
  const BID_OFFER_REFRESH_DENY_RE =
    /filter|\b(sort|sorting|export|download|upload|submit|save|delete|remove|clear|reset|cancel|close|logout|logoff|log\s*out|login|log\s*in|sign\s*out|print|help|detail|details|popup|modal|apply|window\.open|openwindow|showmodaldialog)\b/i;

  function findSafeBidOfferRefreshBtn(docsList, datePanelRect, dateControlRect) {
    const sel =
      'button, input[type="button"], input[type="submit"], input[type="image"], a, [role="button"], [id*="refresh" i], [id*="reload" i], [title*="refresh" i], [title*="reload" i], img[title], div[title], [onclick]';
    const anchorRect = datePanelRect || dateControlRect || null;
    const matches = [];
    for (const doc of docsList) {
      let els = [];
      try {
        els = doc.querySelectorAll(sel);
      } catch {
        continue;
      }
      for (const el of els) {
        if (!isVisible(el) || isUnsafePopupElement(el)) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width > 240 || rect.height > 75) continue;

        const visibleText = cleanText(
          el.value ||
            el.innerText ||
            el.textContent ||
            el.getAttribute('title') ||
            el.getAttribute('alt') ||
            el.getAttribute('aria-label') ||
            ''
        );
        const rawMeta = cleanText(
          `${el.id || ''} ${el.name || ''} ${typeof el.className === 'string' ? el.className : ''} ${el.getAttribute('title') || ''} ${el.getAttribute('alt') || ''} ${el.getAttribute('aria-label') || ''} ${el.getAttribute('onclick') || ''} ${el.getAttribute('href') || ''}`
        );
        const richSignals = getRichElementSignals(el);
        const allText = `${visibleText} ${rawMeta} ${richSignals}`.trim();
        if (!allText || allText.length > 360) continue;

        // Strictly never click Filter (including NewMaster1_FILTER, btn_filter, showFilter, etc.) or unsafe buttons
        if (
          BID_OFFER_REFRESH_DENY_RE.test(allText) ||
          SAFE_PORTAL_TAB_DENY_RE.test(visibleText || richSignals) ||
          POPUP_OR_UNSAFE_BTN_RE.test(visibleText || richSignals)
        ) {
          continue;
        }

        const explicitRefreshMeta =
          /(?:refresh|reload|retrieve)/i.test(`${el.id || ''} ${el.getAttribute('title') || ''} ${el.getAttribute('alt') || ''} ${el.getAttribute('aria-label') || ''}`);
        if (!BID_OFFER_REFRESH_ALLOW_RE.test(visibleText) && !explicitRefreshMeta) {
          continue;
        }

        let score = BID_OFFER_REFRESH_ALLOW_RE.test(visibleText) ? 100 : 55;
        if (/\b(refresh|reload|retrieve)\b/i.test(visibleText) || explicitRefreshMeta) score += 35;
        const tag = (el.tagName || '').toLowerCase();
        if (tag === 'button' || tag === 'input' || el.getAttribute('role') === 'button') score += 25;
        if (el.getAttribute('onclick')) score += 10;

        if (anchorRect) {
          const topRect = getTopViewportRect(el);
          if (topRect) {
            const insidePanel =
              topRect.top >= anchorRect.top - 16 &&
              topRect.bottom <= anchorRect.bottom + 24 &&
              topRect.left >= anchorRect.left - 40 &&
              topRect.right <= anchorRect.right + 160;
            if (insidePanel) score += 80;
            else if (!explicitRefreshMeta) continue;
          }
        }

        matches.push({ el, score });
      }
    }
    matches.sort((a, b) => b.score - a.score);
    return matches[0] ? matches[0].el : null;
  }

  const BID_OFFER_DATE_DENY_RE =
    /\b(birth|expir|created|updated|modified|start\s*time|end\s*time|interval|hour|minute|period|resource|unit|plant|participant|market\s*run|page\s*size|rows|format|export|status|type|region|grid)\b/i;

  const STRICT_MONTH_ALT =
    '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

  const STRICT_DATE_LIKE_RE = new RegExp(
    `\\b\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}\\b|\\b\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4}\\b|\\b\\d{1,2}[-\\s,/]*${STRICT_MONTH_ALT}(?:[-\\s,/]*\\d{2,4})?\\b|\\b${STRICT_MONTH_ALT}\\.?[-\\s,/]*\\d{1,2}\\b|\\b20\\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\\d|3[01])\\b`,
    'i'
  );

  function isStrictDateOptionText(raw) {
    const s = cleanText(raw);
    if (!s || s.length > 64) return false;
    return STRICT_DATE_LIKE_RE.test(s);
  }

  function inferInputDayFirst(el, docPreferDayFirst) {
    if (!el) return Boolean(docPreferDayFirst);
    const hint = cleanText(
      `${el.getAttribute?.('placeholder') || ''} ${el.getAttribute?.('data-date-format') || ''} ${el.getAttribute?.('data-format') || ''}`
    );
    if (/dd[-/.]mm[-/.]yyyy/i.test(hint)) return true;
    if (/mm[-/.]dd[-/.]yyyy/i.test(hint)) return false;
    const val = cleanText(el.value || '');
    const m = val.match(/\b(\d{1,2})([-/.])(\d{1,2})\2(\d{4})\b/);
    if (m) {
      const a = Number(m[1]);
      const b = Number(m[3]);
      if (a > 12 && b <= 12) return true;
      if (b > 12 && a <= 12) return false;
    }
    return Boolean(docPreferDayFirst);
  }

  function findBidOfferDateSelectControl(docsList, targetDateObj, preferDayFirst) {
    const candidates = [];
    for (const d of docsList) {
      let selects = [];
      try {
        selects = Array.from(d.querySelectorAll('select'));
      } catch {
        continue;
      }
      for (const sel of selects) {
        if (sel.disabled || !isVisible(sel)) continue;
        const ctx = getControlContextText(sel, d);
        if (COMPLIANCE_DATE_DENY_RE.test(ctx) || BID_OFFER_DATE_DENY_RE.test(ctx)) continue;
        const opts = Array.from(sel.options || []).filter((o) => !o.disabled);
        if (opts.length === 0) continue;
        const dateLikeOpts = opts.filter((o) =>
          isStrictDateOptionText(`${o.textContent || ''} ${o.value || ''}`)
        );
        const hasDateCtx = COMPLIANCE_DATE_FIELD_RE.test(ctx);
        if (dateLikeOpts.length === 0 && !hasDateCtx) continue;
        const matchOpt = opts.find(
          (o) =>
            doesTextMatchTargetDate(o.textContent || '', targetDateObj, preferDayFirst) ||
            doesTextMatchTargetDate(o.value || '', targetDateObj, preferDayFirst)
        );
        const curOpt = sel.options && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex] : null;
        const currentText = cleanText(curOpt ? curOpt.textContent || curOpt.value || '' : sel.value || '');
        const rect = getTopViewportRect(sel);
        const isStrongDateSelect = hasDateCtx || dateLikeOpts.length >= 2;
        const score =
          (matchOpt ? 240 : 0) +
          (hasDateCtx ? 100 : 0) +
          Math.min(50, dateLikeOpts.length * 8) +
          (rect && rect.top <= 420 ? 25 : 0);
        candidates.push({ sel, matchOpt, currentText, isStrongDateSelect, dateLikeCount: dateLikeOpts.length, score });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0] || null;
  }

  function findBidOfferDateInputControl(docsList) {
    const candidates = [];
    for (const d of docsList) {
      let inputs = [];
      try {
        inputs = Array.from(d.querySelectorAll('input'));
      } catch {
        continue;
      }
      for (const el of inputs) {
        if (el.disabled || !isVisible(el)) continue;
        const type = (el.type || 'text').toLowerCase();
        if (!['text', 'date', 'search', ''].includes(type)) continue;
        const ctx = getControlContextText(el, d);
        if (COMPLIANCE_DATE_DENY_RE.test(ctx) || BID_OFFER_DATE_DENY_RE.test(ctx)) continue;
        const val = cleanText(el.value || '');
        const hasDateValue = isStrictDateOptionText(val);
        const isDateInput = type === 'date';
        const hasDateCtx = COMPLIANCE_DATE_FIELD_RE.test(ctx);
        if (!isDateInput && !hasDateCtx && !hasDateValue) continue;
        const rect = getTopViewportRect(el);
        const isStrongDateInput = isDateInput || hasDateCtx || hasDateValue;
        const score =
          (isDateInput ? 140 : 0) +
          (hasDateCtx ? 110 : 0) +
          (hasDateValue ? 70 : 0) +
          (rect && rect.top <= 420 ? 25 : 0);
        candidates.push({ el, ctx, currentText: val, isDateType: isDateInput, hasDateCtx, isStrongDateInput, score });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0] || null;
  }

  function findNearbyCalendarTrigger(inputEl) {
    if (!inputEl) return null;
    const CAL_RE = /calendar|\bcal\b|datepicker|date[-_]?pick|pick[-_]?date/i;
    const checkCandidate = (cand) => {
      if (!cand || cand === inputEl || !isVisible(cand) || isUnsafePopupElement(cand)) return false;
      const meta = cleanText(
        `${cand.id || ''} ${cand.name || ''} ${typeof cand.className === 'string' ? cand.className : ''} ${cand.getAttribute?.('title') || ''} ${cand.getAttribute?.('alt') || ''} ${cand.getAttribute?.('aria-label') || ''} ${cand.getAttribute?.('src') || ''} ${cand.getAttribute?.('onclick') || ''}`
      );
      return CAL_RE.test(meta);
    };
    try {
      const sibs = [inputEl.nextElementSibling, inputEl.previousElementSibling];
      for (const s of sibs) {
        if (!s) continue;
        if (checkCandidate(s)) return s;
        const nested = s.querySelector?.('img, button, a, span, i');
        if (nested && checkCandidate(nested)) return nested;
      }
      const parent = inputEl.parentElement;
      if (parent) {
        const els = parent.querySelectorAll('img, button, a, span, i, input[type="image"], input[type="button"]');
        for (const cand of els) {
          if (checkCandidate(cand)) return cand;
        }
      }
    } catch {}
    return null;
  }

  function setDatePickerControlValue(el, targetDateObj, formattedValue) {
    setNativeControlValue(el, formattedValue);
    const view = el.ownerDocument?.defaultView || window;
    const KeyEventCtor = view.KeyboardEvent || KeyboardEvent;
    try {
      el.dispatchEvent(new KeyEventCtor('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
      el.dispatchEvent(new KeyEventCtor('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    } catch {}
    // Firefox Xray wrapper: invoke jQuery UI datepicker('setDate') + onSelect if present
    try {
      const pageEl = el.wrappedJSObject;
      const pw = view.wrappedJSObject || view;
      const jq = pw && (pw.jQuery || pw.$);
      if (jq && typeof jq === 'function' && pageEl) {
        const $el = jq(pageEl);
        if ($el && typeof $el.datepicker === 'function') {
          const hasDp =
            /hasDatepicker/i.test(String(el.className || '')) ||
            Boolean($el.data && $el.data('datepicker'));
          if (hasDp) {
            const pageDate = new pw.Date(
              targetDateObj.getFullYear(),
              targetDateObj.getMonth(),
              targetDateObj.getDate()
            );
            $el.datepicker('setDate', pageDate);
            const onSelect = $el.datepicker('option', 'onSelect');
            if (typeof onSelect === 'function') {
              onSelect.call(pageEl, formattedValue, $el.data('datepicker'));
            }
            $el.trigger('change');
          }
        }
      }
    } catch {}
  }

  function findVisibleCalendarPopup(docsList) {
    const POPUP_SEL =
      '.ui-datepicker, .datepicker-dropdown, .datepicker, .flatpickr-calendar.open, .flatpickr-calendar, [class*="datepicker" i], [class*="calendar" i]';
    for (const d of docsList) {
      let nodes = [];
      try {
        nodes = d.querySelectorAll(POPUP_SEL);
      } catch {
        continue;
      }
      for (const node of nodes) {
        if (!isVisible(node)) continue;
        const r = node.getBoundingClientRect();
        if (r.width < 120 || r.height < 120 || r.width > 600 || r.height > 600) continue;
        const txt = cleanText(node.innerText || node.textContent || '');
        if (!/\b28\b/.test(txt) || !/\b1\b/.test(txt) || !/\b15\b/.test(txt)) continue;
        return node;
      }
    }
    return null;
  }

  function parsePopupMonthYear(popup) {
    const monthsFull = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
    const monthsShort = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    try {
      const mSel = popup.querySelector('.ui-datepicker-month, select[class*="month" i]');
      const ySel = popup.querySelector('.ui-datepicker-year, select[class*="year" i]');
      if (mSel && mSel.tagName === 'SELECT' && ySel && ySel.tagName === 'SELECT') {
        const y = Number(ySel.value || ySel.options[ySel.selectedIndex]?.textContent);
        let m = Number(mSel.value);
        if (Number.isFinite(y) && Number.isFinite(m) && m >= 0 && m <= 11) {
          return { year: y, monthIdx: m, monthSel: mSel, yearSel: ySel };
        }
      }
      const header = popup.querySelector(
        '.ui-datepicker-title, .datepicker-switch, .flatpickr-current-month, [class*="title" i], [class*="header" i], thead'
      );
      const txt = cleanText(header ? header.innerText || header.textContent || '' : popup.innerText || '').slice(0, 120);
      const mMatch = txt.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i);
      const yMatch = txt.match(/\b(20\d{2})\b/);
      if (mMatch && yMatch) {
        const lower = mMatch[1].toLowerCase();
        let monthIdx = monthsFull.indexOf(lower);
        if (monthIdx < 0) monthIdx = monthsShort.indexOf(lower.slice(0, 3));
        if (monthIdx >= 0) {
          return { year: Number(yMatch[1]), monthIdx, monthSel: null, yearSel: null };
        }
      }
    } catch {}
    return null;
  }

  async function trySelectDateViaCalendarPopup(inputEl, targetDateObj, preferDayFirst) {
    if (!inputEl) return false;
    const trigger = findNearbyCalendarTrigger(inputEl);
    if (trigger) {
      triggerElementClick(trigger);
    } else {
      try {
        inputEl.focus?.({ preventScroll: true });
      } catch {}
      triggerElementClick(inputEl);
    }
    await sleep(320);

    let popup = findVisibleCalendarPopup(collectAccessibleDocs(document));
    if (!popup && trigger) {
      triggerElementClick(inputEl);
      await sleep(320);
      popup = findVisibleCalendarPopup(collectAccessibleDocs(document));
    }
    if (!popup) return false;

    const targetY = targetDateObj.getFullYear();
    const targetM = targetDateObj.getMonth();
    const targetD = targetDateObj.getDate();

    for (let step = 0; step < 14; step++) {
      popup = findVisibleCalendarPopup(collectAccessibleDocs(document)) || popup;
      const my = parsePopupMonthYear(popup);
      if (!my) break;
      if (my.monthSel && my.yearSel) {
        if (my.year !== targetY) {
          setNativeControlValue(my.yearSel, String(targetY));
          await sleep(180);
          continue;
        }
        if (my.monthIdx !== targetM) {
          setNativeControlValue(my.monthSel, String(targetM));
          await sleep(180);
          continue;
        }
        break;
      }
      const diff = (targetY - my.year) * 12 + (targetM - my.monthIdx);
      if (diff === 0) break;
      const navSel =
        diff > 0
          ? '.ui-datepicker-next, .next, .flatpickr-next-month, [aria-label*="next" i], [title*="next" i]'
          : '.ui-datepicker-prev, .prev, .flatpickr-prev-month, [aria-label*="prev" i], [title*="prev" i]';
      const navBtn = popup.querySelector(navSel);
      if (!navBtn || !isVisible(navBtn)) break;
      triggerElementClick(navBtn);
      await sleep(220);
    }

    popup = findVisibleCalendarPopup(collectAccessibleDocs(document)) || popup;
    const dayStr = String(targetD);
    const dayEls = popup.querySelectorAll('td a, td button, td, .flatpickr-day');
    let picked = null;
    for (const dEl of dayEls) {
      if (!isVisible(dEl)) continue;
      if (dEl.querySelector && dEl.querySelector('a, button')) continue;
      const parentCls = `${dEl.className || ''} ${dEl.parentElement?.className || ''}`;
      if (/other-month|prevMonthDay|nextMonthDay|\bold\b|\bnew\b|disabled|unselectable/i.test(parentCls)) continue;
      if (dEl.getAttribute?.('aria-disabled') === 'true') continue;
      const txt = cleanText(dEl.innerText || dEl.textContent || '');
      if (txt === dayStr) {
        picked = dEl;
        break;
      }
    }
    if (!picked) return false;
    triggerElementClick(picked);
    await sleep(350);
    const check = verifyLiveBidOfferDate(collectAccessibleDocs(document), targetDateObj, preferDayFirst, 'input');
    return Boolean(check.matched);
  }

  function verifyLiveBidOfferDate(docsList, targetDateObj, preferDayFirst, controlKind) {
    if (controlKind === 'select') {
      const selInfo = findBidOfferDateSelectControl(docsList, targetDateObj, preferDayFirst);
      if (!selInfo) return { matched: false, actualDate: '' };
      const curOpt =
        selInfo.sel.options && selInfo.sel.selectedIndex >= 0
          ? selInfo.sel.options[selInfo.sel.selectedIndex]
          : null;
      const curLabel = cleanText(curOpt ? curOpt.textContent || '' : '');
      const curVal = cleanText(curOpt ? curOpt.value || '' : selInfo.sel.value || '');
      const matched =
        doesTextMatchTargetDate(curLabel, targetDateObj, preferDayFirst) ||
        doesTextMatchTargetDate(curVal, targetDateObj, preferDayFirst);
      return { matched, actualDate: curLabel || curVal };
    }
    if (controlKind === 'input') {
      const inpInfo = findBidOfferDateInputControl(docsList);
      if (!inpInfo) return { matched: false, actualDate: '' };
      const curVal = cleanText(inpInfo.el.value || '');
      const dayFirst = inferInputDayFirst(inpInfo.el, preferDayFirst);
      const matched = doesTextMatchTargetDate(curVal, targetDateObj, dayFirst);
      return { matched, actualDate: curVal };
    }
    if (controlKind === 'clickable') {
      const el = findClickableTargetDateEl(docsList, targetDateObj, preferDayFirst);
      if (!el) return { matched: false, actualDate: '' };
      const txt = cleanText(el.innerText || el.textContent || el.getAttribute?.('data-date') || '');
      return { matched: isPortalTabOrSubTabSelected(el), actualDate: txt };
    }
    return { matched: false, actualDate: '' };
  }

  const ROW_UNSAFE_ACTION_RE =
    /\b(upload|delete|remove|export|download|print|filter|submit|save|cancel|close|logout|logoff|popup|modal|help)\b/i;

  const PRIMARY_DATE_COL_RE =
    /\b(start(?:\s*(?:date|time))?|delivery|trading|target|bid|offer|forecast|nomination|effective|market\s*date|for\s*date|trade\s*date|bid\s*date|date)\b/i;
  const SECONDARY_DATE_COL_RE =
    /\b(upload|submit|submission|created|updated|modified|timestamp|entry|received|posted|last\s*change|saved|process(?:ed)?|validat|time\s*stamp)\b/i;

  function parseRgbColor(raw) {
    const m = String(raw || '').match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
    if (!m) return null;
    const a = m[4] === undefined ? 1 : Number(m[4]);
    if (!Number.isFinite(a) || a <= 0.01) return null;
    return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a };
  }

  function isNonNeutralHighlightColor(raw) {
    const c = parseRgbColor(raw);
    if (!c) return false;
    const max = Math.max(c.r, c.g, c.b);
    const min = Math.min(c.r, c.g, c.b);
    // White / neutral gray zebra stripes have nearly equal R/G/B channels
    return max - min >= 14;
  }

  function getEffectiveRowBg(tr, win) {
    try {
      const trBg = String(win.getComputedStyle(tr).backgroundColor || '').trim();
      if (parseRgbColor(trBg)) return trBg;
      const cells = Array.from(tr.querySelectorAll('td')).filter((td) => isVisible(td));
      const counts = new Map();
      for (const td of cells) {
        const bg = String(win.getComputedStyle(td).backgroundColor || '').trim();
        if (parseRgbColor(bg)) counts.set(bg, (counts.get(bg) || 0) + 1);
      }
      let bestBg = '';
      let bestCount = 0;
      for (const [bg, cnt] of counts.entries()) {
        if (cnt > bestCount) {
          bestBg = bg;
          bestCount = cnt;
        }
      }
      if (bestBg && bestCount >= Math.max(1, Math.floor(cells.length / 2))) return bestBg;
    } catch {}
    return '';
  }

  function getRowVisualSignature(tr) {
    if (!tr) return '';
    try {
      const win = (tr.ownerDocument && tr.ownerDocument.defaultView) || window;
      const cls = String(tr.className || '')
        .replace(/\b\S*hover\S*\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
      const aria = String(tr.getAttribute?.('aria-selected') || '');
      const ds = String(tr.getAttribute?.('data-selected') || '');
      const radio = tr.querySelector?.('input[type="radio"]:checked, input[type="checkbox"]:checked') ? '1' : '0';
      const bg = getEffectiveRowBg(tr, win);
      const firstTd = tr.querySelector?.('td');
      const tdCls = firstTd
        ? String(firstTd.className || '')
            .replace(/\b\S*hover\S*\b/gi, '')
            .replace(/\s+/g, ' ')
            .trim()
        : '';
      return `${cls}|${aria}|${ds}|${radio}|${bg}|${tdCls}`;
    } catch {
      return '';
    }
  }

  function parseHeaderRowInfo(headerRow) {
    const kinds = [];
    const headers = [];
    let startColIdx = -1;
    let startExact = false;
    let statusColIdx = -1;
    let hasStatus = false;
    let hasStart = false;
    let extraSigCount = 0;

    if (!headerRow) {
      return { kinds, headers, startColIdx, statusColIdx, isBidListSignature: false };
    }
    const cells = Array.from(headerRow.children || []).filter((c) => c.tagName === 'TH' || c.tagName === 'TD');
    let colIdx = 0;
    for (const cell of cells) {
      const span = Math.max(1, parseInt(cell.getAttribute?.('colspan') || '1', 10) || 1);
      const hTxt = cleanText(cell.innerText || cell.textContent || '');
      let kind = 'neutral';
      const hasStrongPrimary = /\b(start|delivery|trading|forecast|nomination|effective|target\s*date|market\s*date)\b/i.test(hTxt);
      if (SECONDARY_DATE_COL_RE.test(hTxt) && !hasStrongPrimary) kind = 'secondary_date';
      else if (PRIMARY_DATE_COL_RE.test(hTxt)) kind = 'primary_date';

      if (/^status$/i.test(hTxt) || /\bstatus\b/i.test(hTxt)) {
        hasStatus = true;
        if (statusColIdx < 0 || /^status$/i.test(hTxt)) statusColIdx = colIdx;
      }
      if (/^start(?:\s*(?:date|time))?$/i.test(hTxt)) {
        hasStart = true;
        startColIdx = colIdx;
        startExact = true;
      } else if (!startExact && /\bstart\b/i.test(hTxt) && !/\b(restart|upload|submit|submission)\b/i.test(hTxt)) {
        hasStart = true;
        if (startColIdx < 0) startColIdx = colIdx;
      }
      if (/\b(type|resource|bid\s*id|ramp|en|submission\s*source|source)\b/i.test(hTxt)) {
        extraSigCount++;
      }

      for (let k = 0; k < span; k++) {
        kinds[colIdx] = kind;
        headers[colIdx] = hTxt;
        colIdx++;
      }
    }
    const isBidListSignature = hasStatus && hasStart && extraSigCount >= 1;
    return { kinds, headers, startColIdx, statusColIdx, isBidListSignature };
  }

  function findHeaderRowInTable(tbl) {
    if (!tbl) return null;
    const theadRows = Array.from(tbl.querySelectorAll?.('thead tr') || []);
    for (const tr of theadRows) {
      if (tr.querySelector?.('table')) continue;
      const info = parseHeaderRowInfo(tr);
      if (info.isBidListSignature) return tr;
    }
    if (theadRows.length > 0 && !theadRows[0].querySelector?.('table')) {
      return theadRows[0];
    }
    const scanRows = Array.from(tbl.rows || []).slice(0, 6);
    let fallbackHeader = null;
    for (const tr of scanRows) {
      if (tr.querySelector?.('table')) continue;
      const ths = tr.querySelectorAll?.('th') || [];
      const tds = Array.from(tr.querySelectorAll?.('td') || []);
      const cells = ths.length >= 2 ? Array.from(ths) : tds;
      if (cells.length < 2) continue;
      const parsed = parseHeaderRowInfo(tr);
      if (parsed.isBidListSignature) return tr;
      if (
        !fallbackHeader &&
        (ths.length >= 2 ||
          (tds.some((td) => /\b(date|status|start|valid|bid|offer|resource|type|delivery|trading)\b/i.test(cleanText(td.innerText || td.textContent || ''))) &&
            !tds.some((td) => STRICT_DATE_LIKE_RE.test(cleanText(td.innerText || td.textContent || '')))))
      ) {
        fallbackHeader = tr;
      }
    }
    return fallbackHeader;
  }

  function getTableHeaderInfo(tbl) {
    const empty = { kinds: [], headers: [], startColIdx: -1, statusColIdx: -1, isBidListSignature: false };
    try {
      const ownHeader = findHeaderRowInTable(tbl);
      if (ownHeader) {
        const ownInfo = parseHeaderRowInfo(ownHeader);
        if (ownInfo.isBidListSignature || ownInfo.startColIdx >= 0 || ownInfo.kinds.length >= 2) {
          if (ownInfo.isBidListSignature) return ownInfo;
          // Check if a split fixed-header sibling table right above has the Bid List signature
          let cur = tbl.previousElementSibling;
          let steps = 0;
          while (cur && steps < 4) {
            const sibTables = cur.tagName === 'TABLE' ? [cur] : Array.from(cur.querySelectorAll?.('table') || []);
            for (const st of sibTables) {
              const sh = findHeaderRowInTable(st);
              if (sh) {
                const sInfo = parseHeaderRowInfo(sh);
                if (sInfo.isBidListSignature) return sInfo;
              }
            }
            cur = cur.previousElementSibling;
            steps++;
          }
          return ownInfo;
        }
      }
      // Split fixed-header table: header <table> is in a preceding sibling or parent's preceding sibling
      const containers = [tbl, tbl.parentElement, tbl.parentElement?.parentElement].filter(Boolean);
      for (const box of containers) {
        let prev = box.previousElementSibling;
        let steps = 0;
        while (prev && steps < 4) {
          const sibTables = prev.tagName === 'TABLE' ? [prev] : Array.from(prev.querySelectorAll?.('table') || []);
          for (const st of sibTables) {
            const sh = findHeaderRowInTable(st);
            if (sh) {
              const sInfo = parseHeaderRowInfo(sh);
              if (sInfo.isBidListSignature) return sInfo;
            }
          }
          prev = prev.previousElementSibling;
          steps++;
        }
      }
    } catch {}
    return empty;
  }

  function getTableHeaderColumnKinds(tbl) {
    return getTableHeaderInfo(tbl).kinds;
  }

  function invokeElementOrRowAction(el) {
    if (!el || isUnsafePopupElement(el)) return false;
    const rawOnclick = String(el.getAttribute?.('onclick') || '');
    const rawHref = String(el.getAttribute?.('href') || '');
    const doc = el.ownerDocument || document;
    const win = doc.defaultView || window;
    const pageEl = el.wrappedJSObject || el;

    // 1. If explicit display_sendAction onclick exists, run page onclick / safe parsed args (NEVER fall back to upload dialog args!)
    if (/display_sendAction\s*\(/i.test(rawOnclick)) {
      const res = invokeIemopUploadDialog(el, false);
      if (res && res.ok) return true;
    }

    // 2. Dispatch ONE natural bubbling pointer/mouse click sequence (pointerdown -> mousedown -> pointerup -> mouseup -> click)
    // so DOM onmousedown/onclick handlers and delegated listeners fire exactly once instead of double/triple toggling the row.
    const dispatched = dispatchPageMouseClick(el);
    if (dispatched && !/^javascript:/i.test(rawHref)) {
      return true;
    }

    // 3. Fallback: direct pageEl.onclick if mouse dispatch failed
    if (!dispatched && typeof pageEl.onclick === 'function') {
      try {
        const evt = new win.MouseEvent('click', { bubbles: true, cancelable: true, view: win, button: 0, buttons: 0, detail: 1 });
        pageEl.onclick.call(pageEl, evt);
        return true;
      } catch {}
    }

    // 4. Native click for javascript: links or when dispatch did not succeed
    try {
      if (typeof pageEl.click === 'function') {
        pageEl.click();
        return true;
      }
    } catch {}
    return dispatched;
  }

  function isDateRowExplicitlySelected(tr) {
    if (!tr) return false;
    const EXPLICIT_ACTIVE_RE = /Selected|row[-_]?selected|is[-_]?selected|ui-state-active/i;
    try {
      if (tr.getAttribute?.('aria-selected') === 'true') return true;
      if (tr.getAttribute?.('data-selected') === 'true') return true;
      if (tr.querySelector?.('input[type="radio"]:checked')) return true;
      if (hasActiveClassToken(tr.className || '', EXPLICIT_ACTIVE_RE)) return true;
      const cells = tr.querySelectorAll?.('td') || [];
      for (const td of cells) {
        if (td.getAttribute?.('aria-selected') === 'true') return true;
        if (hasActiveClassToken(td.className || '', EXPLICIT_ACTIVE_RE)) return true;
      }
    } catch {}
    return false;
  }

  function getDetailPanelSignature(docsList, anchorRect) {
    if (!anchorRect) return '';
    try {
      const chunks = [];
      for (const d of docsList) {
        const els = d.querySelectorAll('table, [role="tabpanel"], div');
        for (const el of els) {
          if (!isVisible(el)) continue;
          const r = getTopViewportRect(el);
          if (!r || r.top < anchorRect.bottom - 10) continue;
          if (r.height < 24 || r.width < 120) continue;
          const rawTxt = cleanText(el.innerText || el.textContent || '');
          const txt = rawTxt
            .replace(/\b\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?\b/gi, '')
            .replace(/\s+/g, ' ')
            .trim();
          if (txt && txt.length >= 6 && txt.length <= 260) {
            chunks.push(txt);
            if (chunks.length >= 12) break;
          }
        }
        if (chunks.length >= 12) break;
      }
      return chunks.join('||').slice(0, 600);
    } catch {
      return '';
    }
  }

  function isDateRowSelected(tr) {
    if (!tr) return false;
    const ROW_ACTIVE_RE =
      /Selected|row[-_]?on|row[-_]?selected|is[-_]?active|is[-_]?selected|\bactive\b|\bcurrent\b|\bhighlight\b|ui-state-active|ui-state-highlight/i;
    try {
      if (isDateRowExplicitlySelected(tr)) return true;
      if (hasActiveClassToken(tr.className || '', ROW_ACTIVE_RE)) return true;
      const cells = tr.querySelectorAll?.('td') || [];
      for (const td of cells) {
        if (hasActiveClassToken(td.className || '', ROW_ACTIVE_RE)) return true;
      }
      // Compare effective background (tr OR majority td) safely without zebra-stripe / 2-row false positives
      const tbody = tr.parentElement;
      if (tbody && tbody.children && tbody.children.length >= 2) {
        const win = (tr.ownerDocument && tr.ownerDocument.defaultView) || window;
        const sibRows = Array.from(tbody.children).filter(
          (sib) => sib && sib.tagName === 'TR' && isVisible(sib) && sib.querySelector?.('td')
        );
        if (sibRows.length >= 2) {
          const myBg = getEffectiveRowBg(tr, win);
          const bgCounts = new Map();
          for (const sib of sibRows) {
            if (sib === tr) continue;
            const bg = getEffectiveRowBg(sib, win);
            bgCounts.set(bg, (bgCounts.get(bg) || 0) + 1);
          }
          if (myBg && !bgCounts.has(myBg)) {
            const myNonNeutral = isNonNeutralHighlightColor(myBg);
            if (sibRows.length === 2) {
              const otherBg = Array.from(bgCounts.keys())[0] || '';
              // In a 2-row table, ONLY treat as selected if this row has a colored highlight and the other is neutral
              if (myNonNeutral && !isNonNeutralHighlightColor(otherBg)) {
                return true;
              }
            } else {
              // In 3+ rows, require either a non-neutral highlight OR a clear majority baseline among siblings
              const maxSibCount = Math.max(0, ...Array.from(bgCounts.values()));
              if (myNonNeutral || maxSibCount >= 2) {
                return true;
              }
            }
          }
        }
      }
    } catch {}
    return false;
  }

  function extractRowDateCellAndStatus(tr, targetDateObj, preferDayFirst, headerInfoOrKinds) {
    const headerInfo = Array.isArray(headerInfoOrKinds)
      ? { kinds: headerInfoOrKinds, startColIdx: -1, statusColIdx: -1, isBidListSignature: false }
      : headerInfoOrKinds || { kinds: [], startColIdx: -1, statusColIdx: -1, isBidListSignature: false };
    const colKinds = headerInfo.kinds || [];
    const strictStartCol = headerInfo.isBidListSignature && headerInfo.startColIdx >= 0 ? headerInfo.startColIdx : -1;
    const statusCol = headerInfo.statusColIdx >= 0 ? headerInfo.statusColIdx : -1;

    let dateCell = null;
    let dateLabel = '';
    let dateColKind = 'neutral';
    let anyDateLabel = '';
    let exactValid = false;
    let hasValidWord = false;
    let hasInvalidWord = false;
    let statusChecked = false;
    const matchedCells = [];

    const cells = tr.children
      ? Array.from(tr.children).filter((c) => c.tagName === 'TD')
      : tr.querySelectorAll
        ? Array.from(tr.querySelectorAll('td'))
        : [];
    let colIdx = 0;
    for (let i = 0; i < cells.length; i++) {
      const td = cells[i];
      const span = Math.max(1, parseInt(td.getAttribute?.('colspan') || '1', 10) || 1);
      const cellStartCol = colIdx;
      const cellEndCol = colIdx + span - 1;
      colIdx += span;
      if (!isVisible(td)) continue;
      const inp = td.querySelector?.('input[type="text"], input[type="date"]');
      const txt = cleanText(td.innerText || td.textContent || (inp ? inp.value : '') || '');
      const dataDate = cleanText(td.getAttribute?.('data-date') || '');
      const title = cleanText(td.getAttribute?.('title') || '');
      const imgEl = td.querySelector?.('img[alt], img[title]');
      const imgMeta = imgEl
        ? cleanText(`${imgEl.getAttribute('alt') || ''} ${imgEl.getAttribute('title') || ''}`)
        : '';
      const statusMeta = `${txt} ${title} ${imgMeta}`.trim();
      const cellMeta = `${txt} ${dataDate} ${title}`.trim();
      const kind = colKinds[cellStartCol] || 'neutral';
      const isStartCell = strictStartCol >= 0 && cellStartCol <= strictStartCol && strictStartCol <= cellEndCol;
      const isStatusCell = statusCol >= 0 && cellStartCol <= statusCol && statusCol <= cellEndCol;

      if (statusCol >= 0) {
        if (isStatusCell) {
          statusChecked = true;
          if (/^valid(?:ated)?$/i.test(txt) || /^valid(?:ated)?$/i.test(imgMeta) || /^valid(?:ated)?$/i.test(title)) {
            exactValid = true;
          }
          if (/\binvalid\b/i.test(statusMeta)) hasInvalidWord = true;
          else if (/\bvalid(?:ated)?\b/i.test(statusMeta)) hasValidWord = true;
        }
      } else {
        if (/^valid(?:ated)?$/i.test(txt) || /^valid(?:ated)?$/i.test(imgMeta) || /^valid(?:ated)?$/i.test(title)) {
          exactValid = true;
        }
        if (/\binvalid\b/i.test(statusMeta)) hasInvalidWord = true;
        else if (/\bvalid(?:ated)?\b/i.test(statusMeta)) hasValidWord = true;
      }

      if (strictStartCol >= 0) {
        if (isStartCell) {
          if (txt || dataDate || title) {
            anyDateLabel = txt || dataDate || title;
          }
          const cellMatched =
            doesTextMatchTargetDate(txt, targetDateObj, preferDayFirst) ||
            doesTextMatchTargetDate(dataDate, targetDateObj, preferDayFirst) ||
            doesTextMatchTargetDate(title, targetDateObj, preferDayFirst);
          if (cellMatched) {
            matchedCells.push({ td, label: txt || dataDate || title, kind: 'primary_date', idx: cellStartCol });
          }
        }
      } else {
        if (!anyDateLabel && STRICT_DATE_LIKE_RE.test(cellMeta) && txt.length <= 64 && kind !== 'secondary_date') {
          anyDateLabel = txt || dataDate;
        }
        const cellMatched =
          doesTextMatchTargetDate(txt, targetDateObj, preferDayFirst) ||
          doesTextMatchTargetDate(dataDate, targetDateObj, preferDayFirst) ||
          doesTextMatchTargetDate(title, targetDateObj, preferDayFirst);
        if (cellMatched) {
          matchedCells.push({ td, label: txt || dataDate || title, kind, idx: cellStartCol });
        }
      }
    }

    if (matchedCells.length > 0) {
      const rank = (k) => (k === 'primary_date' ? 3 : k === 'neutral' ? 2 : 0);
      matchedCells.sort((a, b) => rank(b.kind) - rank(a.kind) || a.idx - b.idx);
      const best = matchedCells[0];
      dateCell = best.td;
      dateLabel = best.label;
      dateColKind = best.kind;
    }

    if (!anyDateLabel && strictStartCol < 0) {
      for (const td of cells) {
        if (!isVisible(td)) continue;
        const txt = cleanText(td.innerText || td.textContent || '');
        if (STRICT_DATE_LIKE_RE.test(txt) && txt.length <= 64) {
          anyDateLabel = txt;
          break;
        }
      }
    }

    const isValidRow = exactValid || (hasValidWord && !hasInvalidWord);
    return {
      dateCell,
      dateLabel,
      dateColKind,
      anyDateLabel,
      exactValid,
      isValidRow,
      hasInvalidWord,
      matchedStartCol: strictStartCol >= 0,
      statusChecked,
    };
  }

  function findUploadAnchorBtn(docsList, savedUploadSelector) {
    return (
      findClickableBySelector(docsList, savedUploadSelector) ||
      findIemopUploadIcon(docsList) ||
      findClickableByPattern(docsList, UPLOAD_BTN_RE, true) ||
      null
    );
  }

  function hasMultiDateNestedTable(tr) {
    if (!tr || !tr.querySelectorAll) return false;
    const nested = tr.querySelectorAll('table');
    if (!nested || nested.length === 0) return false;
    for (const nt of nested) {
      let dateRows = 0;
      for (const ntr of Array.from(nt.rows || [])) {
        const txt = cleanText(ntr.innerText || ntr.textContent || '');
        if (txt && txt.length <= 160 && STRICT_DATE_LIKE_RE.test(txt)) {
          dateRows++;
          if (dateRows >= 2) return true;
        }
      }
    }
    return false;
  }

  function inferDayFirstFromTable(tbl, fallbackDayFirst) {
    let dayFirstVotes = 0;
    let monthFirstVotes = 0;
    try {
      const txt = String(tbl?.innerText || tbl?.textContent || '').slice(0, 6000);
      const matches = txt.match(/\b(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})\b/g) || [];
      for (const m of matches) {
        const p = m.split(/[-/]/).map(Number);
        if (p[0] > 12 && p[1] <= 12) dayFirstVotes++;
        else if (p[1] > 12 && p[0] <= 12) monthFirstVotes++;
      }
    } catch {}
    if (dayFirstVotes === monthFirstVotes) return Boolean(fallbackDayFirst);
    return dayFirstVotes > monthFirstVotes;
  }

  function findBidOfferValidDateRows(docsList, targetDateObj, preferDayFirst, uploadBtn) {
    const matchingRows = [];
    const allValidRows = [];
    const allBidListDateLabels = [];
    let bestTable = null;
    let bestTableScore = -1;
    let bestAnchoredTable = null;
    let bestAnchoredScore = -1;
    let bestSignatureTable = null;
    let bestSignatureScore = -1;
    let bestSignatureHeader = null;
    let visibleTableCount = 0;
    let dateTableCount = 0;
    let divRowCount = 0;

    const uploadRect = uploadBtn ? getTopViewportRect(uploadBtn) : null;
    const uploadId = uploadBtn ? String(uploadBtn.id || '').trim() : '';
    const masterPrefix = uploadId
      ? uploadId.replace(/_(UPLOAD|FILTER|EXPORT|IMPORT|REFRESH|ADD|NEW|DELETE|EDIT|BTN|BUTTON|ICON)$/i, '')
      : '';

    for (const d of docsList) {
      try {
        divRowCount += d.querySelectorAll('[role="row"]').length;
      } catch {}
      let tables = [];
      try {
        tables = Array.from(d.querySelectorAll('table'));
      } catch {
        continue;
      }
      for (const tbl of tables) {
        if (!isVisible(tbl)) continue;
        visibleTableCount++;
        const tblId = String(tbl.id || '').trim();
        const tblMeta = cleanText(
          `${tblId} ${tbl.name || ''} ${typeof tbl.className === 'string' ? tbl.className : ''}`
        );
        const rows = Array.from(tbl.rows || []);
        if (rows.length === 0) continue;
        const tblRect = getTopViewportRect(tbl);

        const headerInfo = getTableHeaderInfo(tbl);
        const isBidListSig = Boolean(headerInfo.isBidListSignature && headerInfo.startColIdx >= 0);

        // Score how strongly this table is the Bid List (Status / Start / Type / Resource / Bid ID / ...)
        let anchorScore = isBidListSig ? 900 : 0;
        if (masterPrefix && tblId) {
          if (tblId.toLowerCase() === masterPrefix.toLowerCase()) anchorScore += 420;
          else if (
            tblId.toLowerCase().startsWith(masterPrefix.toLowerCase()) &&
            !/(upload|filter|toolbar|menu|header)/i.test(tblId)
          ) {
            anchorScore += 280;
          }
        }
        if (uploadRect && tblRect) {
          const horizOverlap =
            tblRect.right >= uploadRect.left - 120 && tblRect.left <= uploadRect.right + 1100;
          if (horizOverlap && tblRect.top >= uploadRect.top - 24 && tblRect.top <= uploadRect.bottom + 600) {
            anchorScore += 240;
          } else if (tblRect.bottom < uploadRect.top - 20 && anchorScore < 200) {
            anchorScore -= 180;
          }
        }
        const isAnchoredBidList = anchorScore >= 220;

        const tablePreferDayFirst = inferDayFirstFromTable(tbl, preferDayFirst);
        const tblValidRows = [];
        const tblDateLabels = [];
        let tblAnyDateCount = 0;

        for (const tr of rows) {
          if (!isVisible(tr)) continue;
          if (hasMultiDateNestedTable(tr)) continue;
          if (!tr.querySelector || !tr.querySelector('td')) continue;
          if (tr.closest && tr.closest('thead')) continue;
          const info = extractRowDateCellAndStatus(tr, targetDateObj, tablePreferDayFirst, headerInfo);
          if (info.anyDateLabel && (!isBidListSig || STRICT_DATE_LIKE_RE.test(info.anyDateLabel))) {
            tblAnyDateCount++;
            tblDateLabels.push(info.anyDateLabel);
          }
          if (info.isValidRow && info.anyDateLabel) {
            tblValidRows.push({ tr, tbl, isBidListSig, ...info });
          }
          if (info.dateCell) {
            let score = 0;
            if (isBidListSig) score += 900;
            if (isAnchoredBidList) score += 260;
            score += Math.max(-180, Math.min(300, anchorScore));
            if (info.exactValid) score += 500;
            else if (info.isValidRow) score += 320;
            else if (info.hasInvalidWord) score -= 300;
            if (info.dateColKind === 'primary_date') score += 220;
            else if (info.dateColKind === 'secondary_date') score -= 260;
            if (/NewMaster|master|bid|offer|list|grid/i.test(tblMeta)) score += 140;
            if (
              tr.getAttribute?.('onclick') ||
              tr.getAttribute?.('onmousedown') ||
              info.dateCell.getAttribute?.('onclick') ||
              info.dateCell.getAttribute?.('onmousedown')
            ) {
              score += 70;
            }
            if (info.dateCell.querySelector?.('a, button, input[type="radio"]')) score += 50;
            if (isDateRowSelected(tr)) score += 25;
            matchingRows.push({ tr, tbl, tblMeta, isBidListSig, isAnchoredBidList, ...info, score });
          }
        }

        if (tblAnyDateCount >= 1) {
          dateTableCount++;
        }

        if (isBidListSig && tblAnyDateCount >= 1) {
          const sigTotal = anchorScore + tblValidRows.length * 25 + tblAnyDateCount * 10;
          if (sigTotal > bestSignatureScore) {
            bestSignatureScore = sigTotal;
            bestSignatureTable = tbl;
            bestSignatureHeader = headerInfo;
          }
          for (const lbl of tblDateLabels) allBidListDateLabels.push(lbl);
        }

        if (isAnchoredBidList && tblAnyDateCount >= 1) {
          const aTotal = anchorScore + tblValidRows.length * 25 + tblAnyDateCount * 10;
          if (aTotal > bestAnchoredScore) {
            bestAnchoredScore = aTotal;
            bestAnchoredTable = tbl;
          }
          for (const lbl of tblDateLabels) allBidListDateLabels.push(lbl);
        }

        if (tblValidRows.length > 0 && tblAnyDateCount >= 1) {
          let tScore = tblValidRows.length * 10 + tblAnyDateCount * 5 + Math.max(0, anchorScore);
          if (/NewMaster|master|bid|offer|list|grid/i.test(tblMeta)) tScore += 150;
          if (tScore > bestTableScore) {
            bestTableScore = tScore;
            bestTable = tbl;
          }
          for (const vr of tblValidRows) allValidRows.push(vr);
        }
      }
    }

    matchingRows.sort((a, b) => b.score - a.score);
    // Strict priority: exact Bid List signature table (Status + Start + ...) matching Start column date
    const bestValidMatch =
      matchingRows.find((r) => r.isBidListSig && r.isValidRow) ||
      matchingRows.find((r) => r.isBidListSig && !r.hasInvalidWord) ||
      matchingRows.find((r) => r.isBidListSig) ||
      (bestSignatureTable
        ? null
        : matchingRows.find((r) => r.isAnchoredBidList && r.isValidRow && r.dateColKind !== 'secondary_date') ||
          matchingRows.find((r) => r.isValidRow && r.dateColKind !== 'secondary_date') ||
          matchingRows.find((r) => r.isAnchoredBidList && !r.hasInvalidWord && r.dateColKind !== 'secondary_date') ||
          matchingRows.find((r) => r.isAnchoredBidList && r.dateColKind !== 'secondary_date') ||
          matchingRows.find((r) => r.isValidRow) ||
          null);

    const effectiveTable = bestSignatureTable || bestAnchoredTable || bestTable;
    const validDateLabels = Array.from(
      new Set(
        bestSignatureTable
          ? allBidListDateLabels.filter(Boolean)
          : [...allValidRows.map((r) => r.anyDateLabel), ...allBidListDateLabels].filter(Boolean)
      )
    ).slice(0, 8);

    // Check which row (if any) in the Bid List table is genuinely selected
    let selectedRowInfo = null;
    if (effectiveTable) {
      const effDayFirst = inferDayFirstFromTable(effectiveTable, preferDayFirst);
      const effHeaderInfo = bestSignatureTable === effectiveTable && bestSignatureHeader
        ? bestSignatureHeader
        : getTableHeaderInfo(effectiveTable);
      for (const tr of Array.from(effectiveTable.rows || [])) {
        if (!isVisible(tr) || hasMultiDateNestedTable(tr) || !tr.querySelector?.('td')) continue;
        if (isDateRowSelected(tr)) {
          const info = extractRowDateCellAndStatus(tr, targetDateObj, effDayFirst, effHeaderInfo);
          selectedRowInfo = {
            tr,
            label: info.dateLabel || info.anyDateLabel || '',
            matchesTarget: Boolean(info.dateCell && info.dateColKind !== 'secondary_date'),
            isValidRow: info.isValidRow,
          };
          break;
        }
      }
    }

    return {
      hasValidTable: allValidRows.length > 0 || Boolean(bestSignatureTable) || Boolean(bestAnchoredTable),
      hasAnchoredBidList: Boolean(bestAnchoredTable),
      isBidListTable: Boolean(bestSignatureTable),
      bestTable: effectiveTable,
      matchRow: bestValidMatch,
      anyMatchRow: matchingRows[0] || null,
      validDateLabels,
      selectedRowInfo,
      diag: {
        uploadBtnId: uploadId || (uploadBtn ? uploadBtn.tagName : 'none'),
        visibleTableCount,
        dateTableCount,
        divRowCount,
        bidListSig: bestSignatureTable ? `Y(start=${bestSignatureHeader?.startColIdx},status=${bestSignatureHeader?.statusColIdx})` : 'N',
        anchoredTableId: bestAnchoredTable ? bestAnchoredTable.id || bestAnchoredTable.tagName : 'none',
        bestTableId: effectiveTable ? effectiveTable.id || effectiveTable.tagName : 'none',
      },
    };
  }

  function buildValidRowClickTargets(tr, dateCell) {
    const out = [];
    const seen = new Set();
    const isSafeInner = (el) => {
      if (!el || isUnsafePopupElement(el)) return false;
      const meta = cleanText(
        `${el.id || ''} ${el.name || ''} ${el.getAttribute?.('title') || ''} ${el.getAttribute?.('alt') || ''} ${el.getAttribute?.('aria-label') || ''}`
      );
      return !ROW_UNSAFE_ACTION_RE.test(meta);
    };
    const add = (el, skipActionFilter = false) => {
      if (!el || seen.has(el) || !isVisible(el) || isUnsafePopupElement(el)) return;
      if (!skipActionFilter && !isSafeInner(el)) return;
      seen.add(el);
      out.push(el);
    };
    if (tr) {
      const radio = tr.querySelector?.('input[type="radio"]');
      if (radio) add(radio, false);
    }
    if (dateCell) {
      const innerInteractive = dateCell.querySelector?.('a, button, span[onclick], div[onclick], span[onmousedown]');
      if (innerInteractive) add(innerInteractive, false);
      if (dateCell.getAttribute?.('onclick') || dateCell.getAttribute?.('onmousedown')) {
        add(dateCell, true);
      }
    }
    if (tr && (tr.getAttribute?.('onclick') || tr.getAttribute?.('onmousedown'))) {
      add(tr, true);
    }
    if (dateCell) add(dateCell, true);
    if (tr) {
      add(tr, true);
      // Fallback: any cell with explicit onclick/onmousedown or non-action link in the row
      try {
        for (const td of Array.from(tr.querySelectorAll('td'))) {
          if (td === dateCell) continue;
          if (td.getAttribute?.('onclick') || td.getAttribute?.('onmousedown')) {
            add(td, false);
          } else {
            const link = td.querySelector?.('a, span[onclick]');
            if (link) add(link, false);
          }
        }
      } catch {}
    }
    return out;
  }

  async function waitForBidOfferControlsReady(targetDateObj, preferDayFirst, savedUploadSelector, maxMs = 5500) {
    const deadline = Date.now() + maxMs;
    const startedAt = Date.now();
    while (Date.now() < deadline) {
      const curDocs = collectAccessibleDocs(document);
      if (hasLoginOrSessionError(curDocs)) {
        return { docs: curDocs, loginRequired: true };
      }
      const uploadBtn = findUploadAnchorBtn(curDocs, savedUploadSelector);
      const validRows = findBidOfferValidDateRows(curDocs, targetDateObj, preferDayFirst, uploadBtn);
      if (validRows.matchRow) {
        await sleep(160);
        return { docs: collectAccessibleDocs(document), loginRequired: false };
      }
      const hasSelect = Boolean(findBidOfferDateSelectControl(curDocs, targetDateObj, preferDayFirst));
      const hasInput = Boolean(findBidOfferDateInputControl(curDocs));
      const hasClickable = Boolean(findClickableTargetDateEl(curDocs, targetDateObj, preferDayFirst));
      const elapsed = Date.now() - startedAt;
      // Give the Bid List under Upload Bid a brief window to finish loading before settling on fallback controls
      if ((validRows.hasValidTable && elapsed >= 1400) || ((hasSelect || hasInput || hasClickable) && elapsed >= 1800)) {
        await sleep(180);
        return { docs: collectAccessibleDocs(document), loginRequired: false };
      }
      await sleep(250);
    }
    return { docs: collectAccessibleDocs(document), loginRequired: false };
  }

  async function prepareBidOfferNominationView(targetDateStr) {
    let docs = collectAccessibleDocs(document);
    if (hasLoginOrSessionError(docs)) {
      return {
        ok: true,
        loginRequired: true,
        switchedBidOffer: false,
        dateApplied: '',
        actualDate: '',
        dateMatched: false,
        switchedNomination: false,
        nominationFound: false,
        nominationSelected: false,
        errorCode: 'login_required',
        method: 'login_required',
      };
    }

    // Step 1: Ensure Bid/Offer main tab is active using saved Upload Bid selector (identical to Upload File)
    const saved = await getSavedSelectors();
    const savedUploadSelector = saved.uploadIconSelector || '';
    const bidRes = await ensureBidOfferTab(savedUploadSelector);
    const targetSpec = resolveComplianceTargetSpec(targetDateStr, '');
    const targetDateObj = targetSpec.dateObj;
    const expectedIso = [
      targetDateObj.getFullYear(),
      String(targetDateObj.getMonth() + 1).padStart(2, '0'),
      String(targetDateObj.getDate()).padStart(2, '0'),
    ].join('-');
    const initialPreferDayFirst = inferDayFirstFromDocs(collectAccessibleDocs(document));

    const ready = await waitForBidOfferControlsReady(
      targetDateObj,
      initialPreferDayFirst,
      savedUploadSelector,
      bidRes.switched ? 6000 : 4500
    );
    docs = ready.docs;
    if (ready.loginRequired || hasLoginOrSessionError(docs)) {
      return {
        ok: true,
        loginRequired: true,
        switchedBidOffer: Boolean(bidRes.switched),
        dateApplied: '',
        actualDate: '',
        dateMatched: false,
        switchedNomination: false,
        nominationFound: false,
        nominationSelected: false,
        errorCode: 'login_required',
        method: 'login_required',
      };
    }

    // Step 2: Locate the Upload Bid button and select the matching date row from the Bid List directly below it
    const preferDayFirst = inferDayFirstFromDocs(docs);
    let dateApplied = '';
    let actualDate = '';
    let dateMatched = false;
    let dateControlKind = '';
    let dateControlRect = null;
    let datePanelRect = null;
    let dateChanged = false;
    let errorCode = '';
    let errorMessage = '';

    const uploadAnchorBtn = findUploadAnchorBtn(docs, savedUploadSelector);
    const validRowsInfo = findBidOfferValidDateRows(docs, targetDateObj, preferDayFirst, uploadAnchorBtn);
    const selInfo = findBidOfferDateSelectControl(docs, targetDateObj, preferDayFirst);
    const inpInfo = findBidOfferDateInputControl(docs);
    const clickableDateEl = findClickableTargetDateEl(docs, targetDateObj, preferDayFirst);

    // Whenever the Upload Bid button OR a Valid-rows Bid List table exists under Bid/Offer,
    // NEVER silently bypass the Bid List via a stray <input>, <select>, or static clickable element!
    const chosenKind = validRowsInfo.matchRow
      ? 'valid_row'
      : validRowsInfo.hasValidTable || Boolean(uploadAnchorBtn)
        ? 'valid_row_missing'
        : selInfo && selInfo.matchOpt
          ? 'select'
          : clickableDateEl
            ? 'clickable'
            : inpInfo && (inpInfo.isDateType || inpInfo.hasDateCtx)
              ? 'input'
              : inpInfo && inpInfo.isStrongDateInput
                ? 'input'
                : selInfo && selInfo.isStrongDateSelect
                  ? 'select'
                  : selInfo
                    ? 'select'
                    : inpInfo
                      ? 'input'
                      : '';

    // 2.0: Click the matching "Valid" date row under Bid/Offer
    if (chosenKind === 'valid_row' && validRowsInfo.matchRow) {
      dateControlKind = 'valid_row';
      const entry = validRowsInfo.matchRow;
      const wantLabel = entry.dateLabel || expectedIso;
      dateControlRect = getTopViewportRect(entry.tr);
      datePanelRect = getTopViewportRect(entry.tbl || entry.tr);
      const targets = buildValidRowClickTargets(entry.tr, entry.dateCell);
      const beforeRowSig = getRowVisualSignature(entry.tr);
      const beforeDetailSig = getDetailPanelSignature(docs, datePanelRect);
      const beforeDetailHasTarget = Boolean(
        beforeDetailSig && doesTextMatchTargetDate(beforeDetailSig, targetDateObj, preferDayFirst)
      );
      const explicitlySelectedBefore =
        isDateRowExplicitlySelected(entry.tr) &&
        (!validRowsInfo.selectedRowInfo || validRowsInfo.selectedRowInfo.matchesTarget);
      let clickedDesc = '';

      // Always click the matching Valid row unless it is unambiguously & explicitly selected already
      if (!explicitlySelectedBefore && targets.length > 0) {
        clickedDesc = describeElement(targets[0]);
        invokeElementOrRowAction(targets[0]);
        dateChanged = true;
        const deadline = Date.now() + 5500;
        const startedAt = Date.now();
        let nextTargetIdx = 1;
        while (Date.now() < deadline) {
          await sleep(280);
          const curDocs = collectAccessibleDocs(document);
          const curUploadBtn = findUploadAnchorBtn(curDocs, savedUploadSelector);
          const liveRows = findBidOfferValidDateRows(curDocs, targetDateObj, preferDayFirst, curUploadBtn);
          const liveEntry = liveRows.matchRow;
          if (liveEntry) {
            dateControlRect = getTopViewportRect(liveEntry.tr);
            datePanelRect = getTopViewportRect(liveEntry.tbl || liveEntry.tr);
            const liveExplicit = isDateRowExplicitlySelected(liveEntry.tr);
            const liveSelected = isDateRowSelected(liveEntry.tr);
            const afterRowSig = getRowVisualSignature(liveEntry.tr);
            const afterDetailSig = getDetailPanelSignature(curDocs, datePanelRect);
            const rowStateChanged = Boolean(beforeRowSig && afterRowSig && afterRowSig !== beforeRowSig);
            const detailTargetAppeared = Boolean(
              !beforeDetailHasTarget &&
                afterDetailSig &&
                doesTextMatchTargetDate(afterDetailSig, targetDateObj, preferDayFirst)
            );
            const otherSelected = Boolean(liveRows.selectedRowInfo && !liveRows.selectedRowInfo.matchesTarget);

            if ((liveExplicit || rowStateChanged || detailTargetAppeared || (liveSelected && !beforeRowSig)) && !otherSelected) {
              dateMatched = true;
              dateApplied = liveEntry.dateLabel || wantLabel;
              actualDate = dateApplied;
              await sleep(420);
              break;
            }
          }
          if (nextTargetIdx < targets.length && Date.now() - startedAt >= 1200 * nextTargetIdx) {
            clickedDesc = describeElement(targets[nextTargetIdx]);
            invokeElementOrRowAction(targets[nextTargetIdx]);
            nextTargetIdx++;
          }
        }
        if (!dateMatched) {
          const finalDocs = collectAccessibleDocs(document);
          const finalUploadBtn = findUploadAnchorBtn(finalDocs, savedUploadSelector);
          const finalRows = findBidOfferValidDateRows(finalDocs, targetDateObj, preferDayFirst, finalUploadBtn);
          actualDate =
            finalRows.selectedRowInfo?.label ||
            finalRows.validDateLabels.join(', ') ||
            wantLabel;
          errorCode = 'date_mismatch';
          errorMessage = `Clicked the Bid List date row for ${wantLabel} (${clickedDesc || 'row'}) under Upload Bid, but the row did not confirm selection (selected: "${actualDate}"${
            finalRows.validDateLabels.length > 0 ? `; Bid List dates: ${finalRows.validDateLabels.join(', ')}` : ''
          }).`;
        }
      } else if (explicitlySelectedBefore) {
        dateMatched = true;
        dateApplied = wantLabel;
        actualDate = wantLabel;
      } else {
        errorCode = 'date_mismatch';
        errorMessage = `Found the Valid row for ${wantLabel} on MPI Bid/Offer, but found no clickable target inside that row.`;
      }
    }

    if (chosenKind === 'valid_row_missing') {
      dateControlKind = 'valid_row';
      actualDate = validRowsInfo.selectedRowInfo?.label || validRowsInfo.validDateLabels.join(', ');
      dateMatched = false;
      errorCode = 'date_not_available';
      errorMessage = `No Valid row matching ${expectedIso} (app Forecast Date) was found under MPI Bid/Offer.${
        validRowsInfo.validDateLabels.length > 0
          ? ` Valid dates found: ${validRowsInfo.validDateLabels.join(', ')}.`
          : ''
      }`;
    }

    // 2a: <select> with date options in Date Panel
    if (chosenKind === 'select' && selInfo) {
      dateControlKind = 'select';
      dateControlRect = getTopViewportRect(selInfo.sel);
      datePanelRect = getDatePanelViewportRect(selInfo.sel);
      if (!selInfo.matchOpt) {
        actualDate = selInfo.currentText;
        dateMatched = false;
        errorCode = 'date_not_available';
        errorMessage = `Date ${expectedIso} is not available in the MPI date dropdown (currently showing "${actualDate || 'unknown'}").`;
      } else {
        const wantLabel = cleanText(selInfo.matchOpt.textContent || selInfo.matchOpt.value || '');
        if (selInfo.sel.value !== selInfo.matchOpt.value) {
          setNativeControlValue(selInfo.sel, selInfo.matchOpt.value);
          dateChanged = true;
          await sleep(650);
          const midDocs = collectAccessibleDocs(document);
          const midVerify = verifyLiveBidOfferDate(midDocs, targetDateObj, preferDayFirst, 'select');
          if (!midVerify.matched) {
            const refreshBtn = findSafeBidOfferRefreshBtn(midDocs, datePanelRect, dateControlRect);
            if (refreshBtn) {
              triggerElementClick(refreshBtn);
              await sleep(750);
            }
          }
        }
        const postDeadline = Date.now() + (dateChanged ? 3500 : 250);
        while (Date.now() <= postDeadline) {
          const curDocs = collectAccessibleDocs(document);
          const check = verifyLiveBidOfferDate(curDocs, targetDateObj, preferDayFirst, 'select');
          actualDate = check.actualDate;
          if (check.matched) {
            dateMatched = true;
            dateApplied = check.actualDate || wantLabel;
            const liveSel = findBidOfferDateSelectControl(curDocs, targetDateObj, preferDayFirst);
            if (liveSel) {
              dateControlRect = getTopViewportRect(liveSel.sel);
              datePanelRect = getDatePanelViewportRect(liveSel.sel);
            }
            break;
          }
          await sleep(250);
        }
        if (!dateMatched) {
          errorCode = 'date_mismatch';
          errorMessage = `MPI date dropdown did not stay on ${expectedIso} (currently showing "${actualDate || 'unknown'}").`;
        }
      }
    }

    // 2b: <input type="date"> or text date input in Date Panel
    if (chosenKind === 'input' && inpInfo) {
      dateControlKind = 'input';
      dateControlRect = getTopViewportRect(inpInfo.el);
      datePanelRect = getDatePanelViewportRect(inpInfo.el);
      const inputDayFirst = inferInputDayFirst(inpInfo.el, preferDayFirst);
      const formatted = formatTodayForControl(inpInfo.el, targetDateObj, inpInfo.ctx, inputDayFirst);
      const alreadyMatch = doesTextMatchTargetDate(inpInfo.el.value || '', targetDateObj, inputDayFirst);
      if (!alreadyMatch && cleanText(inpInfo.el.value || '') !== formatted.value) {
        setDatePickerControlValue(inpInfo.el, targetDateObj, formatted.value);
        dateChanged = true;
        await sleep(300);
        let curDocs = collectAccessibleDocs(document);
        let midVerify = verifyLiveBidOfferDate(curDocs, targetDateObj, preferDayFirst, 'input');
        // If readonly/JS calendar didn't stick, try picking the date from its popup calendar
        if (!midVerify.matched) {
          const liveInp = findBidOfferDateInputControl(curDocs);
          if (liveInp) {
            await trySelectDateViaCalendarPopup(liveInp.el, targetDateObj, preferDayFirst);
          }
        }
        curDocs = collectAccessibleDocs(document);
        const refreshBtn = findSafeBidOfferRefreshBtn(curDocs, datePanelRect, dateControlRect);
        if (refreshBtn) {
          triggerElementClick(refreshBtn);
          await sleep(750);
        } else {
          await sleep(550);
        }
      }
      const postDeadline = Date.now() + (dateChanged ? 3500 : 250);
      while (Date.now() <= postDeadline) {
        const curDocs = collectAccessibleDocs(document);
        const check = verifyLiveBidOfferDate(curDocs, targetDateObj, preferDayFirst, 'input');
        actualDate = check.actualDate;
        if (check.matched) {
          dateMatched = true;
          dateApplied = check.actualDate || formatted.value;
          const liveInp = findBidOfferDateInputControl(curDocs);
          if (liveInp) {
            dateControlRect = getTopViewportRect(liveInp.el);
            datePanelRect = getDatePanelViewportRect(liveInp.el);
          }
          break;
        }
        await sleep(250);
      }
      // Final calendar popup attempt before giving up
      if (!dateMatched) {
        const liveInp = findBidOfferDateInputControl(collectAccessibleDocs(document));
        if (liveInp) {
          const picked = await trySelectDateViaCalendarPopup(liveInp.el, targetDateObj, preferDayFirst);
          if (picked) {
            dateChanged = true;
            const postDocs = collectAccessibleDocs(document);
            const refreshBtn = findSafeBidOfferRefreshBtn(postDocs, datePanelRect, dateControlRect);
            if (refreshBtn) {
              triggerElementClick(refreshBtn);
              await sleep(750);
            }
            const finalInpCheck = verifyLiveBidOfferDate(collectAccessibleDocs(document), targetDateObj, preferDayFirst, 'input');
            actualDate = finalInpCheck.actualDate;
            if (finalInpCheck.matched) {
              dateMatched = true;
              dateApplied = finalInpCheck.actualDate || formatted.value;
            }
          }
        }
      }
      if (!dateMatched) {
        errorCode = 'date_mismatch';
        errorMessage = `MPI date picker did not update to ${expectedIso} (currently showing "${actualDate || 'empty'}").`;
      }
    }

    // 2c: Fallback to interactive date tabs/links/buttons
    if (chosenKind === 'clickable' && clickableDateEl) {
      dateControlKind = 'clickable';
      const wantLabel = cleanText(clickableDateEl.innerText || clickableDateEl.textContent || '');
      dateControlRect = getTopViewportRect(clickableDateEl);
      datePanelRect = getDatePanelViewportRect(clickableDateEl);
      if (!isPortalTabOrSubTabSelected(clickableDateEl)) {
        clickTabOnce(clickableDateEl);
        dateChanged = true;
        const deadline = Date.now() + 5000;
        const startedAt = Date.now();
        let fallbackFired = false;
        while (Date.now() < deadline) {
          await sleep(250);
          const refreshedDocs = collectAccessibleDocs(document);
          const sameDateNow = findClickableTargetDateEl(refreshedDocs, targetDateObj, preferDayFirst);
          if (sameDateNow && isPortalTabOrSubTabSelected(sameDateNow)) {
            dateControlRect = getTopViewportRect(sameDateNow);
            datePanelRect = getDatePanelViewportRect(sameDateNow);
            dateMatched = true;
            dateApplied = cleanText(sameDateNow.innerText || sameDateNow.textContent || '') || wantLabel;
            actualDate = dateApplied;
            await sleep(450);
            break;
          }
          if (!fallbackFired && Date.now() - startedAt >= 1100) {
            fallbackFired = true;
            clickTabFallback(sameDateNow || clickableDateEl);
          }
        }
      } else {
        dateMatched = true;
        dateApplied = wantLabel;
        actualDate = wantLabel;
      }
      if (!dateMatched) {
        errorCode = 'date_mismatch';
        errorMessage = `Clicked date "${wantLabel}" in MPI, but it did not become active.`;
      }
    }

    if (!dateControlKind) {
      errorCode = 'date_not_found';
      errorMessage = `Could not find a date picker or date tab matching ${expectedIso} on MPI Bid/Offer.`;
    }

    // Stop early if the requested date could not be matched — do NOT proceed to screenshot on wrong date
    if (!dateMatched) {
      const diagInfo = validRowsInfo.diag || {};
      let rowSample = 'none';
      try {
        const sampleTbl = validRowsInfo.bestTable;
        if (sampleTbl && sampleTbl.rows) {
          const sampleRows = [];
          for (const tr of Array.from(sampleTbl.rows)) {
            if (!isVisible(tr) || !tr.querySelector?.('td')) continue;
            const c = Array.from(tr.querySelectorAll('td')).slice(0, 5).map((td) => cleanText(td.innerText || td.textContent || '').slice(0, 18)).filter(Boolean).join('|');
            if (c) sampleRows.push(`${tr.id || tr.className || 'tr'}:${c}`);
            if (sampleRows.length >= 2) break;
          }
          if (sampleRows.length > 0) rowSample = sampleRows.join(';').slice(0, 140);
        }
      } catch {}
      const diagTail = ` [diag: ver=${CONTENT_VERSION}, bidTab=${bidRes.foundTab ? (bidRes.switched ? 'switched' : 'ready') : 'missing'}, upload=${diagInfo.uploadBtnId || 'none'}, sig=${diagInfo.bidListSig || 'N'}, kind=${chosenKind || 'none'}, tbls=${diagInfo.visibleTableCount ?? '?'}, dateTbls=${diagInfo.dateTableCount ?? '?'}, divRows=${diagInfo.divRowCount ?? '?'}, anchored=${diagInfo.anchoredTableId || 'none'}, bestTbl=${diagInfo.bestTableId || 'none'}, sel=${validRowsInfo.selectedRowInfo?.label || 'none'}, dates=${(validRowsInfo.validDateLabels || []).slice(0, 4).join('/') || 'none'}, sample=${rowSample}]`;
      return {
        ok: true,
        loginRequired: false,
        switchedBidOffer: Boolean(bidRes.switched),
        dateApplied,
        actualDate,
        dateMatched: false,
        switchedNomination: false,
        nominationFound: false,
        nominationSelected: false,
        errorCode: errorCode || 'date_mismatch',
        message: `${errorMessage || `MPI date did not match ${expectedIso}.`}${diagTail}`,
        method: [
          bidRes.switched ? 'bid_offer' : 'bid_offer_ready',
          errorCode || 'date_mismatch',
        ].join('|'),
      };
    }

    // Step 3: Select the Nomination / Nominations tab directly below the Date Panel
    docs = collectAccessibleDocs(document);
    if (hasLoginOrSessionError(docs)) {
      return {
        ok: true,
        loginRequired: true,
        switchedBidOffer: Boolean(bidRes.switched),
        dateApplied,
        actualDate,
        dateMatched,
        switchedNomination: false,
        nominationFound: false,
        nominationSelected: false,
        errorCode: 'login_required',
        method: 'login_required',
      };
    }

    let nomEl = findNominationsSubTabEl(docs, dateControlRect, datePanelRect);
    if (!nomEl) {
      const waitNomDeadline = Date.now() + 3000;
      while (Date.now() < waitNomDeadline && !nomEl) {
        await sleep(250);
        docs = collectAccessibleDocs(document);
        nomEl = findNominationsSubTabEl(docs, dateControlRect, datePanelRect);
      }
    }

    let switchedNomination = false;
    let nominationSelected = false;
    if (nomEl) {
      if (!isPortalTabOrSubTabSelected(nomEl) || dateChanged) {
        clickTabOnce(nomEl);
        switchedNomination = true;
        const nomDeadline = Date.now() + 4800;
        const nomStartedAt = Date.now();
        let nomFallback = false;
        while (Date.now() < nomDeadline) {
          await sleep(250);
          const nowDocs = collectAccessibleDocs(document);
          const nowNomEl = findNominationsSubTabEl(nowDocs, dateControlRect, datePanelRect);
          if (nowNomEl && isPortalTabOrSubTabSelected(nowNomEl)) {
            nominationSelected = true;
            await sleep(450);
            break;
          }
          if (!nomFallback && Date.now() - nomStartedAt >= 1100) {
            nomFallback = true;
            clickTabFallback(nowNomEl || nomEl);
          }
        }
      } else {
        nominationSelected = true;
      }
    }

    // Final verification: ensure date STILL matches expected target after opening Nominations
    docs = collectAccessibleDocs(document);
    if (dateControlKind === 'valid_row') {
      const finalUploadBtn = findUploadAnchorBtn(docs, savedUploadSelector);
      const finalRows = findBidOfferValidDateRows(docs, targetDateObj, preferDayFirst, finalUploadBtn);
      if (finalRows.selectedRowInfo) {
        if (finalRows.selectedRowInfo.label) actualDate = finalRows.selectedRowInfo.label;
        if (!finalRows.selectedRowInfo.matchesTarget) {
          dateMatched = false;
          errorCode = 'date_mismatch';
          errorMessage = `MPI selected date row changed after opening Nominations (expected ${expectedIso}, currently selected "${actualDate || 'unknown'}").`;
        }
      } else if (!finalRows.matchRow) {
        dateMatched = false;
        errorCode = 'date_mismatch';
        errorMessage = `Valid row for ${expectedIso} is no longer visible after opening Nominations.`;
      }
    } else if (dateControlKind) {
      const finalCheck = verifyLiveBidOfferDate(docs, targetDateObj, preferDayFirst, dateControlKind);
      if (finalCheck.actualDate) {
        actualDate = finalCheck.actualDate;
      }
      if (!finalCheck.matched) {
        dateMatched = false;
        errorCode = 'date_mismatch';
        errorMessage = `MPI date changed after opening Nominations (expected ${expectedIso}, currently showing "${actualDate || 'unknown'}").`;
      }
    }

    if (dateMatched && !nomEl) {
      const diagInfo = validRowsInfo.diag || {};
      errorCode = 'nomination_missing';
      errorMessage = `Selected ${expectedIso}, but could not find the Nominations tab in MPI Bid/Offer. [diag: ver=${CONTENT_VERSION}, upload=${diagInfo.uploadBtnId || 'none'}, kind=${dateControlKind || 'none'}, anchored=${diagInfo.anchoredTableId || 'none'}]`;
    }

    return {
      ok: true,
      loginRequired: false,
      switchedBidOffer: Boolean(bidRes.switched),
      dateApplied,
      actualDate,
      dateMatched,
      switchedNomination,
      nominationFound: Boolean(nomEl),
      nominationSelected,
      errorCode,
      message: errorMessage,
      method: [
        bidRes.switched ? 'bid_offer' : 'bid_offer_ready',
        dateMatched ? `date_ok:${dateApplied}` : `date_bad:${actualDate || 'none'}`,
        nomEl
          ? switchedNomination
            ? 'nomination_clicked'
            : 'nomination_ready'
          : 'nomination_missing',
      ].join('|'),
    };
  }

  async function scrapeComplianceSnapshot(options = {}) {
    const refreshCompliance = Boolean(options.refreshCompliance);
    const switchToCompliance = Boolean(options.switchToCompliance);
    const targetSpec = resolveComplianceTargetSpec(options.targetDate, options.targetTime);

    // Ensure no hidden iframe from older versions ever remains attached
    try {
      document.getElementById(SILENT_COMPLIANCE_FRAME_ID)?.remove();
    } catch {}

    let docs = collectAccessibleDocs(document);
    if (hasLoginOrSessionError(docs)) {
      return {
        ok: true,
        title: cleanText(document.title),
        url: window.location.href,
        activePortalTab: '',
        appliedDate: '',
        appliedMarketEndTime: '',
        complianceAvailable: false,
        isComplianceSelected: false,
        loginRequired: true,
        compliancePoints: [],
        complianceColumns: null,
        method: 'login_required',
        capturedAt: new Date().toISOString(),
      };
    }

    let portalTabs = discoverPortalTabs(docs);
    let complianceTabInfo = portalTabs.find((t) => COMPLIANCE_TAB_RE.test(t.title)) || null;
    let isComplianceSelected = Boolean(complianceTabInfo && complianceTabInfo.selected);
    let activePortalTab = portalTabs.find((t) => t.selected)?.title || '';

    const hasComplianceFilterControls = (docsList) =>
      docsList.some((d) => {
        try {
          return Array.from(d.querySelectorAll('select, input')).some(
            (el) => isVisible(el) && COMPLIANCE_END_TIME_RE.test(getControlContextText(el, d))
          );
        } catch {
          return false;
        }
      });

    let extracted = readComplianceFromDocsNow(docs);
    let hasFilterControls = hasComplianceFilterControls(docs);
    let hasComplianceHere =
      isComplianceSelected || extracted.points.length > 0 || hasFilterControls;
    let switchedToCompliance = false;

    // Switch this existing logged-in MPI tab to Compliance ONCE and STAY there.
    // Zero hidden iframes, zero background fetches, zero popups, zero aggressive double-clicks.
    const compEl = !hasComplianceHere ? findComplianceMenuTabEl(docs) : null;
    const foundComplianceTab = Boolean(compEl || complianceTabInfo);
    if (!hasComplianceHere && switchToCompliance && compEl) {
      clickTabOnce(compEl);
      switchedToCompliance = true;
      const switchDeadline = Date.now() + 8000;
      const startedAt = Date.now();
      let firedFallback = false;

      while (Date.now() < switchDeadline) {
        await sleep(300);
        try {
          docs = collectAccessibleDocs(document);
          if (hasLoginOrSessionError(docs)) {
            return {
              ok: true,
              title: cleanText(document.title),
              url: window.location.href,
              activePortalTab: '',
              appliedDate: '',
              appliedMarketEndTime: '',
              complianceAvailable: foundComplianceTab,
              isComplianceSelected: false,
              loginRequired: true,
              compliancePoints: [],
              complianceColumns: null,
              method: 'login_required',
              capturedAt: new Date().toISOString(),
            };
          }
          portalTabs = discoverPortalTabs(docs);
          complianceTabInfo = portalTabs.find((t) => COMPLIANCE_TAB_RE.test(t.title)) || complianceTabInfo;
          isComplianceSelected = Boolean(complianceTabInfo && complianceTabInfo.selected);
          activePortalTab = portalTabs.find((t) => t.selected)?.title || activePortalTab;
          hasFilterControls = hasComplianceFilterControls(docs);
          extracted = readComplianceFromDocsNow(docs);
          if (isComplianceSelected || hasFilterControls || extracted.points.length > 0) {
            // Let the freshly opened Compliance view finish its initial session/data load cleanly
            await sleep(600);
            break;
          }
          // Only try one gentle single mouse dispatch if nothing happened after 3.8s
          // (avoids firing overlapping requests during a normal first-time load)
          if (!firedFallback && Date.now() - startedAt >= 3800) {
            firedFallback = true;
            const nowCompEl = findComplianceMenuTabEl(docs) || compEl;
            dispatchPageMouseClick(nowCompEl);
          }
        } catch {}
      }
      hasComplianceHere =
        isComplianceSelected || extracted.points.length > 0 || hasFilterControls;
    }

    // NEVER create hidden iframes, NEVER call fetch(), and NEVER open a second MPI window/popup!
    if (!hasComplianceHere) {
      return {
        ok: true,
        title: cleanText(document.title),
        url: window.location.href,
        activePortalTab,
        appliedDate: '',
        appliedMarketEndTime: '',
        complianceAvailable: foundComplianceTab,
        isComplianceSelected: false,
        compliancePoints: [],
        complianceColumns: null,
        method: 'not_on_compliance_tab',
        switchDebug: {
          foundComplianceTab,
          attemptedSwitch: switchedToCompliance,
          compTabTag: compEl ? compEl.tagName : '',
          compTabId: compEl ? compEl.id || '' : '',
          compTabClass: compEl ? String(compEl.className || '').slice(0, 60) : '',
          frameCount: docs.length,
          lastAction: lastAction ? `${lastAction.method}:${lastAction.ok}` : 'none',
        },
        capturedAt: new Date().toISOString(),
      };
    }

    // If we just switched to Compliance for the first time, let the portal's own initial table load
    // finish calmly before touching any filters or clicking Refresh (prevents Login Session Error alert).
    if (switchedToCompliance && extracted.points.length === 0) {
      const settleDeadline = Date.now() + 2600;
      while (Date.now() < settleDeadline) {
        await sleep(350);
        try {
          docs = collectAccessibleDocs(document);
          extracted = readComplianceFromDocsNow(docs);
          if (extracted.points.length > 0) {
            break;
          }
        } catch {}
      }
    }

    let appliedDate = '';
    let appliedMarketEndTime = '';

    // Update Date / Market End Time strictly inside the existing already-open Compliance tab
    const shouldApplyFilters =
      targetSpec.hasCustomDate ||
      targetSpec.hasCustomTime ||
      (!switchedToCompliance && refreshCompliance) ||
      extracted.points.length === 0;

    if (shouldApplyFilters && (hasFilterControls || isComplianceSelected)) {
      const dateRes = applyComplianceDateFilters(docs, targetSpec.dateObj);
      appliedDate = dateRes.appliedDate;
      if (dateRes.dateChanged) {
        await sleep(400);
      }

      const docsForTime = collectAccessibleDocs(document);
      const timeRes = applyComplianceMarketEndTimeFilters(
        docsForTime,
        targetSpec.hasCustomDate || targetSpec.hasCustomTime ? targetSpec.dateObj : new Date(),
        targetSpec.exactTargetMin
      );
      appliedMarketEndTime = timeRes.appliedMarketEndTime;

      const currentDocs = collectAccessibleDocs(document);
      extracted = readComplianceFromDocsNow(currentDocs);

      // Right after a first-time tab switch, only click Refresh if a filter actually changed
      // or the table is still empty after settling.
      const needRefresh =
        dateRes.dateChanged ||
        timeRes.timeChanged ||
        (!switchedToCompliance && refreshCompliance) ||
        extracted.points.length === 0;

      if (needRefresh) {
        const refreshBtn = findSafeComplianceRefreshBtn(currentDocs);
        const buildTableSig = (pts) =>
          (pts || [])
            .map(
              (p) =>
                `${p.intervalEnd}:${p.marketDot ?? ''}:${p.actualOutput ?? ''}:${p.probableBreach ?? ''}:${p.nonCompliance ?? ''}:${p.probation ?? ''}`
            )
            .join('|');
        const beforeTableSig = buildTableSig(extracted.points);
        const hadExistingPoints = extracted.points.length > 0;

        if (refreshBtn) {
          triggerElementClick(refreshBtn);
          let fallbackMouseFired = false;
          const waitDeadline = Date.now() + 4500;
          const startedAt = Date.now();
          while (Date.now() < waitDeadline) {
            await sleep(300);
            try {
              const attempt = readComplianceFromDocsNow(collectAccessibleDocs(document));
              const nowTableSig = buildTableSig(attempt.points);
              if (hadExistingPoints) {
                if (nowTableSig && nowTableSig !== beforeTableSig) {
                  await sleep(250);
                  break;
                }
              } else if (attempt.points.length > 0) {
                await sleep(250);
                break;
              }
              if (!switchedToCompliance && !fallbackMouseFired && Date.now() - startedAt >= 1800) {
                fallbackMouseFired = true;
                dispatchPageMouseClick(refreshBtn);
              }
            } catch {}
          }
          extracted = readComplianceFromDocsNow(collectAccessibleDocs(document));
        } else if (dateRes.dateChanged || timeRes.timeChanged) {
          await sleep(600);
          extracted = readComplianceFromDocsNow(collectAccessibleDocs(document));
        }
      }
    }

    return {
      ok: true,
      title: cleanText(document.title),
      url: window.location.href,
      activePortalTab,
      appliedDate,
      appliedMarketEndTime,
      complianceAvailable: Boolean(complianceTabInfo || extracted.points.length > 0),
      isComplianceSelected: true,
      compliancePoints: extracted.points,
      complianceColumns: extracted.columns,
      method: switchedToCompliance ? 'switched_to_compliance' : 'existing_tab_dom',
      capturedAt: new Date().toISOString(),
    };
  }

  const onMessageListener = (msg) => {
    if (!msg || typeof msg !== 'object') return undefined;

    if (msg.type === 'URC_CHECK_BID_OFFER_STATE') {
      if (window !== window.top) return undefined;
      const docs = collectAccessibleDocs(document);
      const bidTab = findBidOfferTab(docs);
      return Promise.resolve({
        ok: true,
        hasBidTab: Boolean(bidTab),
        onBidOffer: Boolean(bidTab && isBidOfferTabSelected(bidTab)),
        hasUploadBtn: Boolean(findIemopUploadIcon(docs) || findClickableByPattern(docs, UPLOAD_BTN_RE, true)),
      });
    }

    if (msg.type === 'URC_ATTACH_MPI_XML' && msg.job) {
      const docs = collectAccessibleDocs(document);
      const hasInputs = findFileInputs(docs).length > 0;
      if (window !== window.top && !hasInputs) {
        return undefined;
      }
      const isTopMpi = isMpiWindowTitle(document.title);
      const hasUploadUi = Boolean(
        findIemopUploadIcon(docs) ||
          findBidOfferTab(docs) ||
          findClickableByPattern(docs, UPLOAD_BTN_RE, true)
      );
      if (!isTopMpi && !hasInputs && !hasUploadUi) {
        return undefined;
      }
      return handleAttachJob(msg.job);
    }

    if (msg.type === 'URC_ATTACH_FILE_ONLY' && msg.job) {
      // Respond ONLY if this frame (or its accessible same-origin iframes) actually has an input[type="file"]
      const hit = handleAttachOnlySync(msg.job);
      return hit ? Promise.resolve(hit) : undefined;
    }

    if (msg.type === 'URC_TEST_CLICK_ICON') {
      if (window !== window.top && !isMpiWindowTitle(document.title)) {
        return undefined;
      }
      return handleTestClickIcon();
    }

    if (msg.type === 'URC_START_PICKER') {
      if (window !== window.top && !isMpiWindowTitle(document.title)) {
        return undefined;
      }
      return Promise.resolve(startElementPicker(msg.mode || 'uploadIcon'));
    }

    if (msg.type === 'URC_INSPECT_DOM') {
      if (window !== window.top && findFileInputs([document]).length === 0) {
        return undefined;
      }
      return inspectDomSummaryWithSaved();
    }

    if (msg.type === 'URC_SCRAPE_MPI_DATA') {
      if (window !== window.top) return undefined;
      return scrapeMpiWindow();
    }

    if (msg.type === 'URC_SCRAPE_COMPLIANCE') {
      if (window !== window.top) return undefined;
      return scrapeComplianceSnapshot({
        loadIfNeeded: false,
        refreshCompliance: Boolean(msg.refreshCompliance),
        switchToCompliance: Boolean(msg.switchToCompliance),
        allowFrameRetry: false,
        targetDate: typeof msg.targetDate === 'string' ? msg.targetDate : '',
        targetTime: typeof msg.targetTime === 'string' ? msg.targetTime : '',
      });
    }

    if (msg.type === 'URC_ACTIVATE_PORTAL_TAB') {
      if (window !== window.top) return undefined;
      return activatePortalTabAndScrape(msg.tabTitle);
    }

    if (msg.type === 'URC_PREPARE_NOMINATION_VIEW') {
      if (window !== window.top) return undefined;
      return prepareBidOfferNominationView(typeof msg.targetDate === 'string' ? msg.targetDate : '');
    }

    if (msg.type === 'URC_KEEP_ALIVE_PING') {
      if (window !== window.top) return undefined;
      return (async () => {
        try {
          const docs = collectAccessibleDocs(document);
          const locHref = window.location.href || '';
          if (/\/logon\.do\b|\/login\b/i.test(locHref) || hasLoginOrSessionError(docs)) {
            return { ok: false, skipped: true, loginRequired: true, serverHit: false, method: 'login_page' };
          }

          // Never click Refresh Current Display while a file is attached or an Upload & Submit dialog is open
          const hasPendingFile = docs.some((d) => {
            try {
              return Array.from(d.querySelectorAll('input[type="file"]')).some(
                (inp) => inp.files && inp.files.length > 0
              );
            } catch {
              return false;
            }
          });
          if (hasPendingFile || hasUploadSubmitDialog(docs)) {
            return { ok: true, skipped: true, serverHit: false, loginRequired: false, method: 'upload_open' };
          }

          const MAIN_TAB_RE =
            /^(markets?|bids?\s*(?:\/|&)?\s*offers?|market\s*results?(?:\s*(?:\/|&)?\s*compliance)?|compliance|ftr)$/i;
          const EXACT_REFRESH_CURRENT_RE = /\brefresh\s+current\s+display\b/i;
          const PARTIAL_REFRESH_CURRENT_RE = /\b(refresh\s+current|current\s+display)\b/i;
          const REFRESH_ONLY_RE = /\brefresh\b/i;
          const UNSAFE_KEEP_ALIVE_RE =
            /filter|\b(upload|submit|save|delete|remove|clear|cancel|close|logout|logoff|log\s*out|login|log\s*in|sign\s*out|export|download|print|help|detail|details|popup|modal|reset|search|query|retrieve|auto|window\.open|openwindow|showmodaldialog)\b/i;

          // Locate the top edge (tabBarTop) of the main tab strip (Market, Bid/Offer, Market Result/Compliance, FTR)
          const findMainTabBarTop = (d) => {
            let minTop = null;
            let matchedCount = 0;
            const tabSel =
              '.TabMenuItem, .TabMenuItemSelected, [id^="Menu."], [role="tab"], .nav-tabs a, .nav-tabs li, div, li, td, a, button, span';
            let els = [];
            try {
              els = d.querySelectorAll(tabSel);
            } catch {
              return null;
            }
            for (const el of els) {
              try {
                if (!isVisible(el)) continue;
                const rect = el.getBoundingClientRect();
                if (rect.width < 18 || rect.width > 280 || rect.height < 12 || rect.height > 75) continue;
                const txt = cleanText(el.innerText || el.textContent || '');
                if (!txt || txt.length > 42 || !MAIN_TAB_RE.test(txt)) continue;
                if (rect.top > 260) continue;
                matchedCount++;
                if (minTop === null || rect.top < minTop) minTop = rect.top;
              } catch {}
            }
            return matchedCount >= 1 ? minTop : null;
          };

          const findRefreshCurrentDisplayBtn = () => {
            const btnSel =
              '[title*="refresh" i], [alt*="refresh" i], [aria-label*="refresh" i], [id*="refresh" i], [name*="refresh" i], [onclick*="refresh" i], button, input[type="button"], input[type="submit"], input[type="image"], a, [role="button"], img';
            let bestBtn = null;
            let bestScore = -1;

            for (const d of docs) {
              const tabBarTop = findMainTabBarTop(d);
              let els = [];
              try {
                els = d.querySelectorAll(btnSel);
              } catch {
                continue;
              }
              for (const el of els) {
                try {
                  if (!isVisible(el) || isUnsafePopupElement(el)) continue;
                  const rect = el.getBoundingClientRect();
                  if (rect.width < 8 || rect.height < 8 || rect.width > 280 || rect.height > 80) continue;

                  // Include nested img attributes (MPI often wraps <img title="Refresh Current Display"> inside <a>/<td>)
                  let childMeta = '';
                  try {
                    const childImg = el.querySelector && el.querySelector('img[title], img[alt], img[aria-label]');
                    if (childImg) {
                      childMeta = [
                        childImg.getAttribute('title') || '',
                        childImg.getAttribute('alt') || '',
                        childImg.getAttribute('aria-label') || '',
                      ].join(' ');
                    }
                  } catch {}

                  const label = cleanText(
                    [
                      el.value || '',
                      el.innerText || '',
                      el.textContent || '',
                      el.getAttribute ? el.getAttribute('title') || '' : '',
                      el.getAttribute ? el.getAttribute('alt') || '' : '',
                      el.getAttribute ? el.getAttribute('aria-label') || '' : '',
                      childMeta,
                    ].join(' ')
                  );
                  const sig = cleanText(
                    `${label} ${el.id || ''} ${el.name || ''} ${
                      el.getAttribute ? String(el.getAttribute('onclick') || '') : ''
                    }`
                  );
                  if (!sig || sig.length > 220) continue;
                  if (UNSAFE_KEEP_ALIVE_RE.test(sig)) continue;

                  const isExact = EXACT_REFRESH_CURRENT_RE.test(sig);
                  const isPartial = !isExact && PARTIAL_REFRESH_CURRENT_RE.test(sig);
                  const isPlainRefresh = !isExact && !isPartial && REFRESH_ONLY_RE.test(sig);
                  if (!isExact && !isPartial && !isPlainRefresh) continue;

                  const isAboveMainTabs =
                    tabBarTop !== null
                      ? rect.bottom <= tabBarTop + 18
                      : rect.top < 95 && rect.bottom < 125;

                  // For non-exact matches, strictly require sitting above the main tabs
                  if (!isExact && !isAboveMainTabs) continue;

                  let score = 0;
                  if (isExact) score += 500;
                  else if (isPartial) score += 250;
                  else score += 100;

                  if (isAboveMainTabs) score += 150;
                  else if (rect.top < 140) score += 60;

                  const tag = (el.tagName || '').toLowerCase();
                  if (
                    tag === 'button' ||
                    tag === 'input' ||
                    tag === 'a' ||
                    (el.getAttribute && (el.getAttribute('role') === 'button' || el.getAttribute('onclick')))
                  ) {
                    score += 25;
                  }

                  if (score > bestScore) {
                    bestScore = score;
                    bestBtn = el;
                  }
                } catch {}
              }
            }
            return bestBtn;
          };

          const refreshCurrentBtn = findRefreshCurrentDisplayBtn();
          if (!refreshCurrentBtn) {
            return {
              ok: false,
              skipped: true,
              serverHit: false,
              loginRequired: false,
              method: 'refresh_btn_not_found',
            };
          }

          const clicked = triggerElementClick(refreshCurrentBtn);
          if (clicked) {
            return { ok: true, method: 'refresh_current_display', serverHit: true, loginRequired: false };
          }
          return {
            ok: false,
            skipped: true,
            serverHit: false,
            loginRequired: false,
            method: 'refresh_click_failed',
          };
        } catch {
          return { ok: false, skipped: true, serverHit: false };
        }
      })();
    }

    return undefined;
  };

  browser.runtime.onMessage.addListener(onMessageListener);
  window.__urcWesmMpiBridgeCleanup = () => {
    try {
      browser.runtime.onMessage.removeListener(onMessageListener);
    } catch {
      // ignore
    }
  };
})();
