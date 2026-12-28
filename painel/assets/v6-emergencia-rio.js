/* Río em Asunción: a subida de 2026 e a comparação com as piores cheias (G1 com as linhas da G2, Davy, 28/12/2026).
   Gráfico navegável com o dedo, o mouse e as setas. Cada texto sai do dado: se o rio baixar, a frase muda sozinha. */
const br = (v, n = 2) => v.toFixed(n).replace(".", ",").replace("-", "−"), MES = "ene. feb. mar. abr. may. jun. jul. ago. sep. oct. nov. dic.".split(" ");
export const dia = d => +d.slice(8) + " " + MES[+d.slice(5, 7) - 1], dias = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const AZ = "#1f2c66", CZ = "#4a4e58", CORES = { 1905: "#6b7280", 1983: "#b45309", 1992: "#0f766e", 2015: "#7c3aed", 2016: "#7c3aed" };
export function resumo(R) {
  const c = R.crecida, s = c.serie.filter(q => q[1] != null), [ud, u] = s[s.length - 1], [mD, m] = c.min, [pD, p] = c.pico, [aD, ant] = c.anterior;
  const record = p > ant, sube = u >= p, cai = Math.round((p - u) * 100), lejos = cai >= 100 ? `${br(p - u)} m` : `${cai} cm`;
  const titulo = !sube ? `Bajó ${lejos} desde el ${record ? "récord" : "máximo"} del ${dia(pD)}` : record ? "Nunca estuvo tan alto desde 1904" : `El récord es ${br(ant)} m, de ${aD.slice(0, 4)}`;
  const linea = sube ? `Subió ${br(u - m)} m en ${dias(mD, ud)} días` : u > c.cota ? `Sigue ${br(u - c.cota)} m sobre el nivel crítico` : `El nivel crítico es ${br(c.cota)} m`;
  return { u, ud, record, sube, titulo, linea, ant, anoAnt: aD.slice(0, 4), anoPico: pD.slice(0, 4), pico: p };
}
const el = (t, a, x = "") => `<${t} ${Object.entries(a).map(([k, v]) => `${k}="${v}"`).join(" ")}>${x}</${t}>`;
/* base comum: eixo, leitura por toque e por teclado */
function quadro(cx, { y0 = 0, y1 = 10, n, x, desenho, ler, hoje, i, guarda, rotulo, eixoX }) {
  cx.innerHTML = `<p class="rl"></p><div class="rg" tabindex="0" role="slider" aria-label="${rotulo}" aria-valuemin="0" aria-valuemax="${n - 1}"></div>`;
  const g = cx.querySelector(".rg"), l = cx.querySelector(".rl"); i = i == null || i >= n ? hoje : i;
  const pinta = () => {
    const w = g.clientWidth; if (!w) return;
    const livre = innerHeight - 64 - g.getBoundingClientRect().top - (g.closest(".rola")?.scrollTop || 0), h = Math.round(Math.max(126, Math.min(250, livre)));
    const E = { w, h, t: 18, b: 24, l: 26, r: 12 }, X = k => E.l + (w - E.l - E.r) * x(k), Y = v => h - E.b - (h - E.b - E.t) * (v - y0) / (y1 - y0);
    let s = ""; for (const v of [...(y0 < 0 ? [y0] : []), 0, 5, 10]) s += el("line", { x1: E.l, x2: w - E.r, y1: Y(v), y2: Y(v), stroke: "#e1e3e8" }) + el("text", { x: E.l - 6, y: Y(v) + 4, "text-anchor": "end", fill: CZ }, String(v).replace("-", "−"));
    s += eixoX(X, h - 6); s += desenho(X, Y, E, i);
    g.innerHTML = `<svg width="${w}" height="${h}" aria-hidden="true">${s}</svg>`; g._X = X;
    l.innerHTML = ler(i); g.setAttribute("aria-valuenow", i); g.setAttribute("aria-valuetext", l.textContent);
  };
  const vai = k => { if (k != i) { i = k; guarda(i == hoje ? null : i); pinta(); } };
  const mira = e => { const px = e.clientX - g.getBoundingClientRect().left; let m = 0, d = 1e9; for (let k = 0; k < n; k++) { const q = Math.abs(g._X(k) - px); if (q < d) { d = q; m = k; } } vai(m); };
  g.onpointerdown = e => { g.setPointerCapture?.(e.pointerId); mira(e); }; g.onpointermove = e => { if (e.pointerType == "mouse" || e.buttons) mira(e); };
  g.onpointerup = g.onpointercancel = e => { if (e.pointerType != "mouse") vai(hoje); }; g.onpointerleave = e => { if (e.pointerType == "mouse") vai(hoje); };
  g.onkeydown = e => { const p = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10, Home: -n, End: n }[e.key]; if (!p) return; e.preventDefault(); vai(Math.max(0, Math.min(n - 1, i + p))); };
  pinta(); const ro = new ResizeObserver(() => g.isConnected ? pinta() : ro.disconnect()); ro.observe(g);
}
const linha = (v, X, Y) => { let d = "", s = false; v.forEach((q, i) => { if (q == null) { s = false; return; } d += (s ? "L" : "M") + X(i).toFixed(1) + " " + Y(q).toFixed(1); s = true; }); return d; };
const guia = (X, i, E) => el("line", { x1: X(i), x2: X(i), y1: E.t, y2: E.h - E.b, stroke: "#9aa0ad" });
const bola = (x, y, c) => el("circle", { cx: x, cy: y, r: 5, fill: c, stroke: "#fff", "stroke-width": 2 });
const sinal = (a, b) => { const k = Math.round((a - b) * 100); return k ? `${k > 0 ? "+" : "−"}${Math.abs(k)} cm en un día` : "igual que el día anterior"; };
const teto = v => { const m = Math.max(...v.filter(q => q != null)); return m > 9.8 ? m + .5 : 10; };
const m2 = v => br(v).replace("-", "−");
export function subida(cx, R, i, guarda) {
  const s = R.crecida.serie, z = resumo(R), n = s.length, V = s.map(q => q[1]), piso = Math.min(...V.filter(v => v != null)) < 0 ? -2 : 0;
  quadro(cx, { n, i, guarda, y0: piso, y1: teto(V), x: k => k / (n - 1), hoje: n - 1, rotulo: "Altura del río por día", eixoX: (X, y) => el("text", { x: X(0), y, fill: CZ }, dia(s[0][0])) + el("text", { x: X(n - 1), y, "text-anchor": "end", fill: CZ }, dia(s[n - 1][0])),
    ler: k => V[k] == null ? `<b>${dia(s[k][0])}</b> sin dato` : `<b>${dia(s[k][0])}: ${m2(V[k])} m</b> ${k && V[k - 1] != null ? sinal(V[k], V[k - 1]) : ""}`,
    desenho: (X, Y, E, k) => { const L = linha(V, X, Y); return (V.includes(null) ? "" : el("path", { d: L + `L${X(n - 1)} ${Y(piso)}L${X(0)} ${Y(piso)}Z`, fill: "#dfe6f4" })) + el("line", { x1: E.l, x2: E.w - E.r, y1: Y(z.ant), y2: Y(z.ant), stroke: "#1a1c20", "stroke-dasharray": "4 4" }) + el("text", { x: E.l + 6, y: Y(z.ant) + 16, fill: "#1a1c20" }, `${z.record ? "Récord anterior" : "Récord"}: ${br(z.ant)} m, ${z.anoAnt}`)
      + el("path", { d: L, fill: "none", stroke: AZ, "stroke-width": 3, "stroke-linejoin": "round" }) + guia(X, k, E) + (V[k] == null ? "" : bola(X(k), Y(V[k]), AZ)); } });
}
const ATUAL = "2026", TRACO = { 1905: "2 4", 1983: "8 4", 1992: "none", 2015: "10 3 2 3" };
const amostra = (c, a) => `<svg width="18" height="8" aria-hidden="true"><line x1="0" x2="18" y1="4" y2="4" stroke="${c}" stroke-width="${a == ATUAL ? 4 : 2}" stroke-dasharray="${TRACO[a] || "none"}"/></svg>`;
export const maisRapida = R => { const C = R.cheias, h = C[ATUAL].v.length - 1; return h < 60 && [1905, 1983, 1992, 2015].every(q => C[q].v[h] < C[ATUAL].v[h]); };
const mais = (d, k) => new Date(Date.parse(d) + k * 864e5).toISOString().slice(0, 10);
export function cheias(cx, R, i, guarda) {
  const C = R.cheias, A = [1905, 1983, 1992, 2015, ATUAL], n = 61, hoje = Math.min(60, C[ATUAL].v.length - 1), v = a => C[a].v, cor = a => a == ATUAL ? AZ : CORES[a];
  quadro(cx, { n, i, guarda, x: k => k / (n - 1), hoje, rotulo: "Días desde que el río pasó 5,50 metros", eixoX: (X, y) => [0, 20, 40, 60].map(k => el("text", { x: X(k), y, fill: CZ, "text-anchor": k == 0 ? "start" : k == 60 ? "end" : "middle" }, k ? k + " días" : "0")).join(""),
    ler: k => `<b>${k ? `${k} ${k > 1 ? "días" : "día"} después de pasar 5,50 m` : "El día que pasó 5,50 m"}</b><span class="sr">. </span><span class="rc">${[...A].reverse().map(a => `<span>${amostra(cor(a), a)}${v(a)[k] == null ? `${a} <b>sin dato</b>` : `${dia(mais(C[a].de, k))} ${mais(C[a].de, k).slice(0, 4)} <b>${br(v(a)[k])} m</b>`}<span class="sr">. </span></span>`).join("")}</span>`,
    desenho: (X, Y, E, k) => A.map(a => el("path", { d: linha(v(a), X, Y), fill: "none", stroke: cor(a), "stroke-width": a == ATUAL ? 4 : 2, "stroke-dasharray": TRACO[a] || "none", "stroke-linejoin": "round" })).join("") + guia(X, k, E) + A.map(a => v(a)[k] != null ? bola(X(k), Y(v(a)[k]), cor(a)) : "").join("") + el("text", { x: X(hoje) + (hoje > 50 ? -4 : 9), y: Y(v(ATUAL)[hoje]) + (hoje > 50 ? -10 : 4), "text-anchor": hoje > 50 ? "end" : "start", fill: AZ, "font-weight": 700 }, ATUAL) });
  cx.insertAdjacentHTML("afterbegin", `<h2>${maisRapida(R) ? "Ninguna de estas subió tan rápido" : "Comparada con las peores"}</h2>`);
  cx.insertAdjacentHTML("beforeend", `<p class="rp">La crecida de 1982-83 llegó a ${br(C[1983].pico[0])} m recién el ${dia(C[1983].pico[1])} de 1983. Meteorología, alturas diarias desde 1904.</p>`);
}
