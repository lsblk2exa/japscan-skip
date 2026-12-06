// Japscan Skip — v0.3 : résout tout seul le captcha "Vérification humaine".
// Content script (monde isolé : invisible pour les scripts du site). Utilise __jskSolver (solver-core.js).
//
// Fonctionnement du captcha (captcha_d.js du site) : 4 bandes .jc-strip[data-uuid] dans #jc-strips,
// bouton #jc-submit -> POST /validate-captcha/ (token + ordre des uuid), succès => la page se recharge
// et le lecteur s'affiche. Limites du site : >= 1,5 s avant validation, 30 s max, 429 si trop d'essais.
(() => {
  'use strict';
  if (!/japscan/i.test(location.hostname)) return;

  const TAG = '[JapscanSkip]';
  const FIRST_DELAY = [2200, 3600]; // ms entre l'apparition du puzzle et le 1er clic
  const RETRY_DELAY = [1500, 2500]; // ms entre deux essais
  const MAX_TRIES = 3;              // essais par puzzle
  const FAIL_KEY = '__jsk_fail';    // échecs récents (sessionStorage) -> coupe l'auto si ça boucle
  const solver = globalThis.__jskSolver;

  const rand = (a, b) => a + Math.random() * (b - a);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const recentFails = () => {
    try {
      const now = Date.now();
      return JSON.parse(sessionStorage.getItem(FAIL_KEY) || '[]').filter((t) => now - t < 3 * 60e3);
    } catch (e) { return []; }
  };
  const addFail = () => { try { sessionStorage.setItem(FAIL_KEY, JSON.stringify([...recentFails(), Date.now()])); } catch (e) { /* ignore */ } };
  const clearFails = () => { try { sessionStorage.removeItem(FAIL_KEY); } catch (e) { /* ignore */ } };

  function waitFor(sel, timeout) {
    return new Promise((res) => {
      const found = document.querySelector(sel);
      if (found) return res(found);
      const mo = new MutationObserver(() => {
        const el = document.querySelector(sel);
        if (el) { mo.disconnect(); res(el); }
      });
      mo.observe(document, { childList: true, subtree: true });
      setTimeout(() => { mo.disconnect(); res(null); }, timeout);
    });
  }

  async function pixels(strip) {
    const img = strip.querySelector('img');
    if (!img.complete || !img.naturalWidth) {
      await img.decode().catch(() => new Promise((r) => img.addEventListener('load', r, { once: true })));
    }
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height);
    return { w: c.width, h: c.height, data: d.data };
  }

  // Attend la réponse du site après un clic sur "Valider".
  function waitResult(msg, btn) {
    return new Promise((res) => {
      const t0 = Date.now();
      const iv = setInterval(() => {
        const s = msg.textContent || '';
        let r = null;
        if (/v[ée]rifi[ée]/i.test(s)) r = 'ok';
        else if (/tentatives|[ée]coul[ée]|expir/i.test(s)) r = 'reload';
        else if (s && !btn.disabled) r = /trop rapide/i.test(s) ? 'fast' : 'ko';
        else if (Date.now() - t0 > 12000) r = 'timeout';
        if (r) { clearInterval(iv); res(r); }
      }, 100);
    });
  }

  function setDesc(txt) {
    const d = document.getElementById('jc-desc');
    if (d) d.textContent = txt;
  }

  async function run() {
    const btn = await waitFor('#jc-submit', 20000);
    if (!btn || !solver) return;
    const t0 = Date.now();
    const box = document.getElementById('jc-strips');
    const msg = document.getElementById('jc-msg');
    const strips = [...box.querySelectorAll('.jc-strip')];
    if (strips.length < 2) return;

    let ranked;
    try {
      ranked = solver.rankOrders(await Promise.all(strips.map(pixels)));
    } catch (e) {
      console.warn(TAG, 'échec du solveur', e);
      return;
    }
    const apply = (order) => order.forEach((i) => box.appendChild(strips[i]));
    apply(ranked[0].order);
    console.log(TAG, 'ordres candidats', ranked.slice(0, MAX_TRIES).map((r) => r.order.join('') + ' (' + r.cost.toFixed(1) + ')').join(', '));

    if (recentFails().length >= 3) {
      setDesc('🤖 Japscan Skip : ordre proposé, vérifie puis valide (auto en pause après plusieurs échecs)');
      return;
    }
    setDesc('🤖 Japscan Skip : remise en ordre automatique…');
    await sleep(Math.max(0, rand(...FIRST_DELAY) - (Date.now() - t0)));

    for (let k = 0, tries = 0; tries < MAX_TRIES && k < ranked.length; tries++) {
      apply(ranked[k].order);
      btn.click();
      const r = await waitResult(msg, btn);
      console.log(TAG, 'essai', tries + 1, 'ordre', ranked[k].order.join(''), '->', r, msg.textContent);
      if (r === 'ok') { clearFails(); return; }
      if (r === 'reload' || r === 'timeout') { addFail(); return; }
      if (r === 'ko') { addFail(); k++; }
      await sleep(rand(...RETRY_DELAY));
    }
    setDesc('🤖 Japscan Skip : pas trouvé, à toi de jouer');
  }

  // Nettoyage des données de la v0.2 (diagnostic), si elle a tourné.
  try { indexedDB.deleteDatabase('jsk-diag'); sessionStorage.removeItem('__jsk_events'); } catch (e) { /* ignore */ }

  run();
})();
