// ==UserScript==
// @name         Nekitosha — AutoFarm + Transport
// @namespace    https://github.com/Nekitosha-IT
// @version      0.2.0
// @description  Local My Lands helper: map scanner, AutoFarm, scheduled resource transports and mission monitor.
// @updateURL    https://raw.githubusercontent.com/Nekitosha-IT/mlbot/main/userscript/Nekitosha-AutoFarm-Transport.user.js
// @downloadURL  https://raw.githubusercontent.com/Nekitosha-IT/mlbot/main/userscript/Nekitosha-AutoFarm-Transport.user.js
// @match        https://*.steam.mlgame.org/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(() => {
  'use strict';

  const VERSION = '0.2.0';
  const STORE_KEY = 'nekitosha.ml.autofarm.transport.v1';
  const RESOURCES = [
    { key: 'gold', label: 'Золото', icon: '🟡' },
    { key: 'wood', label: 'Дерево', icon: '🪵' },
    { key: 'stone', label: 'Камень', icon: '🪨' },
    { key: 'grain', label: 'Зерно', icon: '🌾' },
    { key: 'iron', label: 'Железо', icon: '⚙️' },
    { key: 'people', label: 'Население', icon: '👥' }
  ];
  const MAP_TYPES = {
    RUIN: 'Руина', STONEHENGE: 'Стоунхендж', TOMB: 'Гробница',
    SARCOPHAGUS: 'Саркофаг', ACROPOLIS: 'Акрополь', TRAINER: 'Барак',
    PIT: 'Копь', MINE: 'Шахта', LAKE: 'Солёное озеро', GRAIL: 'Грааль',
    GROTTO: 'Подземное озеро', CITY: 'Город', CASTLE: 'Замок', CAMP: 'Лагерь'
  };
  const FARMABLE_TYPES = new Set(['RUIN', 'PIT', 'MINE', 'TRAINER']);
  const UNIT_NAMES = [
    'Собиратели', 'Пехота', 'Кавалерия', 'Летающие',
    'Стрелки', 'Целители', 'Шахтёры', 'Маги'
  ];
  const DEFAULTS = {
    liveSend: false,
    pollSeconds: 30,
    maxTransportMissions: 3,
    farmRules: [],
    transportRules: [],
    scanArea: 'R4',
    scanSurface: true,
    scanUnderground: true
  };

  let config = loadConfig();
  let session = null;
  let cityList = [];
  let missions = [];
  let mapResults = [];
  let runningFarm = false;
  let runningTransport = false;
  let busy = false;
  let lastRefresh = 0;
  let activeTab = 'farm';
  let ui;
  const logEntries = [];
  const runtime = { lastFarmAttempt: new Map(), lastRouteAttempt: new Map() };

  function loadConfig() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      return Object.assign({}, DEFAULTS, stored, {
        farmRules: Array.isArray(stored.farmRules) ? stored.farmRules : [],
        transportRules: Array.isArray(stored.transportRules) ? stored.transportRules : []
      });
    } catch (_) {
      return { ...DEFAULTS, farmRules: [], transportRules: [] };
    }
  }

  function saveConfig() {
    localStorage.setItem(STORE_KEY, JSON.stringify(config));
    updateHeader();
  }

  function log(message, kind = 'info') {
    const row = { time: new Date(), message: String(message), kind };
    logEntries.unshift(row);
    if (logEntries.length > 150) logEntries.length = 150;
    if (ui) renderLog();
    console[kind === 'error' ? 'error' : 'info'](`[Nekitosha] ${message}`);
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function unwrap(value) {
    let current = value;
    for (let i = 0; i < 10; i++) {
      if (!current || typeof current !== 'object' || Array.isArray(current)) break;
      const keys = Object.keys(current);
      // Peel only explicit AMF/game type wrappers. Do not unwrap arbitrary
      // one-property domain objects such as { owner: {...} } or { id: {...} }.
      const wrapped = keys.find(k => (k.startsWith('game.') || k === 'flex.messaging.io.ArrayCollection') && current[k] && typeof current[k] === 'object');
      if (wrapped) { current = current[wrapped]; continue; }
      break;
    }
    return current;
  }

  function byPath(obj, path, fallback = undefined) {
    const parts = Array.isArray(path) ? path : String(path).split('.');
    let value = obj;
    for (const part of parts) {
      value = unwrap(value);
      if (value == null || typeof value !== 'object') return fallback;
      if (Object.prototype.hasOwnProperty.call(value, part)) value = value[part];
      else return fallback;
    }
    value = unwrap(value);
    return value == null ? fallback : value;
  }

  function deepFind(obj, predicate, depth = 0, seen = new Set()) {
    if (obj == null || depth > 9 || typeof obj !== 'object' || seen.has(obj)) return undefined;
    seen.add(obj);
    if (predicate(obj )) return obj;
    const values = Array.isArray(obj) ? obj : Object.values(obj);
    for (const value of values) {
      const found = deepFind(value, predicate, depth + 1, seen);
      if (found !== undefined) return found;
    }
    return undefined;
  }

  function asArray(value) {
    let current = value;
    for (let i = 0; i < 8; i++) {
      if (Array.isArray(current)) return current;
      if (!current || typeof current !== 'object') return [];
      if (Array.isArray(current.source)) return current.source;
      if (Array.isArray(current._entries)) return current._entries;
      const unwrapped = unwrap(current);
      if (unwrapped !== current) { current = unwrapped; continue; }
      const collectionKey = Object.keys(current).find(k => k === 'flex.messaging.io.ArrayCollection' || k.startsWith('game.'));
      if (collectionKey) { current = current[collectionKey]; continue; }
      return [];
    }
    return Array.isArray(current) ? current : [];
  }

