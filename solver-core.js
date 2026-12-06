// Japscan Skip — cœur du solveur (fonctions pures, testables hors navigateur).
// Une bande = { w, h, data } avec data = RGBA (Uint8ClampedArray, comme getImageData).
// Chaque bande a ~4 px de bruit coloré en haut et en bas ; la bande la plus haute (reste
// de la découpe 250 = 62+62+62+64) est la dernière.
(function (root) {
  'use strict';
  const K = 11;       // largeur du flou horizontal (px)
  const N = 3;        // nombre de lignes propres comparées de chaque côté
  const EXTRA = 2;    // lignes ignorées en plus après le bruit (artefacts JPEG)
  const GRAD = 0.5;   // poids de l'extrapolation de pente à travers le trou

  function hfRow(s, r) {
    const { w, data } = s;
    let sum = 0;
    let i = r * w * 4;
    for (let x = 0; x < w - 1; x++, i += 4) {
      sum += Math.abs(data[i + 4] - data[i]) + Math.abs(data[i + 5] - data[i + 1]) + Math.abs(data[i + 6] - data[i + 2]);
    }
    return sum / ((w - 1) * 3);
  }

  function noiseBounds(s) {
    const h = s.h;
    const hf = new Float64Array(h);
    for (let r = 0; r < h; r++) hf[r] = hfRow(s, r);
    const lt = (hf[0] + hf[1]) / 2;
    const lb = (hf[h - 1] + hf[h - 2]) / 2;
    let t = 0;
    while (t < 10 && hf[t] > 0.6 * lt) t++;
    let b = 0;
    while (b < 10 && hf[h - 1 - b] > 0.6 * lb) b++;
    return { top: t + EXTRA, last: h - b - 1 - EXTRA };
  }

  function lumaRow(s, r) {
    const { w, data } = s;
    const out = new Float64Array(w);
    let i = r * w * 4;
    for (let x = 0; x < w; x++, i += 4) out[x] = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
    return out;
  }

  function hblur(row, k) {
    const w = row.length;
    const pad = k >> 1;
    const out = new Float64Array(w);
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let j = x - pad; j <= x + pad; j++) sum += row[j < 0 ? 0 : j >= w ? w - 1 : j];
      out[x] = sum / k;
    }
    return out;
  }

  function prepare(s) {
    const nb = noiseBounds(s);
    const bottom = [];
    const top = [];
    for (let r = nb.last - N + 1; r <= nb.last; r++) bottom.push(hblur(lumaRow(s, r), K));
    for (let r = nb.top; r < nb.top + N; r++) top.push(hblur(lumaRow(s, r), K));
    return { h: s.h, w: s.w, nb, bottom, top };
  }

  function pairCost(A, B) {
    const w = Math.min(A.w, B.w);
    const ea = A.bottom;
    const eb = B.top;
    const gap = (A.h - 1 - A.nb.last) + B.nb.top;
    let d1 = 0;
    let d2 = 0;
    for (let x = 0; x < w; x++) {
      let ma = 0;
      let mb = 0;
      for (let k = 0; k < N; k++) { ma += ea[k][x]; mb += eb[k][x]; }
      d1 += Math.abs(ma / N - mb / N);
      const ga = (ea[N - 1][x] - ea[0][x]) / (N - 1);
      const gb = (eb[N - 1][x] - eb[0][x]) / (N - 1);
      const pa = ea[N - 1][x] + ga * gap / 2;
      const pb = eb[0][x] - gb * gap / 2;
      d2 += Math.abs(pa - pb);
    }
    return (1 - GRAD) * (d1 / w) + GRAD * (d2 / w);
  }

  function permutations(arr) {
    if (arr.length <= 1) return [arr.slice()];
    const out = [];
    arr.forEach((v, i) => {
      const rest = arr.slice(0, i).concat(arr.slice(i + 1));
      for (const p of permutations(rest)) out.push([v].concat(p));
    });
    return out;
  }

  // Retourne la liste des ordres (indices) triés du plus probable au moins probable.
  function rankOrders(strips) {
    const P = strips.map(prepare);
    const n = P.length;
    const C = [];
    for (let i = 0; i < n; i++) {
      C.push([]);
      for (let j = 0; j < n; j++) C[i].push(i === j ? Infinity : pairCost(P[i], P[j]));
    }
    const hs = strips.map((s) => s.h);
    const tall = Math.max(...hs);
    const lastIdx = hs.filter((h) => h === tall).length === 1 ? hs.indexOf(tall) : -1;
    const all = permutations([...Array(n).keys()]).map((p) => {
      let c = 0;
      for (let k = 0; k < n - 1; k++) c += C[p[k]][p[k + 1]];
      if (lastIdx >= 0 && p[n - 1] !== lastIdx) c += 1e6; // gardé en dernier recours
      return { order: p, cost: c };
    });
    all.sort((a, b) => a.cost - b.cost);
    return all;
  }

  const api = { rankOrders, noiseBounds, pairCost, prepare };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.__jskSolver = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
