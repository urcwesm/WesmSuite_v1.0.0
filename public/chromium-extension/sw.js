/* global importScripts, chrome */
'use strict';

importScripts('browser-polyfill.js', 'background.js');

const ALARM_NAME = 'urc-mpi-bridge-keepalive';

function ensureWakeAlarm() {
  try {
    if (chrome && chrome.alarms && typeof chrome.alarms.create === 'function') {
      chrome.alarms.create(ALARM_NAME, { periodInMinutes: 0.5 });
    }
  } catch {}
}

ensureWakeAlarm();

if (chrome && chrome.runtime && chrome.runtime.onInstalled) {
  chrome.runtime.onInstalled.addListener(() => {
    ensureWakeAlarm();
    if (typeof pollBridgeOnce === 'function') void pollBridgeOnce();
  });
}

if (chrome && chrome.runtime && chrome.runtime.onStartup) {
  chrome.runtime.onStartup.addListener(() => {
    ensureWakeAlarm();
    if (typeof pollBridgeOnce === 'function') void pollBridgeOnce();
  });
}

if (chrome && chrome.alarms && chrome.alarms.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm && alarm.name === ALARM_NAME && typeof pollBridgeOnce === 'function') {
      void pollBridgeOnce();
    }
  });
}
