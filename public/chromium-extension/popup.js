/* global browser */
'use strict';

const appStatusEl = document.getElementById('appStatus');
const tabStatusEl = document.getElementById('tabStatus');
const iconStatusEl = document.getElementById('iconStatus');
const lastMsgEl = document.getElementById('lastMsg');
const bridgeUrlInput = document.getElementById('bridgeUrl');
const saveUrlBtn = document.getElementById('saveUrlBtn');
const pickIconBtn = document.getElementById('pickIconBtn');
const testClickBtn = document.getElementById('testClickBtn');
const inspectBtn = document.getElementById('inspectBtn');
const clearBtn = document.getElementById('clearBtn');

function renderState(s) {
  if (!s) return;
  appStatusEl.textContent = s.connected ? 'Connected' : 'Not Connected';
  appStatusEl.className = `badge ${s.connected ? 'ok' : 'off'}`;

  tabStatusEl.textContent = s.mpiTabOpen ? 'Open' : 'Not Open';
  tabStatusEl.className = `badge ${s.mpiTabOpen ? 'ok' : 'warn'}`;

  iconStatusEl.textContent = s.uploadIconSaved ? 'Saved' : 'Auto-detect';
  iconStatusEl.className = `badge ${s.uploadIconSaved ? 'ok' : 'off'}`;

  if (document.activeElement !== bridgeUrlInput && s.bridgeUrl) {
    bridgeUrlInput.value = s.bridgeUrl;
  }

  lastMsgEl.textContent = s.lastMessage || 'Ready.';
}

async function refresh() {
  try {
    const res = await browser.runtime.sendMessage({ type: 'URC_POLL_NOW' });
    renderState(res);
  } catch {
    renderState({ connected: false, mpiTabOpen: false, lastMessage: 'Extension reloading...' });
  }
}

pickIconBtn.addEventListener('click', async () => {
  const res = await browser.runtime.sendMessage({ type: 'URC_START_PICKER', mode: 'uploadIcon' });
  if (res && res.ok) {
    window.close();
  } else {
    const browserLabel = /Edg\//i.test(navigator.userAgent || '') ? 'Edge' : 'Chrome';
    lastMsgEl.textContent = (res && res.message) || `Open your - MPI - ${browserLabel} window first.`;
  }
});

testClickBtn.addEventListener('click', async () => {
  lastMsgEl.textContent = 'Testing click on Upload Bid icon...';
  const res = await browser.runtime.sendMessage({ type: 'URC_TEST_CLICK_ICON' });
  lastMsgEl.textContent = (res && res.message) || 'Test click finished.';
});

clearBtn.addEventListener('click', async () => {
  await browser.runtime.sendMessage({ type: 'URC_CLEAR_SELECTORS' });
  lastMsgEl.textContent = 'Cleared saved picks. Using auto-detect.';
  setTimeout(refresh, 200);
});

saveUrlBtn.addEventListener('click', async () => {
  const url = bridgeUrlInput.value.trim();
  await browser.runtime.sendMessage({ type: 'URC_SET_BRIDGE_URL', bridgeUrl: url });
  lastMsgEl.textContent = 'Bridge URL saved. Checking connection...';
  setTimeout(refresh, 300);
});

inspectBtn.addEventListener('click', async () => {
  lastMsgEl.textContent = 'Inspecting MPI window and dialog...';
  const info = await browser.runtime.sendMessage({ type: 'URC_INSPECT_MPI_TAB' });
  const text = JSON.stringify(info, null, 2);
  try {
    await navigator.clipboard.writeText(text);
    lastMsgEl.textContent = info && info.ok
      ? `Copied v${info.extensionVersion || '1.9.33'} selectors to clipboard!`
      : (info && info.message) || 'Could not inspect tab.';
  } catch {
    lastMsgEl.textContent = (info && info.message) || 'Clipboard blocked.';
  }
});

void refresh();
