/* Modo Asunción do painel de emergência: V2 «Claro de ponta a ponta» com as cores C1 (escolhas do Davy em 18/12/2026).
   Duas partes: o motor do mapa (mapa.js da rodada _opcoes/rodada-f5-visual-2026-12-17, com o modo tormenta e os ganchos pintar/pontos da F6a) e a tela adaptada
   ao painel. Gerador dos dados: montar_mapa_de_asuncion.py (assets/emergencia-asu-*). */
/* Motor visual do modo Asunción (rodada F5-visual, 17/12/2026). Escrito do zero, sem biblioteca.
   Camadas: relevo pré-renderizado (WebP, rampa nossa) + água num fragment shader WebGL2 + traços e nomes num canvas 2D.
   Dados (ferramentas/montar_base_visual.py): grade.webp (nível de chegada da água, em cm, e barrio de cada célula de
   30 m), corrente.webp (fase ao longo do leito, estimada pela forma, não medida), base.json (barrios e tabela de área).
   Água: o nível de chegada é interpolado (Catmull-Rom 4x4, preso entre os 4 vizinhos) e a borda sai de fwidth, nítida em
   qualquer zoom. Cor pela profundidade. Faixa de incerteza (+1,7 m) listrada. Movimento: a mancha chega com mola sem
   nunca mostrar menos água que o dado (a área do dado que o desenho ainda não encheu aparece como lâmina clara) e riscos
   discretos que descem o rio. Sem WebGL2: o mesmo desenho em canvas 2D, sem riscos. Reduzir movimento: parado.
   Pausa com a aba escondida e com o mapa fora da tela. Área por barrio: tabela de 5 em 5 cm, nunca percorre células. */
(function () {
  "use strict";
  const reduzir = matchMedia("(prefers-reduced-motion: reduce)");
  const MEDIR = /[?&]medir=1/.test(location.search);
  const OCIOSO = +(new URLSearchParams(location.search).get("ocioso") || 20000); // riscos param 20 s depois do último toque
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const TEMAS = {
    claro: { orla: "#c3dbf1", varzea: "#6b9fd6", fundo: "#2c63a8", canal: "#24508f", margem: "#2c63a8", fora: "#e6e9e6", sel: "#1f2c66",
      lumRef: 0.88, riscos: 0.5, linha: "rgba(31,44,102,.20)", cidade: "rgba(31,44,102,.55)", selLinha: "#1f2c66",
      txt: "#2b2f38", txtForte: "#1f2c66", halo: "rgba(255,255,255,.92)", rio: "#24508f" },
    escuro: { orla: "#a6d2fb", varzea: "#4f9be6", fundo: "#2f72cc", canal: "#163a78", margem: "#8cc0f2", fora: "#0b1322", sel: "#e8eefc",
      lumRef: 0.16, riscos: 0.38, linha: "rgba(210,222,250,.16)", cidade: "rgba(210,222,250,.5)", selLinha: "#ffffff",
      txt: "#d9e1f0", txtForte: "#ffffff", halo: "rgba(6,12,26,.88)", rio: "#a6d2fb" }
  };

  /* ---------- dados (uma vez por página) ---------- */
  let DADOS = null;
  const img = (base, u) => fetch(base + u).then(r => r.blob()).then(b => createImageBitmap(b, { premultiplyAlpha: "none", colorSpaceConversion: "none" }));
  /* base.json (70 KB) basta para os números: o texto aparece antes do mapa */
  /* F6a: uma promessa só; dois pedidos ao mesmo tempo (o mapa e o temporal) não criam dois DADOS */
  let baseP = null;
  function carregarBase(base) { return baseP || (baseP = carregarBase0(base)); }
  async function carregarBase0(base) {
    if (DADOS) return DADOS;
    const j = await fetch(base + "base.json").then(r => r.json());
    let corrP = null; const corr = () => corrP || (corrP = img(base, "corrente.webp")); // só o movimento usa: pedida depois do mapa
    const t = j.tabela, nb = j.barrios.length;
    // tabela acumulada: células com água em cada barrio com o nível em t.de_cm + k * t.passo_cm
    const acum = j.barrios.map((b, i) => { const a = new Float32Array(t.n); let s = 0; t.por_barrio[i].forEach((v, k) => { s += v; a[k] = s; }); return a; });
    const lat = (j.limites[1] + j.limites[3]) / 2;
    DADOS = { j, grade: null, corr, acum, nb, asp: Math.cos(lat * Math.PI / 180), ha: j.ha_celula, vies: j.vies_relevo_m, relevo: {} };
    // caixa da cidade
    const cid = [1e9, 1e9, -1e9, -1e9]; j.barrios.forEach(b => { cid[0] = Math.min(cid[0], b.caixa[0]); cid[1] = Math.min(cid[1], b.caixa[1]); cid[2] = Math.max(cid[2], b.caixa[2]); cid[3] = Math.max(cid[3], b.caixa[3]); });
    DADOS.cid = cid;
    return DADOS;
  }
  async function carregar(base) {
    await carregarBase(base);
    if (!DADOS.grade) DADOS.grade = await (DADOS.gradeP || (DADOS.gradeP = img(base, "grade.webp")));
    return DADOS;
  }
  /* relevo em duas etapas: a versão leve (14 KB) desenha o mapa logo; a cheia entra por cima quando chega */
  function relevo(base, tema, leve) {
    const k = tema + (leve ? "-leve" : "");
    if (!DADOS.relevo[k]) DADOS.relevo[k] = fetch(base + "relevo-" + k + ".webp").then(r => r.blob()).then(b => createImageBitmap(b));
    return DADOS.relevo[k];
  }
  const economia = () => !!(navigator.connection && navigator.connection.saveData);

  /* área com água: lê a tabela (interpolação entre os passos de 5 cm) */
  function celulas(i, cm) {
    const t = DADOS.j.tabela, k = (cm - t.de_cm) / t.passo_cm, a = DADOS.acum[i];
    if (k <= 0) return 0; if (k >= t.n - 1) return a[t.n - 1];
    const k0 = Math.floor(k), f = k - k0; return a[k0] + (a[k0 + 1] - a[k0]) * f;
  }
  function contar(nivel) {
    const D = DADOS, cmin = nivel * 100, cmax = (nivel + D.vies) * 100; let smin = 0, smax = 0;
    const lista = D.j.barrios.map((b, i) => { const mn = celulas(i, cmin), mx = celulas(i, cmax); smin += mn; smax += mx;
      return { i: i + 1, nome: b.nome, hamin: mn * D.ha, hamax: mx * D.ha, pmin: 100 * mn / b.cel, pmax: 100 * mx / b.cel }; })
      .filter(b => b.hamax >= 1).sort((x, y) => (y.hamin - x.hamin) || (y.hamax - x.hamax));
    return { hamin: smin * D.ha, hamax: smax * D.ha, lista };
  }

  /* ---------- shader ---------- */
  const VS = `#version 300 es
  void main(){ vec2 p = vec2(float((gl_VertexID<<1)&2), float(gl_VertexID&2)); gl_Position = vec4(p*2.-1., 0., 1.); }`;
  const FS = `#version 300 es
  precision highp float;
  uniform sampler2D uRel, uGrade, uCorr;
  uniform vec2 uRes, uCentro, uTam;
  uniform float uEsc, uAsp, uDpr, uNivel, uDado, uMargem, uTempo, uMov, uSel, uLumRef, uRiscos, uBic;
  uniform vec3 cOrla, cVarzea, cFundo, cCanal, cMargem, cFora, cSel;
  out vec4 o;
  ivec2 TAM;
  float custo(ivec2 q){ q = clamp(q, ivec2(0), TAM - 1); vec4 t = texelFetch(uGrade, q, 0);
    float c = floor(t.r*255.+.5)*256. + floor(t.g*255.+.5); return c < .5 ? -900. : (c > 65533. ? 9000. : c - 500.); }
  vec4 cr(float t){ float t2 = t*t, t3 = t2*t; return vec4(-.5*t3+t2-.5*t, 1.5*t3-2.5*t2+1., -1.5*t3+2.*t2+.5*t, .5*t3-.5*t2); }
  float nivelChegada(vec2 p){
    p -= .5; vec2 i = floor(p), f = p - i; vec4 wx = cr(f.x), wy = cr(f.y); ivec2 b = ivec2(i); float s = 0.;
    for (int y = 0; y < 4; y++) { float r = 0.; for (int x = 0; x < 4; x++) r += custo(b + ivec2(x-1, y-1)) * wx[x]; s += r * wy[y]; }
    float a = custo(b), c1 = custo(b + ivec2(1,0)), c2 = custo(b + ivec2(0,1)), c3 = custo(b + ivec2(1,1));
    return clamp(s, min(min(a,c1),min(c2,c3)), max(max(a,c1),max(c2,c3)));
  }
  float bilinear(vec2 p){ p -= .5; ivec2 b = ivec2(floor(p)); vec2 f = fract(p);
    return mix(mix(custo(b), custo(b+ivec2(1,0)), f.x), mix(custo(b+ivec2(0,1)), custo(b+ivec2(1,1)), f.x), f.y); }
  float fase(ivec2 q){ q = clamp(q, ivec2(0), TAM - 1); vec4 t = texelFetch(uCorr, q, 0); return (floor(t.g*255.+.5)*256. + floor(t.b*255.+.5))/32. - 1000.; }
  float h1(float n){ return fract(sin(n*127.1)*43758.5453); }
  /* riscos: traços curtos ao longo da corrente; duas camadas defasadas meio ciclo para a velocidade variável não torcer o desenho */
  float riscos(vec2 cel, float leito){
    vec2 p = cel - .5; ivec2 b = ivec2(floor(p)); vec2 f = fract(p);
    float f00 = fase(b), f10 = fase(b+ivec2(1,0)), f01 = fase(b+ivec2(0,1)), f11 = fase(b+ivec2(1,1));
    float s = mix(mix(f00,f10,f.x), mix(f01,f11,f.x), f.y);
    vec2 g = vec2((f10-f00)+(f11-f01), (f01-f00)+(f11-f10)) * .5; g.x /= uAsp;
    if (dot(g,g) < 1e-6) return 0.;
    vec2 d = normalize(g), nrm = vec2(-d.y, d.x);
    float forca = texelFetch(uCorr, clamp(ivec2(cel), ivec2(0), TAM-1), 0).r;
    float pxc = uEsc;                            // px de tela por célula
    float L = 6. / pxc;                          // trilhas de 6 px
    float across = dot(cel * vec2(uAsp, 1.), nrm) / L, lane = floor(across), dl = abs(fract(across) - .5);
    float hl = h1(lane + 17.);
    if (hl < .55) return 0.;                     // só parte das trilhas tem risco
    float vel = mix(3., 26., forca) * mix(.18, 1., leito);  // px/s, só desenho
    float P = 90.;                               // um risco a cada 90 px de tela
    float T = 3.;
    float a = 0.;
    for (int k = 0; k < 2; k++) {
      float ph = fract(uTempo / T + float(k) * .5), w = 1. - abs(2. * ph - 1.);
      float u = fract((s * pxc - ph * T * vel) / P + hl * 7.31 + float(k) * .37);
      float dash = smoothstep(0., .03, u) * (1. - smoothstep(.03, .2, u));
      a += w * dash;
    }
    return a * (1. - smoothstep(.12, .3, dl));
  }
  void main(){
    TAM = ivec2(uTam);
    vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr;
    vec2 cel = uCentro + (px - uRes / uDpr * .5) / vec2(uEsc * uAsp, uEsc);
    vec2 uv = cel / uTam;
    bool fora = any(lessThan(uv, vec2(0.))) || any(greaterThan(uv, vec2(1.)));
    vec3 rel = fora ? cFora : texture(uRel, uv).rgb;
    float c = fora ? 9000. : (uBic > 0. ? nivelChegada(cel) : bilinear(cel));
    float e = max(fwidth(c), 1.);
    float aN = clamp((uNivel - c) / e + .5, 0., 1.);
    float aD = clamp((uDado - c) / e + .5, 0., 1.);
    float aM = uMargem > 0. ? clamp((uDado + uMargem - c) / e + .5, 0., 1.) : 0.;
    float prof = (max(uNivel, uDado) - c) / 100.;
    float leito = smoothstep(-450., -850., c);
    vec3 w = mix(cOrla, cVarzea, smoothstep(0., .5, prof));
    w = mix(w, cFundo, smoothstep(.5, 3., prof));
    w = mix(w, cCanal, leito);
    float lum = dot(rel, vec3(.299, .587, .114));
    w *= mix(1., clamp(lum / uLumRef, .7, 1.25), .22);   // o relevo aparece por baixo da água
    vec3 col = rel;
    if (uSel > 0.) { vec4 t = texelFetch(uGrade, clamp(ivec2(cel), ivec2(0), TAM-1), 0);
      if (abs(t.b*255. - uSel) < .5) col = mix(col, cSel, .14); }
    float listra = step(fract((gl_FragCoord.x + gl_FragCoord.y) / (7. * uDpr)), .38);
    float faixa = aM * (1. - max(aN, aD));
    col = mix(col, cMargem, faixa * mix(.10, .44, listra));
    float lam = aD * (1. - aN);
    col = mix(col, mix(w, vec3(1.), .35), lam * .55);
    col = mix(col, w, aN * .92);
    if (uMov > 0. && aN > 0.) col = mix(col, vec3(1.), riscos(cel, leito) * aN * uRiscos);
    o = vec4(col, 1.);
  }`;

  function compilar(gl) {
    const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
    const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }
  function textura(gl, img, filtro, mip) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : filtro);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filtro);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  /* ---------- mola (duração percebida, sem quique: a água não quica) ---------- */
  function Mola(dur) { this.k = Math.pow(2 * Math.PI / dur, 2); this.c = 4 * Math.PI / dur; this.x = 0; this.v = 0; this.alvo = 0; this.ativa = false; }
  Mola.prototype.passo = function (dt) { const n = 4, h = dt / n; for (let i = 0; i < n; i++) { const a = -this.k * (this.x - this.alvo) - this.c * this.v; this.v += a * h; this.x += this.v * h; } };

  /* ---------- relógio único ---------- */
  const mapas = new Set(); let raf = 0, tAnt = 0;
  function precisa() { if (document.hidden) return false; for (const m of mapas) if (m.precisa()) return true; return false; }
  function acordar() { if (!raf && precisa()) { tAnt = 0; raf = requestAnimationFrame(quadro); } }
  function quadro(t) { raf = 0; const dt = tAnt ? Math.min(0.1, (t - tAnt) / 1000) : 1 / 60; tAnt = t;
    for (const m of mapas) m.quadro(dt, t / 1000); if (precisa()) raf = requestAnimationFrame(quadro); }
  document.addEventListener("visibilitychange", () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else acordar(); });
  reduzir.addEventListener("change", () => { for (const m of mapas) m.pedir(); acordar(); });

  /* ---------- um mapa ---------- */
  class Mapa {
    constructor(el, D, rel, o) {
      this.el = el; this.D = D; this.o = o; this.tema = Object.assign({}, TEMAS[o.tema], o.temaExtra || {});
      el.classList.add("mz"); el.innerHTML = '<canvas class="mz-agua"></canvas><canvas class="mz-nomes" aria-hidden="true"></canvas>';
      this.cv = el.querySelector(".mz-agua"); this.cn = el.querySelector(".mz-nomes");
      this.pad = o.pad || { t: 0, r: 0, b: 0, l: 0 };
      this.dado = o.nivel; this.sel = 0; this.nomesPrio = [];
      this.molaN = new Mola(0.32); this.molaN.x = this.molaN.alvo = o.nivel;
      this.molaV = [new Mola(0.5), new Mola(0.5), new Mola(0.5)]; // centro x, y, escala (log)
      this.vistaAlvo = null; this.sujo = true; this.nomesSujos = true; this.visivel = true; this.degradado = false;
      this.qps = []; this.ultimoUso = performance.now(); this.modoT = false;
      this.gl = o.forcar2d ? null : this.cv.getContext("webgl2", { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: MEDIR });
      if (this.gl) {
        try { this.iniciarGL(rel); } catch (e) { console.warn("WebGL2 falhou, canvas 2D", e); this.gl = null; }
      }
      if (!this.gl) { this.cv.remove(); el.insertAdjacentHTML("afterbegin", '<canvas class="mz-agua"></canvas>'); this.cv = el.querySelector(".mz-agua"); this.iniciar2D(rel); }
      const sw = this.gl && /swiftshader|llvmpipe|software|basic render/i.test(this.renderer || "");
      this.software = !this.gl || sw;
      this.dprMax = this.software ? 1 : 2;
      if (this.gl && this.software) { this.gl.uniform1f(this.u.uBic, 0); this.degradado = true; } // sem placa: borda bilinear e mapa parado
      new ResizeObserver(() => { this.medidas(); this.pedir(true); }).observe(el);
      new IntersectionObserver(es => { this.visivel = es[0].isIntersecting; acordar(); }, { threshold: 0.02 }).observe(el);
      ["pointerdown", "keydown", "wheel", "touchstart"].forEach(k => document.addEventListener(k, () => { this.ultimoUso = performance.now(); acordar(); }, { capture: true, passive: true }));
      const arrastou = this.gestos(el);
      el.addEventListener("click", ev => { if (!o.aoTocar || arrastou()) return; const r = el.getBoundingClientRect(); const k = this.barrioEm(ev.clientX - r.left, ev.clientY - r.top); o.aoTocar(k); });
      this.medidas(); this.vista(this.vistaCidade(), false);
      mapas.add(this); acordar();
    }
    /* F6a: tormenta = sem água além do leito, sem faixa, sem riscos; o relevo fica lavado pelo CSS (.mz-tormenta) */
    tormenta(on) { this.modoT = !!on; this.el.classList.toggle("mz-tormenta", this.modoT); this.chave2d = null; this.pedir(true); }
    trocarRelevo(rel) { if (this.perdido) return; if (this.gl) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0); gl.deleteTexture(this.tx[0]); this.tx[0] = textura(gl, rel, gl.LINEAR, true); } else this.rel = rel; this.relCheio = true; this.pedir(); }
    /* zoom pelos botões, pela pinça (dois dedos) ou ctrl + roda; um dedo continua rolando a página */
    zBase() { return this.encaixe(this.vistaCidade())[2]; }
    zoom(f, animar = true) { const z = this.molaV[2], b = this.zBase(), l = this.limitar([this.molaV[0].x, this.molaV[1].x, Math.max(b - 0.3, Math.min(b + 2.8, (z.ativa ? z.alvo : z.x) + Math.log(f)))]), alvo = l[2];
      this.molaV[0].alvo = l[0]; this.molaV[1].alvo = l[1]; if (!animar || reduzir.matches) { this.molaV[0].x = l[0]; this.molaV[1].x = l[1]; } else { this.molaV[0].ativa = this.molaV[1].ativa = true; } z.alvo = alvo;
      if (!animar || reduzir.matches) { z.x = alvo; z.v = 0; z.ativa = false; } else z.ativa = true; this.ultimoUso = performance.now(); this.pedir(true); acordar(); }
    mover(dx, dy) { const s = this.esc, D = this.D; this.molaV.forEach(m => { m.ativa = false; m.v = 0; });
      const l = this.limitar([this.molaV[0].x - dx / (s * D.asp), this.molaV[1].x - dy / s, this.molaV[2].x]);
      this.molaV[0].x = this.molaV[0].alvo = l[0]; this.molaV[1].x = this.molaV[1].alvo = l[1]; this.ultimoUso = performance.now(); this.pedir(true); acordar(); }
    gestos(el) {
      let toques = null, arr = null, arrastou = false;
      el.addEventListener("touchstart", ev => { if (ev.touches.length === 1 && this.esc > Math.exp(this.zBase()) * 1.15 && this.o.aoUmDedo) this.o.aoUmDedo(); if (ev.touches.length === 2) { const [a, b] = ev.touches; toques = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }; } }, { passive: true });
      el.addEventListener("touchmove", ev => { if (ev.touches.length !== 2 || !toques) return; ev.preventDefault(); const [a, b] = ev.touches;
        const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x = (a.clientX + b.clientX) / 2, y = (a.clientY + b.clientY) / 2;
        this.mover(x - toques.x, y - toques.y); this.zoom(d / toques.d, false); toques = { d, x, y }; arrastou = true; }, { passive: false });
      el.addEventListener("touchend", ev => { if (ev.touches.length < 2) toques = null; if (this.o.aoMudarVista) this.o.aoMudarVista(); });
      el.addEventListener("wheel", ev => { if (!ev.ctrlKey) return; ev.preventDefault(); this.zoom(Math.exp(-ev.deltaY / 300), false); }, { passive: false });
      // mouse: arrastar move o mapa ampliado (no toque, um dedo é da página)
      el.addEventListener("pointerdown", ev => { if (ev.pointerType !== "mouse") return; arr = { x: ev.clientX, y: ev.clientY }; arrastou = false; });
      addEventListener("pointermove", ev => { if (!arr) return; const dx = ev.clientX - arr.x, dy = ev.clientY - arr.y; if (!arrastou && Math.hypot(dx, dy) < 5) return; arrastou = true; el.style.cursor = "grabbing"; this.mover(dx, dy); arr = { x: ev.clientX, y: ev.clientY }; });
      addEventListener("pointerup", () => { arr = null; el.style.cursor = ""; setTimeout(() => arrastou = false, 0); });
      return () => arrastou;
    }
    get modo() { return this.gl ? (this.software ? "WebGL2 (sem placa de vídeo)" : "WebGL2") : "canvas 2D"; }
    iniciarGL(rel) {
      const gl = this.gl, D = this.D; this.prog = compilar(gl); gl.useProgram(this.prog);
      const dbg = gl.getExtension("WEBGL_debug_renderer_info"); this.renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : "";
      this.tx = [textura(gl, rel, gl.LINEAR, true), textura(gl, D.grade, gl.NEAREST, false), null];
      if (!reduzir.matches && !economia() && !this.o.parado) setTimeout(() => D.corr().then(c => { if (this.perdido || this.degradado) return; this.tx[2] = textura(gl, c, gl.NEAREST, false); this.pedir(); acordar(); }), 400);
      this.u = {}; const n = gl.getProgramParameter(this.prog, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(this.prog, i); this.u[a.name] = gl.getUniformLocation(this.prog, a.name); }
      gl.uniform1i(this.u.uRel, 0); gl.uniform1i(this.u.uGrade, 1); gl.uniform1i(this.u.uCorr, 2);
      const T = this.tema; ["orla", "varzea", "fundo", "canal", "margem", "fora", "sel"].forEach(k => gl.uniform3fv(this.u["c" + k[0].toUpperCase() + k.slice(1)], hex(T[k])));
      gl.uniform1f(this.u.uLumRef, T.lumRef); gl.uniform1f(this.u.uBic, 1); gl.uniform1f(this.u.uRiscos, T.riscos);
      gl.uniform2f(this.u.uTam, D.j.largura, D.j.altura); gl.uniform1f(this.u.uAsp, D.asp); gl.uniform1f(this.u.uMargem, D.vies * 100);
      this.cv.addEventListener("webglcontextlost", ev => { ev.preventDefault(); this.perdido = true; });
    }
    iniciar2D(rel) {
      // plano B: relevo + água calculada na CPU na grade de 30 m e ampliada com suavização (borda macia, sem riscos)
      const D = this.D, W = D.j.largura, H = D.j.altura, c = document.createElement("canvas"); c.width = W; c.height = H;
      const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(D.grade, 0, 0); const d = x.getImageData(0, 0, W, H).data;
      this.cust = new Float32Array(W * H); this.gid = new Uint8Array(W * H);
      for (let i = 0; i < W * H; i++) { const v = d[i * 4] * 256 + d[i * 4 + 1]; this.cust[i] = v === 0 ? -900 : v > 65533 ? 9000 : v - 500; this.gid[i] = d[i * 4 + 2]; }
      // a água do plano B é calculada em meia resolução (a ampliação suavizada esconde): 4x menos trabalho por nível
      const w2 = W >> 1, h2 = H >> 1, c2 = new Float32Array(w2 * h2); for (let y = 0; y < h2; y++) for (let xx = 0; xx < w2; xx++) c2[y * w2 + xx] = this.cust[2 * y * W + 2 * xx];
      this.cust = c2; this.w2 = w2; this.h2 = h2; c.width = w2; c.height = h2;
      this.ag = c; this.agImg = x.createImageData(w2, h2); this.rel = rel; this.ctx = this.cv.getContext("2d");
    }
    medidas() { const r = this.el.getBoundingClientRect(); this.W = Math.max(1, r.width); this.H = Math.max(1, r.height); this.dpr = Math.min(devicePixelRatio || 1, this.dprMax || 2);
      for (const c of [this.cv, this.cn]) { const w = Math.round(this.W * (c === this.cn ? Math.min(devicePixelRatio || 1, 2) : this.dpr)), h = Math.round(this.H * (c === this.cn ? Math.min(devicePixelRatio || 1, 2) : this.dpr)); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } } }

    /* vista: caixa em células, com folga para os painéis (pad) */
    encaixe(cx) { const D = this.D, p = this.pad, w = Math.max(40, this.W - p.l - p.r), h = Math.max(40, this.H - p.t - p.b);
      const s = Math.min(w / ((cx[2] - cx[0]) * D.asp), h / (cx[3] - cx[1]));
      return this.limitar([(cx[0] + cx[2]) / 2 - ((p.l - p.r) / 2) / (s * D.asp), (cx[1] + cx[3]) / 2 - ((p.t - p.b) / 2) / s, Math.log(s)]); }
    limitar(a) { const D = this.D, W = D.j.largura, H = D.j.altura, sMin = Math.max(this.W / (W * D.asp), this.H / H), s = Math.max(sMin, Math.exp(a[2]));
      const mx = this.W / 2 / (s * D.asp), my = this.H / 2 / s;
      return [Math.max(mx, Math.min(W - mx, a[0])), Math.max(my, Math.min(H - my, a[1])), Math.log(s)]; }
    vistaCidade() { const c = this.D.cid, m = 4; return [c[0] - m, c[1] - m, c[2] + m, c[3] + m]; }
    vistaBarrio(k) { const b = this.D.j.barrios[k - 1].caixa, m = Math.max(10, (b[2] - b[0]) * 0.7, (b[3] - b[1]) * 0.7); return [b[0] - m, b[1] - m, b[2] + m, b[3] + m]; }
    vista(cx, animar = true) {
      const a = this.encaixe(cx); this.caixa = cx;
      if (!animar || reduzir.matches || !this.ja) { this.molaV.forEach((m, i) => { m.x = m.alvo = a[i]; m.v = 0; m.ativa = false; }); this.ja = true; }
      else this.molaV.forEach((m, i) => { m.alvo = a[i]; m.ativa = true; });
      this.pedir(true); acordar();
    }
    get centro() { return [this.molaV[0].x, this.molaV[1].x]; }
    get esc() { return Math.exp(this.molaV[2].x); }
    tela(gx, gy) { const s = this.esc, c = this.centro; return [this.W / 2 + (gx - c[0]) * s * this.D.asp, this.H / 2 + (gy - c[1]) * s]; }
    celula(px, py) { const s = this.esc, c = this.centro; return [c[0] + (px - this.W / 2) / (s * this.D.asp), c[1] + (py - this.H / 2) / s]; }

    /* nível: arrastar segue o dedo; saltar anima com mola. Nunca menos água que o dado (lâmina) */
    nivel(v, animar) { this.dado = v; const m = this.molaN; m.alvo = v;
      if (!animar || reduzir.matches || !this.visivel) { m.x = v; m.v = 0; m.ativa = false; } else m.ativa = true;
      this.pedir(); acordar(); }
    selecionar(k) { this.sel = k || 0; this.nomesSujos = true; this.vista(k ? this.vistaBarrio(k) : this.vistaCidade(), true); }
    nomes(lista) { if (lista.join() === this.nomesPrio.join()) return; this.nomesPrio = lista; this.nomesSujos = true; this.pedir(); }
    pedir(tudo) { this.sujo = true; if (tudo) this.nomesSujos = true; acordar(); }
    movimento() { return !this.modoT && !!this.gl && !!(this.tx && this.tx[2]) && !reduzir.matches && !this.degradado && !this.o.parado && (MEDIR || performance.now() - this.ultimoUso < OCIOSO); }
    precisa() { const mov = this.movimento(); if (this.movAntes && !mov) this.sujo = true; this.movAntes = mov; // ao parar, um quadro parado sem riscos
      return this.visivel && (this.sujo || this.molaN.ativa || this.molaV.some(m => m.ativa) || mov); }

    quadro(dt, t) {
      if (this.molaN.ativa) { const m = this.molaN; m.passo(dt); this.sujo = true;
        if ((Math.abs(m.x - m.alvo) < 0.005 && Math.abs(m.v) < 0.05) || dt > 0.06) { m.x = m.alvo; m.v = 0; m.ativa = false; } }
      if (this.molaV.some(m => m.ativa)) { this.molaV.forEach(m => { if (!m.ativa) return; m.passo(dt); if (Math.abs(m.x - m.alvo) < 1e-3 && Math.abs(m.v) < 1e-3) { m.x = m.alvo; m.v = 0; m.ativa = false; } });
        this.sujo = true; this.nomesSujos = true; }
      const mov = this.movimento();
      // riscos a 30 quadros por segundo: metade do trabalho, o olho não vê diferença
      if (mov && !this.sujo) { this.acc = (this.acc || 0) + dt; if (this.acc < 1 / 30 - 0.004) return; this.acc = 0; }
      if (MEDIR || mov) { this.qps.push(performance.now()); while (this.qps.length && performance.now() - this.qps[0] > 2000) this.qps.shift(); }
      // aparelho que não aguenta: abaixo de 20 desenhos/s por 2 s com o mapa sem uso, volta ao mapa parado sozinho
      if (mov && !MEDIR && this.qps.length && this.qps.length < 40 && performance.now() - (this.t0 || (this.t0 = performance.now())) > 3000 && performance.now() - this.ultimoUso > 2000) { this.degradado = true; this.el.dataset.mov = "parado (aparelho lento)"; }
      this.desenhar(t);
      if (this.nomesSujos) { this.desenharNomes(); this.nomesSujos = false; }
      this.sujo = false;
    }
    desenhar(t) {
      window.__desenhos = (window.__desenhos || 0) + 1; // medição (medicao/medir_desempenho.py)
      if (this.gl) return this.desenharGL(t);
      this.desenhar2D();
    }
    nivelDesenho() { return this.dado < 1 ? -1 : this.molaN.x; } // bajante: o relevo não vê o fundo do rio, o mapa mostra só o leito
    desenharGL(t) {
      const gl = this.gl, u = this.u, c = this.centro;
      gl.viewport(0, 0, this.cv.width, this.cv.height);
      [0, 1, 2].forEach(i => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, this.tx[i] || this.tx[1]); });
      gl.uniform2f(u.uRes, this.cv.width, this.cv.height); gl.uniform1f(u.uDpr, this.cv.width / this.W);
      gl.uniform2f(u.uCentro, c[0], c[1]); gl.uniform1f(u.uEsc, this.esc);
      const bj = this.dado < 1, n = this.nivelDesenho(), T = this.modoT;
      gl.uniform1f(u.uNivel, T ? 0 : bj ? -100 : n * 100); gl.uniform1f(u.uDado, T ? 0 : bj ? -100 : Math.max(this.dado, n) * 100);
      gl.uniform1f(u.uMargem, T || bj ? 0 : this.D.vies * 100);
      gl.uniform1f(u.uTempo, t || 0); gl.uniform1f(u.uMov, this.tx[2] && this.movimento() && !this.molaV.some(m => m.ativa) ? 1 : 0); gl.uniform1f(u.uSel, this.modoT ? 0 : this.sel);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    desenhar2D() {
      const D = this.D, W = this.w2, H = this.h2, d = this.agImg.data, T = this.tema, bj = this.dado < 1;
      const MT = this.modoT, nv = MT ? 0 : bj ? -100 : this.nivelDesenho() * 100, nd = MT ? 0 : bj ? -100 : Math.max(this.dado, this.nivelDesenho()) * 100, nm = MT || bj ? -1e9 : nd + D.vies * 100;
      const chave = nv + "|" + nd + "|" + this.sel;
      if (chave !== this.chave2d) { this.chave2d = chave;
        const cO = hex(T.orla).map(v => v * 255), cV = hex(T.varzea).map(v => v * 255), cF = hex(T.fundo).map(v => v * 255), cC = hex(T.canal).map(v => v * 255), cM = hex(T.margem).map(v => v * 255);
        for (let i = 0; i < W * H; i++) { const c = this.cust[i], q = i * 4;
          if (c <= nv) { const p = (Math.max(nv, nd) - c) / 100, col = c < -500 ? cC : p < 0.5 ? cO.map((v, k) => v + (cV[k] - v) * p / 0.5) : p < 3 ? cV.map((v, k) => v + (cF[k] - v) * (p - 0.5) / 2.5) : cF;
            d[q] = col[0]; d[q + 1] = col[1]; d[q + 2] = col[2]; d[q + 3] = 235; }
          else if (c <= nd) { d[q] = cO[0]; d[q + 1] = cO[1]; d[q + 2] = cO[2]; d[q + 3] = 150; }
          else if (c <= nm) { const x = i % W, y = (i / W) | 0, l = (x + y) % 4 < 2; d[q] = cM[0]; d[q + 1] = cM[1]; d[q + 2] = cM[2]; d[q + 3] = l ? 140 : 50; }
          else d[q + 3] = 0; }
        this.ag.getContext("2d").putImageData(this.agImg, 0, 0); }
      const x = this.ctx, k = this.cv.width / this.W, [a0, b0] = this.tela(0, 0), [a1, b1] = this.tela(D.j.largura, D.j.altura);
      x.setTransform(k, 0, 0, k, 0, 0); x.fillStyle = T.fora; x.fillRect(0, 0, this.W, this.H);
      x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high"; x.drawImage(this.rel, a0, b0, a1 - a0, b1 - b0); x.drawImage(this.ag, a0, b0, a1 - a0, b1 - b0);
    }

    /* nomes e limites: canvas 2D por cima, redesenhado só quando muda a vista, o nível ou o barrio */
    desenharNomes() {
      const x = this.cn.getContext("2d"), k = this.cn.width / this.W, T = this.tema, D = this.D, s = this.esc;
      x.setTransform(k, 0, 0, k, 0, 0); x.clearRect(0, 0, this.W, this.H);
      const tr = (p) => this.tela(p[0], p[1]);
      const anel = a => { x.beginPath(); a.forEach((p, i) => { const [X, Y] = tr(p); i ? x.lineTo(X, Y) : x.moveTo(X, Y); }); x.closePath(); };
      x.lineJoin = "round";
      if (this.o.pintar) this.o.pintar(x, this, anel);
      x.strokeStyle = T.linha; x.lineWidth = s > 2.2 ? 1 : 0.7;
      D.j.barrios.forEach((b, i) => { if (i + 1 === this.sel) return; b.aneis.forEach(a => { anel(a); x.stroke(); }); });
      if (this.sel) { const an = D.j.barrios[this.sel - 1].aneis; // na tormenta o barrio é opaco: contorno duplo (branco por baixo, escuro por cima) para passar de 3:1 em qualquer classe
        if (this.modoT) { x.strokeStyle = "#ffffff"; x.lineWidth = 5; an.forEach(a => { anel(a); x.stroke(); }); }
        x.strokeStyle = T.selLinha; x.lineWidth = this.modoT ? 2.2 : 2; an.forEach(a => { anel(a); x.stroke(); }); }
      if (this.o.pontos) this.o.pontos(x, this);
      // nomes: escolhido, depois os da lista (mais água primeiro), depois o resto se couber; nunca encostando nem cortado
      const ocup = (this.o.livre || []).map(r => [r.l, r.t, r.r, r.b]);
      // exclusões (painéis flutuantes) em px do mapa
      const pode = (bx) => bx[0] > 4 && bx[2] < this.W - 4 && bx[1] > 4 && bx[3] < this.H - 4 && !ocup.some(q => !(bx[2] < q[0] || bx[0] > q[2] || bx[3] < q[1] || bx[1] > q[3]));
      const rot = (txt, gx, gy, estilo) => {
        const [X0, Y0] = this.tela(gx, gy); x.font = estilo.f; const w = x.measureText(txt).width;
        // desvio de colisão: no lugar, ou um pouco acima ou abaixo (o nome continua dentro do barrio)
        let X = X0, Y = Y0, bx = null;
        for (const dy of [0, -13, 13]) { const b = [X0 - w / 2 - 2, Y0 + dy - 8, X0 + w / 2 + 2, Y0 + dy + 8]; if (pode(b)) { bx = b; Y = Y0 + dy; break; } }
        if (!bx) return false; ocup.push(bx);
        x.textAlign = "center"; x.textBaseline = "middle"; x.lineWidth = 3.2; x.strokeStyle = T.halo; x.strokeText(txt, X, Y); x.fillStyle = estilo.c; x.fillText(txt, X, Y); return true;
      };
      const lim = D.j.limites, gx = lon => (lon - lim[0]) / (lim[2] - lim[0]) * D.j.largura, gy = lat => (lim[3] - lat) / (lim[3] - lim[1]) * D.j.altura;
      const forte = { f: "700 13px 'Open Sans',system-ui,sans-serif", c: T.txtForte }, normal = { f: "600 13px 'Open Sans',system-ui,sans-serif", c: T.txt };
      if (this.sel) { const b = D.j.barrios[this.sel - 1]; rot(b.nome, b.rot[0], b.rot[1], { f: "700 14px 'Open Sans',system-ui,sans-serif", c: T.txtForte }); }
      rot("Río Paraguay", gx(-57.6545), gy(-25.3335), { f: "italic 600 13px 'Open Sans',system-ui,sans-serif", c: T.rio });
      const max = this.o.maxNomes || 8; let n = 0;
      for (const kk of this.nomesPrio) { if (n >= max) break; if (kk === this.sel) continue; const b = D.j.barrios[kk - 1]; if (rot(b.nome, b.rot[0], b.rot[1], forte)) n++; }
      if (this.o.todosNomes) D.j.barrios.forEach((b, i) => { if (n >= (this.o.tetoNomes || max * 3) || i + 1 === this.sel || this.nomesPrio.includes(i + 1)) return; if (rot(b.nome, b.rot[0], b.rot[1], normal)) n++; });
      this.nNomes = n;
      (this.o.lugares || []).forEach(l => rot(l[0], gx(l[1]), gy(l[2]), { f: "600 13px 'Open Sans',system-ui,sans-serif", c: T.txt }));
      // escala gráfica, embaixo à esquerda da área livre
      const m = this.o.escala; if (m) { const pxKm = 1000 / (D.j.ha_celula ? Math.sqrt(D.j.ha_celula * 10000 / D.asp) : 30.8) * s; const km = pxKm > 70 ? 1 : 2, L = km * pxKm;
        const X = m.l, Y = this.H - m.b; x.strokeStyle = T.txt; x.lineWidth = 1.5; x.beginPath(); x.moveTo(X, Y - 4); x.lineTo(X, Y); x.lineTo(X + L, Y); x.lineTo(X + L, Y - 4); x.stroke();
        x.font = "600 13px 'Open Sans',system-ui,sans-serif"; x.textAlign = "left"; x.textBaseline = "bottom"; x.lineWidth = 3; x.strokeStyle = T.halo; x.strokeText(km + " km", X + L + 6, Y + 2); x.fillStyle = T.txt; x.fillText(km + " km", X + L + 6, Y + 2); }
    }

    barrioEm(px, py) { const [cx, cy] = this.celula(px, py), D = this.D;
      for (let i = 0; i < D.j.barrios.length; i++) { const b = D.j.barrios[i]; if (cx < b.caixa[0] || cx > b.caixa[2] || cy < b.caixa[1] || cy > b.caixa[3]) continue;
        for (const a of b.aneis) { let dentro = false; for (let p = 0, q = a.length - 1; p < a.length; q = p++) { const [xi, yi] = a[p], [xj, yj] = a[q];
          if ((yi > cy) !== (yj > cy) && cx < (xj - xi) * (cy - yi) / (yj - yi) + xi) dentro = !dentro; } if (dentro) return i + 1; } }
      return 0; }
    qpsAgora() { return this.qps.length / 2; }
  }

  window.MAPA = {
    async criar(el, o) { const [D, rel] = await Promise.all([carregar(o.base), carregarBase(o.base).then(() => relevo(o.base, o.relevo || o.tema, true))]);
      const m = new Mapa(el, D, rel, o); relevo(o.base, o.relevo || o.tema, false).then(r => m.trocarRelevo(r)); return m; },
    carregar, carregarBase, contar, get dados() { return DADOS; }, TEMAS
  };
})();


/* Tela do modo Asunción no painel (V2 + C1, 18/12/2026) com a TORMENTA como 3º estado da chave (F6a-3, escolha do Davy em 18/12/2026, com R1 e B1).
   Base: a tela que está no painel (v6-emergencia-asuncion.js, parte 2), sem mudar o modo rio. O que entra:
   - chave Crecida | Bajante | Tormenta; na Tormenta somem a régua, a água além do leito e a faixa de 1,7 m;
   - relevo C1 lavado em cinza (CSS no canvas do mapa) e o barrio pintado pela série (Luz | Agua | Señal), opaco,
     com a mesma cor da legenda; árvores e semáforos por cima das linhas e por baixo dos nomes;
   - rótulo «La ciudad después de la tormenta del 8 de diciembre» logo abaixo do mapa (no barrio tocado vira
     «<Barrio> después de la tormenta…»), e a linha «Fuente:» da tormenta no lugar da do rio;
   - estado no endereço (?ver=tormenta&serie=agua&b=12&q=…): F5 e «voltar» guardam o lugar;
   - o temporal (171 KB) só baixa quando a pessoa abre a Tormenta.
   Parâmetros de teste: ?temporal=vazio | erro, ?fonte=fora, ?2d=1, ?mov=0. */
(function () {
  "use strict";
  const Q = new URLSearchParams(location.search);
  // os dados moram na mesma pasta deste arquivo: vale no painel (/v6/assets/) e na página solta (assets/, na raiz ou numa subpasta)
  const ASSETS = document.currentScript && document.currentScript.src ? new URL("./", document.currentScript.src).href : "../assets/";
  const BASE = ASSETS + "emergencia-asu-";
  const TEMPORAL = ASSETS + "emergencia-temporal.json"; // 171 KB: só baixa quando a pessoa toca «Tormenta»
  const MQ = matchMedia("(min-width: 1000px)");
  const LENTO = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const e = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const MES = ["ene.", "feb.", "mar.", "abr.", "may.", "jun.", "jul.", "ago.", "sep.", "oct.", "nov.", "dic."];
  const MESL = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const dataCurta = iso => { const [y, m, d] = iso.split("-"); return `${+d} ${MES[+m - 1]} ${y}`; };
  const m2 = v => v.toFixed(2).replace(".", ",");
  const ha = v => { const r = v >= 1000 ? Math.round(v / 10) * 10 : v >= 100 ? Math.round(v / 5) * 5 : Math.round(v); return r.toLocaleString("es-PY"); };
  const pct = v => (v < 1 && v > 0 ? "<1" : Math.round(v));
  const IC = {
    info: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
    cidade: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    busca: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="m20 20-4.2-4.2"/></svg>',
    seta: '<svg class="tt-seta" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
    subir: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 15 6-6 6 6"/></svg>',
    aviso: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v6M12 16.5v.5"/></svg>'
  };
  const CHEIAS = [1983, 1992, 2014, 2015, 2019], SECAS = [2021, 2024], ROT = { 2015: "2015–16" };
  const MIN = -2, MAX = 10;
  const LUGARES = [["Chaco'i", -57.6655, -25.2395], ["Clorinda (Argentina)", -57.7205, -25.2875], ["Lambaré", -57.622, -25.3465]];
  const C1 = { orla: "#b4d4f6", varzea: "#3f86e0", fundo: "#1a5cc0", canal: "#164a9c", margem: "#1a5cc0" };
  let G, H, HOJE, mapa, PC = MQ.matches;
  const anoMax = y => H.anos[y] && { v: H.anos[y][0], d: H.anos[y][1] };
  const anoMin = y => H.anos[y] && { v: H.anos[y][2], d: H.anos[y][3] };
  function rankBaixo(y) { const v = H.anos[y][2]; for (let a = y - 1; a >= +Object.keys(H.anos)[0]; a--) if (H.anos[a] && H.anos[a][2] <= v) return a; return null; }
  function crecidas(v) { let n = 0, dentro = false, abaixo = 999; const i0 = H.cm.length - 1;
    for (let i = 0; i < H.cm.length; i++) { const c = H.cm[i]; if (c == null) continue; if (c >= v * 100) { if (!dentro && abaixo >= 90) n++; dentro = true; abaixo = 0; } else { abaixo++; if (abaixo >= 90) dentro = false; } }
    return H.cm[i0] != null && H.cm[i0] >= v * 100 ? n - 1 : n; }
  function diasAbaixo(y, v = 0) { const i0 = Math.round((Date.UTC(y, 0, 1) - Date.parse(H.inicio)) / 864e5); let n = 0; for (let i = Math.max(0, i0); i < i0 + 366 && i < H.cm.length; i++) if (H.cm[i] != null && H.cm[i] < v * 100) n++; return n; }

  const st = { nivel: 0, fonte: "hoy", sel: 0, modo: "crecida", busca: "", todos: false, como: false, lido: null,
    ver: "rio", serie: "luz", selT: 0, buscaT: "", todosT: false, fonteT: false };

  /* ======================= TORMENTA: dados ======================= */
  const SERIE = { luz: ["sin_luz", "sin luz", "Luz"], agua: ["sin_agua", "sin agua", "Agua"], senal: ["sin_senal", "sin señal", "Señal"] };
  // relatos: uma cor (violeta, longe do azul do rio, do laranja de «afetado» e do vermelho do alerta), 4 classes.
  // A classe 1 passa de 1,5:1 contra o cinza do relevo lavado, e «sin datos» leva listra (não depende só da cor).
  const CLS = [[176, 170, 210], [144, 137, 194], [106, 90, 168], [71, 48, 138]];
  const ARV = "#1a6034", SEMA = "#1a1c20";
  const valida = iso => !!iso && !isNaN(Date.parse(iso));
  const py = iso => new Date(Date.parse(iso.length === 10 ? iso + "T12:00:00-03:00" : iso) - 3 * 3600e3); // Paraguai, UTC-3 o ano todo
  const diaC = iso => valida(iso) ? `${py(iso).getUTCDate()} ${MES[py(iso).getUTCMonth()]}` : "";
  const diaL = iso => valida(iso) ? `${py(iso).getUTCDate()} de ${MESL[py(iso).getUTCMonth()]}` : "";
  const hh = iso => { const d = py(iso); return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };
  const hojePY = () => py(new Date().toISOString()).toISOString().slice(0, 10);
  const n = v => Math.round(v || 0).toLocaleString("es-PY");
  const pl = (k, um, varios) => `${n(k)}&nbsp;${k === 1 ? um : varios}`;
  const tira = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  let T = null, cargaT = null;
  function carregarT() {
    if (!cargaT) cargaT = (Q.get("temporal") === "erro" ? Promise.reject(new Error("simulado")) : fetch(TEMPORAL, { cache: "no-cache" }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }))
      .then(j => MAPA.carregarBase(BASE).then(() => { G = MAPA.dados; T = prepararT(j); })).catch(err => { T = { erro: String(err) }; cargaT = null; });
    return cargaT;
  }
  function prepararT(j) {
    const nb = G.j.barrios.length;
    if (Q.get("temporal") === "vazio") j = { ...j, mapa_emergencia: { ok: true, lido_em: j.mapa_emergencia.lido_em, relatos_por_barrio: [], arboles: [], barrios_sin_ine: ["San José"] }, semaforos: { ok: true, lido_em: j.semaforos.lido_em, dado_de: j.semaforos.dado_de, pontos: [] } };
    const me = { ...(j.mapa_emergencia || {}) }, sm = { ...(j.semaforos || {}) };
    if (Q.get("fonte") === "fora") me.ok = false; // a parte do mapa cidadão fica a da última cópia boa (coletor)
    const B = G.j.barrios.map((b, i) => ({ k: i + 1, nome: b.nome, rel: null, semIne: (me.barrios_sin_ine || []).includes(b.nome), arv: { n: 0, lev: 0 }, sem: [] }));
    (me.relatos_por_barrio || []).forEach(r => { const b = B[(r.k || 0) - 1]; if (b) b.rel = r; });
    const lim = G.j.limites, gx = lon => (lon - lim[0]) / (lim[2] - lim[0]) * G.j.largura, gy = lat => (lim[3] - lat) / (lim[3] - lim[1]) * G.j.altura;
    const arv = (me.arboles || []).filter(a => a.k >= 1 && a.k <= nb).map(a => ({ ...a, gx: gx(a.lon), gy: gy(a.lat) }));
    arv.forEach(a => { const b = B[a.k - 1].arv; if (a.levantado) b.lev++; else b.n++; });
    const semAsu = (sm.pontos || []).filter(p => p.k >= 1 && p.k <= nb), inst = semAsu.filter(p => p.estado !== "sin_implementar");
    const fora = semAsu.filter(p => p.estado === "fuera_de_servicio").map(p => ({ ...p, gx: gx(p.lon), gy: gy(p.lat) }));
    fora.forEach(p => B[p.k - 1].sem.push(p));
    const rel = me.relatos_por_barrio || [], soma = k => rel.reduce((s, r) => s + (r[k] || 0), 0);
    const prim = arv.map(a => a.primera).filter(valida).sort();
    return { B, nb, arv, fora, me, sm, temRel: rel.length > 0, relLido: rel.length > 0 || me.ok !== false, temArv: arv.length > 0, arvLido: arv.length > 0 || me.ok !== false,
      temSem: semAsu.length > 0, semLido: semAsu.length > 0 || sm.ok !== false,
      falla: soma("con_falla"), falla24: soma("con_falla_24h"), arbGrave: soma("arbol_grave"), comRel: rel.filter(r => r.con_falla > 0).length,
      comArbGrave: rel.filter(r => r.arbol_grave > 0).length,
      semInst: inst.length, semImpl: semAsu.length - inst.length, semNoRev: semAsu.filter(p => p.estado === "no_revisado").length, semSinEst: sm.sem_coordenada || 0,
      arvCaidas: arv.filter(a => !a.levantado).length, arvLev: arv.filter(a => a.levantado).length, arvMarcas: arv.reduce((s, a) => s + (a.marcas || 1), 0),
      arvDe: prim[0], arvAte: prim[prim.length - 1], relDe: me.relatos_primero_asuncion, relAte: me.relatos_ultimo,
      dataDe: me.lido_em || j.coletado_em, tinta: {}, classes: {} };
  }
  /* taxa por 100 viviendas (INE 2022): o barrio grande não parece pior só por ter mais casas */
  const taxa = (b, s) => b.rel && b.rel.viviendas_ine > 0 ? 100 * (b.rel[SERIE[s][0]] || 0) / b.rel.viviendas_ine : null;
  const fmt1 = v => (Math.round(v * 10) / 10).toLocaleString("es-PY", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  function classes(s) { // quartis, escritos com uma casa decimal e sem faixa repetida
    if (s in T.classes) return T.classes[s];
    const v = T.B.map(b => taxa(b, s)).filter(x => x > 0).sort((a, b) => a - b);
    if (v.length < 4) return (T.classes[s] = null);
    const q = p => Math.round(v[Math.floor(p * (v.length - 1))] * 10) / 10;
    return (T.classes[s] = { cortes: [q(.25), q(.5), q(.75)] });
  }
  function classe(b, s) { const c = classes(s), x = taxa(b, s); if (!c || x == null) return -1; if (!(x > 0)) return 0; // zero com viviendas: 1ª classe; listra só sem viviendas
    const r = Math.round(x * 10) / 10; return r < c.cortes[0] ? 0 : r < c.cortes[1] ? 1 : r < c.cortes[2] ? 2 : 3; }
  function tinta(s) { if (T.tinta[s]) return T.tinta[s]; return (T.tinta[s] = T.B.map(b => classe(b, s))); }
  const rgb = c => `rgb(${c.join(",")})`;

  /* ======================= TORMENTA: desenho no mapa (ganchos do motor) ======================= */
  let listra = null;
  function padraoListra(x) { if (listra) return listra; const c = document.createElement("canvas"); c.width = c.height = 8; const k = c.getContext("2d");
    k.strokeStyle = "rgba(60,64,80,.38)"; k.lineWidth = 1.2; k.beginPath(); k.moveTo(-2, 10); k.lineTo(10, -2); k.moveTo(-2, 2); k.lineTo(2, -2); k.moveTo(6, 10); k.lineTo(10, 6); k.stroke(); return (listra = x.createPattern(c, "repeat")); }
  function pintar(x, m, anel) {
    if (st.ver !== "tormenta" || !T || T.erro) return;
    const tt = tinta(st.serie), pat = padraoListra(x);
    G.j.barrios.forEach((b, i) => { const c = tt[i];
      x.beginPath(); b.aneis.forEach(a => { a.forEach((p, j) => { const [X, Y] = m.tela(p[0], p[1]); j ? x.lineTo(X, Y) : x.moveTo(X, Y); }); x.closePath(); });
      if (c >= 0) { x.fillStyle = rgb(CLS[c]); x.fill("evenodd"); }
      else { x.fillStyle = pat; x.fill("evenodd"); } });
  }
  function pontos(x, m) {
    if (st.ver !== "tormenta" || !T || T.erro) return;
    const perto = m.esc > Math.exp(m.zBase()) * 1.6, r = perto ? 4.6 : 3.3, W = m.W, Hh = m.H;
    T.arv.forEach(a => { const [X, Y] = m.tela(a.gx, a.gy); if (X < -6 || X > W + 6 || Y < -6 || Y > Hh + 6) return;
      x.beginPath(); x.arc(X, Y, r, 0, 7); // contorno branco: a árvore aparece até sobre o barrio mais escuro
      if (a.levantado) { x.fillStyle = "#fff"; x.fill(); x.strokeStyle = ARV; x.lineWidth = 1.4; x.stroke(); }
      else { x.fillStyle = ARV; x.fill(); x.strokeStyle = "#fff"; x.lineWidth = 1.5; x.stroke(); } });
    const s = perto ? 13 : 10;
    T.fora.forEach(p => { const [X, Y] = m.tela(p.gx, p.gy); if (X < -8 || X > W + 8 || Y < -8 || Y > Hh + 8) return;
      x.fillStyle = SEMA; x.strokeStyle = "#fff"; x.lineWidth = 1.6; x.beginPath(); x.roundRect(X - s / 2, Y - s / 2, s, s, 2); x.fill(); x.stroke();
      x.beginPath(); x.moveTo(X - s / 2 + 2.5, Y + s / 2 - 2.5); x.lineTo(X + s / 2 - 2.5, Y - s / 2 + 2.5); x.stroke(); });
  }

  /* ======================= TORMENTA: textos (espanhol do Paraguai) ======================= */
  const periodo = () => valida(T.relDe) && valida(T.relAte) ? `del ${diaL(T.relDe).replace(/ de diciembre$/, "")} al ${diaL(T.relAte)}` : "en el período disponible";
  const copia = (o, nome) => `<p class="tt-falla">${IC.aviso}<span>Los datos ${nome} no cargaron; mostramos la última copia${valida(o.lido_em) ? ` del ${diaC(o.lido_em)}, ${hh(o.lido_em)}&nbsp;h` : ""}.</span></p>`;
  function rotulo() {
    if (!T) return `<p class="tt-tit">La ciudad después de la tormenta del 8 de diciembre</p><p class="tt-carga">Cargando los datos de la tormenta…</p>`;
    if (T.erro) return `<p class="tt-tit">La ciudad después de la tormenta del 8 de diciembre</p><p class="tt-falla">${IC.aviso}<span>Los datos de la tormenta no cargaron. Probá de nuevo en un rato.</span></p><button type="button" class="t-mais" data-reintentar>Probar de nuevo</button>`;
    const b = st.selT && T.B[st.selT - 1];
    return `<p class="tt-tit">${b ? `${e(b.nome)} después de la tormenta del 8 de diciembre` : "La ciudad después de la tormenta del 8 de diciembre"}</p>
      ${b && !PC ? "" : `<p class="tt-sub">Reportes y árboles marcados por vecinos desde el 11 de diciembre; no es la crecida del río.${valida(T.dataDe) ? ` Datos al ${diaC(T.dataDe)}, ${hh(T.dataDe)}&nbsp;h.` : ""}</p>`}
      ${T.me.ok === false ? copia(T.me, "del mapa ciudadano") : ""}${T.sm.ok === false ? copia(T.sm, "de semáforos") : ""}`;
  }
  const semTit = () => { const d = T.sm.dado_de, hoje = valida(d) && d.slice(0, 10) === hojePY() && T.sm.ok !== false;
    return hoje ? "Semáforos que no funcionan hoy" : `Semáforos que no funcionaban el ${diaL(d) || "último día leído"}`; };
  function detalhe(b) {
    const r = b.rel, d = [];
    if (r) d.push(`${n(r.sin_luz)} sin luz · ${n(r.sin_agua)} sin agua · ${n(r.sin_senal)} sin señal`);
    else if (b.semIne) d.push("La fuente de los reportes no separa este barrio.");
    else d.push(T.relLido ? "Sin reportes de vecinos." : "No se pudieron leer los reportes.");
    const a = [b.arv.n ? pl(b.arv.n, "árbol caído", "árboles caídos") : "Sin árboles marcados", b.arv.lev ? pl(b.arv.lev, "levantado", "levantados") : "",
      b.sem.length ? pl(b.sem.length, "semáforo fuera", "semáforos fuera") : ""].filter(Boolean);
    d.push(a.join(" · ") + ".");
    if (r && r.arbol_grave) d.push(`${pl(r.arbol_grave, "aviso", "avisos")} de árbol grave en los reportes`);
    return d;
  }
  function linhaBarrio(b, ficha) {
    const on = st.selT === b.k, r = b.rel, v = r ? `${n(r.con_falla)} <i>reportes</i>` : "—";
    const ext = (on || ficha) && b.sem.length ? `<small class="tt-cruces">Semáforos fuera: ${b.sem.map(p => e(p.interseccion)).join("; ")}.</small>` : "";
    const ver = on && !ficha && !PC ? `<span class="tt-ver" data-vermapa role="button" tabindex="0">${IC.subir}Ver en el mapa</span>` : "";
    const corpo = `<span class="n">${e(b.nome)}</span><span class="v">${v}</span><small>${detalhe(b).join("<br>")}</small>${ext}`;
    return ficha ? `<div class="tt-bar tt-ficha">${corpo}</div>`
      : `<div class="tt-linha${on ? " on" : ""}"><button class="tt-bar" data-bt="${b.k}" type="button" aria-pressed="${on}">${corpo}</button>${ver}</div>`;
  }
  function numeros() {
    const lin = (t, v, nota) => `<div class="tt-lin"><span>${t}</span><span class="v">${v}</span>${nota ? `<small>${nota}</small>` : ""}</div>`;
    const rel = T.temRel ? lin("Reportes con luz, agua o señal caída", n(T.falla), `${periodo().replace(/^./, c => c.toUpperCase())}, en ${T.comRel} barrios. ${n(T.falla24)} en las 24&nbsp;h hasta la última lectura.`)
      : lin("Reportes de vecinos", "—", T.relLido ? "Sin reportes todavía." : "No se pudieron leer los reportes.");
    const arv = T.temArv ? lin("Árboles caídos marcados en el mapa", n(T.arvCaidas), `Al menos ${n(T.arvCaidas)}: hay árboles avisados por vecinos que nadie marcó en el mapa.${T.arvLev ? ` Y ${pl(T.arvLev, "ya levantado", "ya levantados")}.` : ""}`)
      : lin("Árboles caídos marcados en el mapa", "—", T.arvLido ? "Sin árboles marcados todavía." : "No se pudieron leer los árboles.");
    // B1: os avisos de árvore dos relatos ficam como número, fora do mapa (não são árvores e não têm lugar exato)
    const avi = T.temRel && T.arbGrave ? lin("Avisos de árbol grave en los reportes", n(T.arbGrave), `No son árboles: un mismo árbol aparece en muchos avisos. Pueden ser árboles que no están en el mapa; mirá tu barrio.`) : "";
    const sem = T.temSem ? lin(semTit(), `${n(T.fora.length)} <i>de ${n(T.semInst)}</i>`, "Estado del mapa público de semáforos, no del día de la tormenta.")
      : lin("Semáforos fuera de servicio", "—", T.semLido ? "Sin datos de semáforos." : "No se pudo leer el mapa de semáforos.");
    return `<div class="tt-nums">${rel}${arv}${avi}${sem}</div>`;
  }
  function legenda() {
    const c = T.temRel && classes(st.serie);
    const f = c && [`menos de ${fmt1(c.cortes[0])}`, `${fmt1(c.cortes[0])} a ${fmt1(c.cortes[1])}`, `${fmt1(c.cortes[1])} a ${fmt1(c.cortes[2])}`, `${fmt1(c.cortes[2])} o más`];
    const esc = c ? `<p class="tt-legt">Reportes ${SERIE[st.serie][1]} por cada 100 viviendas, ${periodo()}</p>
        <div class="tt-esc">${CLS.map((k, i) => `<span><i style="background:${rgb(k)}"></i>${f[i]}</span>`).join("")}<span><i class="nada"></i>sin datos</span></div>`
      : `<p class="tt-legt">${T.relLido ? "Sin reportes para pintar los barrios." : "Sin los reportes, los barrios quedan sin color."}</p><div class="tt-esc"><span><i class="nada"></i>sin datos</span></div>`;
    const sim = !T.temArv && !T.temSem ? "" : `<div class="tt-sim"><span><svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="4.2" fill="${ARV}" stroke="#fff" stroke-width="1.5"/></svg>árbol marcado en el mapa</span>
      <span><svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="3.8" fill="#fff" stroke="${ARV}" stroke-width="1.4"/></svg>ya levantado</span>
      <span><svg viewBox="0 0 14 14" aria-hidden="true"><rect x="2" y="2" width="10" height="10" rx="2" fill="${SEMA}"/><path d="M4.5 9.5l5-5" stroke="#fff" stroke-width="1.5"/></svg>semáforo fuera${valida(T.sm.dado_de) ? ` el ${diaC(T.sm.dado_de)}` : ""}</span></div>`;
    return `<div class="tt-leg">${esc}${sim}</div>`;
  }
  function comoLer() {
    return `<details class="tt-como"${st.comoT ? " open" : ""}><summary>Cómo leer estos números${IC.seta}</summary><div>
      <p><b>Reportes.</b> Cuentan solo los que avisan luz, agua o señal caída. Un vecino puede reportar varias veces, y el número no dice cuántos siguen sin servicio. El mapa ciudadano empezó el 11 de diciembre: los días 8 a 10 no están.</p>
      <p><b>Color del barrio.</b> Reportes por cada 100 viviendas (censo 2022), para que un barrio grande no parezca peor solo por tener más casas.</p>
      <p><b>Árboles.</b> Marcas a menos de 50 m cuentan como un árbol, como hace el mapa ciudadano (${n(T.arvMarcas)} marcas, ${n(T.arv.length)} árboles). El tipo es el más grave marcado.</p>
      <p><b>Avisos de árbol grave.</b> Al reportar su casa, el vecino responde si hay un árbol caído en su cuadra. ${n(T.arbGrave)} respuestas dicen que corta el paso o está sobre cables. Se repiten: cada vecino responde en cada reporte y varios vecinos ven el mismo árbol.</p>
      <p><b>Semáforos.</b> Equipos instalados en Asunción, incluidos los de las avenidas del límite${T.semImpl ? `; ${T.semImpl} puntos previstos sin equipo no entran` : ""}.${T.semNoRev ? ` ${pl(T.semNoRev, "semáforo sin revisar cuenta", "semáforos sin revisar cuentan")} como funcionando.` : ""}${T.semSinEst ? ` ${T.semSinEst === 1 ? "1 punto sin ubicación ni estado no entra" : `${T.semSinEst} puntos sin ubicación ni estado no entran`}.` : ""} El mapa no dice cuáles fallaron por la tormenta.</p>
      <p><b>San José</b> no tiene reportes propios: el mapa de barrios de la fuente (INE) no lo separa.</p></div></details>`;
  }
  function listaT(max = 5) {
    const q = tira(st.buscaT), ord = T.B.slice().sort((a, b) => ((b.rel ? b.rel.con_falla : -1) - (a.rel ? a.rel.con_falla : -1)) || a.nome.localeCompare(b.nome));
    const base = q ? ord.filter(b => tira(b.nome).includes(q)) : st.todosT ? ord : ord.slice(0, max);
    return `<h3 class="tt-h">Barrio por barrio</h3><p class="tt-hsub">Más reportes primero. Tocá uno para ver el detalle.</p>
      <label class="t-busca">${IC.busca}<input type="search" data-buscat placeholder="Buscá tu barrio" aria-label="Buscá tu barrio" value="${e(st.buscaT)}"></label>
      <div class="tt-rows">${base.map(b => linhaBarrio(b)).join("") || `<p class="t-sec">No encontramos ese barrio en Asunción.</p>`}</div>
      ${!q && !st.todosT ? `<button class="t-mais" data-todost type="button">Ver los ${T.nb} barrios</button>` : ""}`;
  }
  const fonteT = () => `<button class="t-fonte" data-fontet type="button" aria-expanded="${st.fonteT}">Fuente: mapaemergencia.org (CC BY 4.0) y mapa público de semáforos</button>
    ${st.fonteT && T && !T.erro ? `<div class="tt-cred"><p>Reportes y árboles: Mapa de Emergencia Gran Asunción, iniciativa ciudadana con reportes anónimos sin verificar. Licencia CC BY 4.0. Datos sumados por barrio y calculados por cada 100 viviendas por El Nacional; el original está en mapaemergencia.org.</p>
      <p>Semáforos: mapa público «${e(T.sm.titulo || "Estado de Semaforos")}» (Google My Maps), sin autor declarado. Viviendas: censo 2022 del INE. Barrios: Municipalidad de Asunción.</p>
      <a href="https://mapaemergencia.org" target="_blank" rel="noopener">Abrir mapaemergencia.org</a><a href="https://creativecommons.org/licenses/by/4.0/deed.es" target="_blank" rel="noopener">Ver la licencia CC BY 4.0</a></div>` : ""}`;
  const serieSeg = () => !T.temRel ? "" : `<div class="t-seg tt-serie" role="group" aria-label="Qué pintar en los barrios">${Object.keys(SERIE).map(k => `<button type="button" data-serie="${k}" aria-pressed="${st.serie === k}" class="${st.serie === k ? "on" : ""}">${SERIE[k][2]}</button>`).join("")}</div>`;

  /* ======================= MODO RIO (igual ao painel) ======================= */
  function contexto() {
    if (st.fonte === "hoy") return `Hoy, ${dataCurta(HOJE.d)}. Medición de Meteorología en el puerto.`;
    if (st.fonte && st.fonte.tipo === "max") return `Pico de ${ROT[st.fonte.ano] || st.fonte.ano}: ${m2(st.fonte.v)} m el ${dataCurta(st.fonte.d)}.`;
    if (st.fonte && st.fonte.tipo === "min") return `Lo más bajo de ${st.fonte.ano}: ${m2(st.fonte.v)} m el ${dataCurta(st.fonte.d)}.`;
    return "Altura elegida por vos.";
  }
  function resumo(c) {
    if (st.nivel < 1) return bajante();
    const k = H.cm ? crecidas(st.nivel) : null, emCurso = HOJE.v >= st.nivel;
    return `<p class="t-faixa">El relieve pone agua en <b>por lo menos ${ha(c.hamin)} ha</b> de Asunción; con el margen, <b>${ha(c.hamax)} ha</b>. El agua real puede llegar más lejos.</p>
      ${k == null ? "" : `<p class="t-sec">${emCurso ? "Antes de esta crecida, el" : "El"} río pasó esta altura en ${k} crecida${k === 1 ? "" : "s"} desde 1904.</p>`}`;
  }
  function bajante() {
    const l = SECAS.map(y => { const m = anoMin(y); if (!m) return ""; const d = rankBaixo(y);
      return `<div class="t-lin"><b>${y}</b><span class="v">${m2(m.v)} m</span><small>${dataCurta(m.d)}${H.cm ? ` · ${diasAbaixo(y)} días` : ""} bajo el cero de la escala${d ? ` · lo más bajo desde ${d}` : ""}</small></div>`; }).join("");
    const m26 = anoMin(2026);
    return `<p class="t-faixa"><b>Río bajo.</b> Las dos bajantes más fuertes desde 1904:</p>${l}
      ${m26 ? `<p class="t-sec">Mínimo de este año: ${m2(m26.v)} m el ${dataCurta(m26.d)}.</p>` : ""}
      <p class="t-sec">Con el río bajo, el relieve satelital no ve el fondo del cauce: el mapa no dibuja la bajante.</p>`;
  }
  function lista(c, max = 5) {
    if (st.nivel < 1) return "";
    const todos = G.j.barrios.map((b, i) => c.lista.find(x => x.i === i + 1) || { i: i + 1, nome: b.nome, hamin: 0, hamax: 0, pmin: 0, pmax: 0 });
    const q = tira(st.busca || "");
    const com = c.lista.filter(b => b.pmax >= 1);
    const base = q ? todos.filter(b => tira(b.nome).includes(q)) : st.todos ? todos.sort((x, y) => (y.hamin - x.hamin) || (y.hamax - x.hamax) || x.nome.localeCompare(y.nome)) : com.slice(0, max);
    const rows = base.map(b => b.pmax < 1 ? `<button class="t-bar${st.sel === b.i ? " on" : ""}" data-b="${b.i}" type="button"><span class="n">${e(b.nome)}</span><span class="v">—</span>
        <small>El cálculo no pone agua acá a esta altura. El agua puede llegar por desagües y arroyos: seguí los avisos de la Municipalidad.</small></button>`
      : `<button class="t-bar${st.sel === b.i ? " on" : ""}" data-b="${b.i}" type="button"><span class="n">${e(b.nome)}</span><span class="v">≥ ${pct(b.pmin)} %</span>
        <span class="trilho"><span class="t2" style="width:${Math.min(100, b.pmax)}%"></span><span class="t1" style="width:${Math.min(100, b.pmin)}%"></span></span>
        <small>por lo menos ${ha(b.hamin)} ha con agua según el relieve; con el margen, ${ha(b.hamax)} ha (${pct(b.pmax)} %)</small></button>`).join("");
    return `<h3 class="t-h">Barrios donde puede llegar el agua <span>${com.length} de ${G.j.barrios.length}</span></h3>
      <label class="t-busca">${IC.busca}<input type="search" data-buscar placeholder="Buscá tu barrio" aria-label="Buscá tu barrio" value="${e(st.busca)}"></label><div class="t-rows">${rows || `<p class="t-sec">No encontramos ese barrio en Asunción.</p>`}</div>
      ${!q && !st.todos ? `<button class="t-mais" data-todos type="button">Ver los ${G.j.barrios.length} barrios</button>` : ""}`;
  }
  const legendaRio = () => `<div class="t-legw"><div class="t-leg"><span><i class="q1"></i>con agua según el relieve, de poco profunda (claro) a profunda</span><span><i class="q2"></i>puede tener agua (margen de 1,7 m)</span></div>
    <div class="t-alt"><span>Altura del terreno sobre el cero del río</span><i></i><small><b>0</b><b>10</b><b>25</b><b>50</b><b>90 m</b></small></div></div>`;
  const aviso = () => `<div class="t-avi">${IC.info}<span>Cálculo con el relieve satelital, sin diques ni desagües. El agua puede llegar antes de lo que dice el cálculo. No es una alerta: si la Municipalidad te dice que salgas, salí. <button class="t-link" data-como type="button">Cómo se calculó</button></span></div>`;
  const como = () => `<div class="t-como"><b>Cómo se calculó.</b> Cada punto de 30 m de Asunción se compara con la altura del río en el puerto, y el agua solo entra donde hay un camino desde el río. El relieve satelital (Copernicus) mide techos y árboles: según las curvas de nivel de la Municipalidad queda 1,7 m por encima del suelo en las partes bajas. Por eso mostramos dos límites.<br><br><b>Cuánto acierta.</b> Con el río a 7,50 m, el cálculo pone agua en 3 de las 7 zonas que la Municipalidad evacuó (4 con el margen).<br><br><b>El movimiento del agua.</b> Solo muestra hacia dónde corre el río, estimado por la forma del cauce, no medido. Que el agua se vea quieta no quiere decir que no haya peligro.<br><br>Fuentes: nivel diario de la DMH-DINAC desde 1904; relieve Copernicus GLO-30 (© DLR e.V. 2010-2014 y © Airbus Defence and Space GmbH 2014-2018, Copernicus, UE y ESA); cero de la escala 54,11 m (CEMIT/UNA, 2024); límites oficiales de barrios de la Municipalidad de Asunción.</div>`;
  function chips() {
    const it = st.modo === "bajante" ? [["hoy", "Hoy"]].concat(SECAS.map(y => [`min${y}`, String(y)])) : [["hoy", "Hoy"]].concat(CHEIAS.map(y => [`max${y}`, ROT[y] || String(y)]));
    const atual = st.fonte === "hoy" ? "hoy" : st.fonte ? st.fonte.tipo + st.fonte.ano : "";
    return `<div class="t-chips" role="group" aria-label="Saltar a un año">${it.map(([k, t]) => `<button type="button" class="t-chip${k === atual ? " on" : ""}" data-k="${k}" aria-pressed="${k === atual}">${t}</button>`).join("")}</div>`;
  }
  function aplicarChip(k) {
    if (k === "hoy") { st.nivel = HOJE.v; st.fonte = "hoy"; return; }
    const tipo = k.slice(0, 3), ano = +k.slice(3), x = tipo === "max" ? anoMax(ano) : anoMin(ano);
    st.nivel = x.v; st.fonte = { tipo, ano, v: x.v, d: x.d };
  }
  // a chave ganha a 3ª posição: Crecida | Bajante | Tormenta
  const seg = () => `<div class="t-seg tt-chave" role="group" aria-label="Qué ver en Asunción"><button type="button" data-modo="crecida">Crecida</button><button type="button" data-modo="bajante">Bajante</button><button type="button" data-modo="tormenta">Tormenta</button></div>`;
  const numero = () => `<div class="t-numw"><p class="t-cap">Si el río llega a</p><p class="t-num"><span class="n">—</span> <small>m en el puerto</small></p><p class="t-ctx"></p></div>`;
  const historia = () => `<div class="t-histw"><h3 class="t-h">El río desde 1904 <span>pico y mínimo de cada año</span></h3><p class="t-lido">Pasá el dedo para leer cada año; soltá para ver ese pico en el mapa.</p><canvas class="t-hist"></canvas></div>`;
  const regua = () => `<div class="rg" role="slider" tabindex="0" aria-label="Altura del río en el puerto" aria-valuemin="${MIN}" aria-valuemax="${MAX}"><div class="rg-trilho"><i class="rg-enche"></i></div><div class="esc"></div><div class="pol"><span>—</span></div></div>`;
  const fonte = () => `<button class="t-fonte" data-como type="button">Fuente: DMH-DINAC, Copernicus y Municipalidad</button>`;
  const zoom = () => `<div class="t-zoom" role="group" aria-label="Acercar o alejar el mapa"><button type="button" data-z="1.6" aria-label="Acercar">+</button><button type="button" data-z="0.625" aria-label="Alejar">−</button></div>`;
  const dedos = () => `<p class="t-dedos" aria-live="polite" hidden>Usá dos dedos para mover el mapa</p>`;
  const voltar = () => `<button class="t-voltar" type="button" hidden>${IC.cidade}Toda la ciudad</button>`;

  /* ---------- lugares e peças ---------- */
  let sec, folha, palco, N = {};
  const RAIZES = () => [folha, palco];
  const qa = s => RAIZES().flatMap(r => [...r.querySelectorAll(s)]);
  const q1 = s => { for (const r of RAIZES()) { const x = r.querySelector(s); if (x) return x; } return null; };
  const RIO = ["fonte", "num", "res", "leg", "chips", "lista", "hist", "avi", "como"], TOR = ["trot", "tficha", "tfonte", "tserie", "tleg", "tnum", "tlista", "tcomo"];
  function pecas() {
    const mk = h => { const d = document.createElement("div"); d.innerHTML = h.trim(); return d.firstElementChild; };
    N.mapa = mk(`<div class="v2-mapa"><div class="mapa" data-mapa></div>${regua()}${voltar()}${zoom()}${dedos()}${PC ? `<p class="tt-pilula" hidden>Tormenta del 8 de diciembre</p>` : ""}</div>`);
    N.fonte = mk(fonte()); N.seg = mk(seg()); N.num = mk(numero());
    N.res = mk(`<div class="t-res"></div>`); N.leg = mk(legendaRio()); N.chips = mk(`<div class="t-chipsw"></div>`);
    N.lista = mk(`<div class="t-lista"></div>`); N.hist = mk(historia()); N.avi = mk(aviso()); N.como = mk(`<div class="t-comow"></div>`);
    N.trot = mk(`<div class="tt-rot" aria-live="polite"></div>`); N.tficha = mk(`<div class="tt-fichaw"></div>`); N.tfonte = mk(`<div class="tt-fontew"></div>`);
    N.tserie = mk(`<div class="tt-seriew"></div>`); N.tleg = mk(`<div class="tt-legw"></div>`); N.tnum = mk(`<div class="tt-numw"></div>`);
    N.tlista = mk(`<div class="tt-lista"></div>`); N.tcomo = mk(`<div class="tt-comow"></div>`);
  }
  /* celular: mapa, rótulo da tormenta, fonte, chave, folha. Computador: mapa na área do mapa do país; a coluna na aba. */
  function arrumar() {
    folha.classList.toggle("pc", PC); folha.classList.toggle("cel", !PC); palco.classList.toggle("pc", PC);
    const ordem = PC ? ["seg", "trot", "tficha", "tserie", "tleg", "tnum", "tfonte", "tlista", "tcomo", "num", "res", "chips", "leg", "fonte", "lista", "hist", "avi", "como"]
      : ["mapa", "trot", "tficha", "fonte", "tfonte", "seg", "tserie", "tleg", "tnum", "num", "res", "leg", "chips", "tlista", "lista", "hist", "tcomo", "avi", "como"];
    if (PC) palco.appendChild(N.mapa);
    const aposFonte = N.como.previousElementSibling === N.fonte;
    ordem.forEach(k => folha.appendChild(N[k]));
    if (aposFonte) N.fonte.after(N.como);
    palco.hidden = !PC || sec.hidden;
    document.querySelector(".em").classList.toggle("f5v-pc-aberta", PC && !sec.hidden);
  }

  /* ---------- gráfico de picos e mínimos (navegável) ---------- */
  function grafico(cv, lido) {
    const W = cv.clientWidth, Hh = cv.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
    if (!W) return;
    if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = Hh * dpr; }
    const x = cv.getContext("2d"); x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const anos = Object.keys(H.anos).map(Number).filter(a => H.anos[a][4] > 200), a0 = anos[0], a1 = anos[anos.length - 1];
    const pad = { l: 28, r: 6, t: 10, b: 18 }, iw = W - pad.l - pad.r, ih = Hh - pad.t - pad.b, mn0 = -2, mx0 = 10;
    const X = a => pad.l + (a - a0 + 0.5) / (a1 - a0 + 1) * iw, Y = v => pad.t + (mx0 - v) / (mx0 - mn0) * ih, bw = Math.max(1, iw / (a1 - a0 + 1) - 0.6);
    const C = { txt: "#5c6069", grade: "#ececec", zero: "#8c8c8c", d: "#1f2c66", m: "#5b6a9e", b: "#b9bfcf", db: "#a84a00", mb: "#c98a55", bb: "#e3d2c3", lin: "#2c63a8" };
    x.clearRect(0, 0, W, Hh); x.font = "13px 'Open Sans',system-ui"; x.fillStyle = C.txt; x.textAlign = "right"; x.textBaseline = "middle";
    for (let v = mn0; v <= mx0; v += 2) { x.strokeStyle = v === 0 ? C.zero : C.grade; x.lineWidth = 1; x.beginPath(); x.moveTo(pad.l, Y(v)); x.lineTo(W - pad.r, Y(v)); x.stroke(); x.fillText(String(v), pad.l - 4, Y(v)); }
    const marcado = st.fonte && st.fonte.ano;
    anos.forEach(a => { const [mx, , mn] = H.anos[a], dest = a === marcado || a === lido;
      x.fillStyle = dest ? C.d : (CHEIAS.includes(a) || SECAS.includes(a) || a === 2026) ? C.m : C.b; x.fillRect(X(a) - bw / 2, Y(Math.max(mx, 0)), bw, Y(0) - Y(Math.max(mx, 0)));
      x.fillStyle = dest ? C.db : (SECAS.includes(a) || a === 2026) ? C.mb : C.bb; x.fillRect(X(a) - bw / 2, Y(0), bw, Y(Math.min(mn, 0)) - Y(0)); });
    x.strokeStyle = C.lin; x.setLineDash([4, 3]); x.beginPath(); x.moveTo(pad.l, Y(st.nivel)); x.lineTo(W - pad.r, Y(st.nivel)); x.stroke(); x.setLineDash([]);
    x.fillStyle = C.txt; x.textAlign = "center"; x.textBaseline = "alphabetic"; [1910, 1950, 1983, 2026].forEach(a => x.fillText(String(a), Math.min(W - 16, X(a)), Hh - 4));
    cv._ano = px => Math.max(a0, Math.min(a1, Math.round(a0 - 0.5 + (px - pad.l) / iw * (a1 - a0 + 1))));
  }

  /* ---------- endereço: F5 e «voltar» ---------- */
  function endereco(empurrar) {
    const u = new URL(location.href), p = u.searchParams;
    const pos = (k, v) => v ? p.set(k, v) : p.delete(k);
    pos("ver", st.ver === "tormenta" ? "tormenta" : ""); pos("serie", st.ver === "tormenta" && st.serie !== "luz" ? st.serie : "");
    pos("b", st.ver === "tormenta" && st.selT ? String(st.selT) : ""); pos("q", st.ver === "tormenta" ? st.buscaT : "");
    if (u.href === location.href) return;
    try { history[empurrar ? "pushState" : "replaceState"]({ f6a: 1 }, "", u.href); } catch (_) {}
  }
  window.F5VEndereco = () => endereco(false);
  function lerEndereco() {
    const p = new URLSearchParams(location.search);
    st.ver = p.get("ver") === "tormenta" ? "tormenta" : "rio";
    st.serie = SERIE[p.get("serie")] ? p.get("serie") : "luz";
    st.selT = +p.get("b") || 0; st.buscaT = p.get("q") || "";
  }

  /* ---------- montagem ---------- */
  let pend = false;
  function rapido() {
    qa(".t-num .n").forEach(x => x.textContent = m2(st.nivel));
    const atual = st.fonte === "hoy" ? "hoy" : st.fonte ? st.fonte.tipo + st.fonte.ano : "";
    qa(".t-chip").forEach(c => { c.classList.toggle("on", c.dataset.k === atual); c.setAttribute("aria-pressed", c.dataset.k === atual); });
    marcarChave(); regPos();
  }
  function marcarChave() { const at = st.ver === "tormenta" ? "tormenta" : st.modo;
    qa("[data-modo]").forEach(b => { b.classList.toggle("on", b.dataset.modo === at); b.setAttribute("aria-pressed", b.dataset.modo === at); }); }
  function regPos() {
    const r = q1(".rg"); if (!r || !r.clientHeight) return; const alt = r.clientHeight - 24, y = 12 + (MAX - st.nivel) / (MAX - MIN) * alt;
    r.querySelector(".pol").style.top = y + "px"; r.querySelector(".pol span").textContent = m2(st.nivel);
    r.querySelector(".rg-enche").style.top = (y - 12) + "px"; r.setAttribute("aria-valuenow", st.nivel.toFixed(2)); r.setAttribute("aria-valuetext", m2(st.nivel) + " m");
    r.querySelectorAll(".esc b").forEach(b => b.style.visibility = Math.abs(+b.dataset.v - st.nivel) * alt / (MAX - MIN) < 23 ? "hidden" : "");
  }
  function escala() {
    const r = q1(".rg"); if (!r || !r.clientHeight) return; const alt = r.clientHeight - 24, esc = r.querySelector(".esc"); let h = "";
    const mk = CHEIAS.map(y => [y, anoMax(y).v]).concat(SECAS.map(y => [y, anoMin(y).v])).sort((a, b) => b[1] - a[1]), grupos = [];
    mk.forEach(([y, v]) => { const g = grupos[grupos.length - 1]; if (g && g.v - v < 0.45) g.ys.push(y); else grupos.push({ v, ys: [y] }); });
    for (let v = MIN; v <= MAX; v += (alt < 260 ? 2 : 1)) h += `<i data-v="${v}" style="top:${12 + (MAX - v) / (MAX - MIN) * alt}px">${v}</i>`;
    grupos.forEach(g => { const t = g.ys.length > 1 ? g.ys.sort().map(y => "’" + String(y).slice(2)).join(" ") : g.ys[0];
      h += `<b data-v="${g.v}" style="top:${12 + (MAX - g.v) / (MAX - MIN) * alt}px">${t}</b>`; });
    esc.innerHTML = h;
  }
  function mostrarModo() {
    const tor = st.ver === "tormenta";
    RIO.forEach(k => N[k].hidden = tor); TOR.forEach(k => N[k].hidden = !tor);
    N.mapa.querySelector(".rg").hidden = tor; const pil = N.mapa.querySelector(".tt-pilula"); if (pil) pil.hidden = !tor; N.mapa.classList.toggle("tt-on", tor);
    const h2 = sec.querySelector("h2.sr"); if (h2) h2.textContent = tor ? "Asunción después de la tormenta del 8 de diciembre" : "El río y Asunción: hasta dónde llega el agua";
  }
  let tLeve = 0, modoMapa = null;
  function render(animar, leve) {
    mostrarModo();
    if (st.ver === "tormenta") return renderT(animar);
    if (mapa && modoMapa !== "rio") { modoMapa = "rio"; mapa.tormenta(false); reencaixe(); }
    const c = MAPA.contar(st.nivel);
    if (mapa) { mapa.nivel(st.nivel, animar); mapa.nomes(c.lista.slice(0, 12).map(b => b.i)); }
    qa(".t-ctx").forEach(x => x.textContent = contexto());
    qa(".t-res").forEach(x => x.innerHTML = resumo(c));
    qa(".t-leg").forEach(x => x.hidden = st.nivel < 1);
    if (!leve) qa(".t-chipsw").forEach(x => x.innerHTML = chips());
    const l = N.lista;
    if (st.nivel < 1) l.innerHTML = "";
    else if (l.contains(document.activeElement) && l.querySelector(".t-rows")) { const tmp = document.createElement("div"); tmp.innerHTML = lista(c); l.querySelector(".t-rows").replaceWith(tmp.querySelector(".t-rows")); }
    else l.innerHTML = lista(c);
    if (!leve) N.como.innerHTML = st.como ? como() : "";
    voltarVisivel();
    if (mapa) { if (st.nivel >= 1 && st.sel && st.sel !== mapa.sel) mapa.selecionar(st.sel); else if (!st.sel && mapa.sel) mapa.selecionar(0); }
    rapido();
    if (leve) { clearTimeout(tLeve); tLeve = setTimeout(() => render(false), 150); return; }
    grafico(N.hist.querySelector(".t-hist"), st.lido);
    guardar(); endereco(false);
  }
  /* tormenta: texto primeiro; o temporal chega e o mapa pinta no quadro seguinte */
  function renderT(animar) {
    marcarChave();
    if (!T) { N.trot.innerHTML = rotulo(); ["tficha", "tfonte", "tserie", "tleg", "tnum", "tlista", "tcomo"].forEach(k => N[k].innerHTML = "");
      carregarT().then(() => render(false)); voltarVisivel(); return; }
    if (mapa && modoMapa !== "tormenta") { modoMapa = "tormenta"; mapa.tormenta(true); reencaixe(); }
    N.trot.innerHTML = rotulo();
    if (T.erro) { ["tficha", "tfonte", "tserie", "tleg", "tnum", "tlista", "tcomo"].forEach(k => N[k].innerHTML = ""); if (mapa) mapa.pedir(true); return; }
    N.tficha.innerHTML = st.selT && !PC ? `<div class="tt-rows">${linhaBarrio(T.B[st.selT - 1], true)}</div>` : "";
    N.tfonte.innerHTML = fonteT(); N.tserie.innerHTML = serieSeg(); N.tleg.innerHTML = legenda(); N.tnum.innerHTML = numeros();
    if (PC && st.selT) N.tficha.innerHTML = `<div class="tt-rows">${linhaBarrio(T.B[st.selT - 1], true)}</div>`;
    const ativo = document.activeElement && document.activeElement.matches("[data-buscat]") ? document.activeElement.selectionStart : null;
    N.tlista.innerHTML = listaT();
    if (ativo != null) { const b = N.tlista.querySelector("[data-buscat]"); b.focus(); b.setSelectionRange(ativo, ativo); }
    if (!N.tcomo.firstChild) N.tcomo.innerHTML = comoLer();
    if (mapa) {
      const top = T.B.filter(b => b.rel).sort((a, b) => (b.rel[SERIE[st.serie][0]] || 0) - (a.rel[SERIE[st.serie][0]] || 0)).slice(0, 12).map(b => b.k);
      mapa.nomes(top);
      if (st.selT !== mapa.sel) mapa.selecionar(st.selT); else mapa.pedir(true);
    }
    voltarVisivel(); guardar(); endereco(false);
  }
  function guardar() { try { sessionStorage.setItem("em-f5v", JSON.stringify({ nivel: st.nivel, fonte: st.fonte, modo: st.modo, sel: st.sel })); } catch (_) {} }
  const pedir = () => { if (pend) return; pend = true; requestAnimationFrame(() => { pend = false; render(false, true); }); };

  function voltarVisivel() { if (!N.mapa) return; const z = mapa && Math.exp(mapa.molaV[2].alvo) > Math.exp(mapa.zBase()) * 1.15; N.mapa.querySelector(".t-voltar").hidden = !(st.ver === "tormenta" ? st.selT : st.sel) && !z; }
  let tDedos = 0;
  function avisarDedos() { if (PC) return; const d = N.mapa.querySelector(".t-dedos"); d.hidden = false; clearTimeout(tDedos); tDedos = setTimeout(() => d.hidden = true, 2200); }
  const depois = f => requestAnimationFrame(() => setTimeout(f, 0)); // o toque pinta já; o mapa no quadro seguinte
  let ultimoToque = 0;
  function fichaAVista() { // celular: a ficha do barrio, logo abaixo do mapa, entra inteira na tela
    if (PC || !N.tficha.firstChild) return; const barra = document.querySelector(".em-abas"), bh = barra ? barra.getBoundingClientRect().bottom : 0, f = N.tficha.getBoundingClientRect();
    const falta = f.bottom + 12 - innerHeight; if (falta > 0) window.scrollBy({ top: Math.min(falta, f.top - Math.max(0, bh)), behavior: LENTO() ? "auto" : "smooth" }); }
  function escolherBarrioT(k, doMapa) {
    const antes = st.selT; st.selT = k;
    qa(".tt-linha").forEach(l => l.classList.toggle("on", l.querySelector("[data-bt]") && +l.querySelector("[data-bt]").dataset.bt === k));
    qa("[data-bt]").forEach(b => b.setAttribute("aria-pressed", String(+b.dataset.bt === k)));
    depois(() => { if (k && !antes) endereco(true); render(true); if (doMapa && k) fichaAVista(); });
  }
  function irAoMapa() { const barra = document.querySelector(".em-abas"), bh = Math.max(0, barra ? barra.getBoundingClientRect().bottom : 0), r = N.mapa.getBoundingClientRect();
    let y = scrollY + r.top - bh; const f = N.tficha.firstChild ? N.tficha.getBoundingClientRect() : null;
    if (f && f.height) { const fimF = scrollY + f.bottom + 12 - innerHeight; if (fimF > y) y = Math.min(fimF, scrollY + f.top - bh); } // o mapa sobe o mínimo para a ficha caber
    window.scrollTo({ top: Math.max(0, y), behavior: LENTO() ? "auto" : "smooth" }); }
  function clique(ev) {
    if (ev.target.closest("[data-vermapa]")) { irAoMapa(); return; }
    const t = ev.target.closest("button"); if (!t) return;
    if (t.dataset.modo) { // a chave muda de cor no mesmo quadro; o trabalho pesado vem depois
      const novo = t.dataset.modo; if (novo === "tormenta") { st.ver = "tormenta"; }
      else { const voltou = st.ver === "tormenta"; st.ver = "rio"; if (!voltou || novo !== st.modo) { st.modo = novo; st.todos = false; aplicarChip(st.modo === "bajante" ? "min2024" : "hoy"); } st.sel = 0; }
      marcarChave(); depois(() => render(true)); return; }
    if (st.ver === "tormenta") {
      if (t.dataset.bt) { const agora = performance.now(); if (agora - ultimoToque < 300) return; ultimoToque = agora; escolherBarrioT(+t.dataset.bt); return; } // toque duplo não desfaz
      if (t.dataset.serie) { st.serie = t.dataset.serie; qa("[data-serie]").forEach(b => { b.classList.toggle("on", b === t); b.setAttribute("aria-pressed", String(b === t)); }); depois(() => render(false)); return; }
      if ("todost" in t.dataset) { st.todosT = true; render(false); return; }
      if ("fontet" in t.dataset) { st.fonteT = !st.fonteT; N.tfonte.innerHTML = fonteT(); return; }
      if ("reintentar" in t.dataset) { T = null; render(false); return; }
      if (t.classList.contains("t-voltar")) { st.selT = 0; if (mapa) { mapa.selecionar(0); } depois(() => render(true)); return; }
      if (t.dataset.z) { if (mapa) { mapa.zoom(+t.dataset.z); if (+t.dataset.z > 1) avisarDedos(); setTimeout(voltarVisivel, 600); } return; }
      return;
    }
    if (t.dataset.k) { aplicarChip(t.dataset.k); st.sel = 0; }
    else if (t.dataset.b) { st.sel = st.sel === +t.dataset.b ? 0 : +t.dataset.b; if (!PC) N.mapa.scrollIntoView({ block: "nearest", behavior: LENTO() ? "auto" : "smooth" }); }
    else if ("todos" in t.dataset) st.todos = true;
    else if ("como" in t.dataset) { // o texto abre logo abaixo do que foi tocado («Fuente» ou o link do aviso): a página não pula
      const ao = t.classList.contains("t-fonte") ? N.fonte : N.avi, aqui = N.como.previousElementSibling === ao;
      st.como = aqui ? !st.como : true; ao.after(N.como); // aberto em outro lugar: o toque traz o texto para cá, não fecha
      N.como.innerHTML = st.como ? como() : ""; if (st.como && N.como.getBoundingClientRect().top > innerHeight - 96) scrollBy(0, N.como.getBoundingClientRect().top - (innerHeight - 160)); return; }
    else if (t.dataset.z) { if (mapa) { mapa.zoom(+t.dataset.z); if (+t.dataset.z > 1) avisarDedos(); setTimeout(voltarVisivel, 600); } return; }
    else if (t.classList.contains("t-voltar")) { st.sel = 0; if (mapa && !mapa.sel) mapa.vista(mapa.vistaCidade(), true); }
    else return;
    rapido(); depois(() => render(true));
  }
  function ligar() {
    [folha, palco].forEach(r => r.addEventListener("click", clique));
    // a chave reage no apertar do dedo, antes do clique (resposta no toque)
    [folha, palco].forEach(r => r.addEventListener("pointerdown", ev => { const b = ev.target.closest("[data-modo],[data-serie],[data-bt]"); if (b) b.classList.add("tt-apertado"); }));
    addEventListener("pointerup", () => qa(".tt-apertado").forEach(b => b.classList.remove("tt-apertado")));
    folha.addEventListener("keydown", ev => { if ((ev.key === "Enter" || ev.key === " ") && ev.target.matches("[data-vermapa]")) { ev.preventDefault(); irAoMapa(); } });
    folha.addEventListener("input", ev => { if (ev.target.matches("[data-buscar]")) { st.busca = ev.target.value; render(false); }
      else if (ev.target.matches("[data-buscat]")) { st.buscaT = ev.target.value; render(false); } });
    folha.addEventListener("toggle", ev => { if (ev.target.matches && ev.target.matches(".tt-como")) st.comoT = ev.target.open; }, true);
    addEventListener("popstate", () => { lerEndereco(); render(false); });
    const r = N.mapa.querySelector(".rg"), pol = r.querySelector(".pol span");
    const mover = ev => { const b = r.getBoundingClientRect(), alt = b.height - 24; const v = MAX - (ev.clientY - b.top - 12) / alt * (MAX - MIN);
      st.nivel = Math.max(MIN, Math.min(MAX, Math.round(v * 10) / 10)); st.fonte = null; st.modo = st.nivel < 1 ? "bajante" : "crecida"; rapido(); pedir(); };
    pol.addEventListener("pointerdown", ev => { ev.stopPropagation(); pol.setPointerCapture(ev.pointerId); });
    pol.addEventListener("pointermove", ev => { if (pol.hasPointerCapture(ev.pointerId)) mover(ev); });
    r.addEventListener("click", ev => { if (ev.target !== pol) { mover(ev); render(true); } });
    r.addEventListener("keydown", ev => { const d = { ArrowUp: .1, ArrowDown: -.1, PageUp: 1, PageDown: -1 }[ev.key]; if (!d) return; ev.preventDefault();
      st.nivel = Math.max(MIN, Math.min(MAX, Math.round((st.nivel + d) * 10) / 10)); st.fonte = null; rapido(); pedir(); });
    const cv = N.hist.querySelector(".t-hist"), lido = N.hist.querySelector(".t-lido"), fixo = lido.textContent; let x0 = null;
    cv.style.touchAction = "pan-y";
    const ano = ev => { const b = cv.getBoundingClientRect(); return cv._ano(ev.clientX - b.left); };
    const ler = a => { st.lido = a; const [mx, , mn] = H.anos[a]; lido.innerHTML = `<b>${a}</b> · pico ${m2(mx)} m · mínimo ${m2(mn)} m`; grafico(cv, a); };
    cv.addEventListener("pointerdown", ev => { if (!cv._ano) return; x0 = ev.clientX; ler(ano(ev)); });
    cv.addEventListener("pointermove", ev => { if (cv._ano && (ev.pointerType === "mouse" || x0 != null)) ler(ano(ev)); });
    cv.addEventListener("pointerup", ev => { if (x0 == null) return; const a = ano(ev), b = cv.getBoundingClientRect(), baixo = st.modo === "bajante" || ev.clientY - b.top > 10 + (10 / 12) * (b.height - 28);
      const v = baixo ? anoMin(a) : anoMax(a); st.nivel = v.v; st.fonte = { tipo: baixo ? "min" : "max", ano: a, v: v.v, d: v.d }; st.sel = 0; x0 = null; st.lido = null; lido.textContent = fixo; render(true); });
    cv.addEventListener("pointerleave", () => { if (x0 == null) { st.lido = null; lido.textContent = fixo; grafico(cv, null); } });
    cv.addEventListener("pointercancel", () => { x0 = null; st.lido = null; lido.textContent = fixo; grafico(cv, null); });
  }

  /* o encaixe desvia da régua (só no rio), do zoom e do «Toda la ciudad» */
  function folgas() {
    const m = N.mapa.querySelector("[data-mapa]"), b = m.getBoundingClientRect(), livre = [], tor = st.ver === "tormenta";
    N.mapa.querySelectorAll(".rg:not([hidden]), .t-zoom, .t-voltar:not([hidden]), .tt-pilula:not([hidden])").forEach(v => { const r = v.getBoundingClientRect();
      livre.push({ l: r.left - b.left - 4, t: r.top - b.top - 4, r: r.right - b.left + 4, b: r.bottom - b.top + 4 }); });
    const pe = PC ? parseFloat(getComputedStyle(palco).getPropertyValue("--f5v-pe")) || 0 : 0;
    return { livre, pad: PC ? { t: 16, r: tor ? 16 : 110, b: 16 + pe, l: 16 } : { t: 6, r: tor ? 6 : 88, b: 8, l: 4 }, pe };
  }
  let reencaixe = () => {};

  async function iniciar(s) {
    sec = s;
    folha = sec.querySelector("[data-f5v]"); folha.innerHTML = ""; folha.className = "f5v";
    palco = document.createElement("div"); palco.className = "f5v f5v-palco"; palco.hidden = true;
    document.querySelector(".em-mapa-caixa").appendChild(palco);
    folha.style.setProperty("--vh", innerHeight + "px");
    pecas(); arrumar(); lerEndereco(); mostrarModo();
    N.mapa.querySelector("[data-mapa]").innerHTML = `<p class="t-carga">Cargando el mapa…</p>`;
    if (st.ver === "tormenta") { N.trot.innerHTML = rotulo(); carregarT(); marcarChave(); } // o temporal só baixa se a pessoa já estava na tormenta
    let ano;
    [H, ano] = await Promise.all([fetch(BASE + "anos.json").then(r => r.json()), fetch(ASSETS + "emergencia-ano.json").then(r => r.json()), MAPA.carregarBase(BASE)]);
    G = MAPA.dados;
    const u = ano.pts[ano.pts.length - 1], rio = window.EM_DADOS && window.EM_DADOS.rio;
    HOJE = rio && rio.ok && typeof rio.nivel === "number" && rio.data >= u[0] ? { d: rio.data, v: rio.nivel } : { d: u[0], v: u[1] };
    st.nivel = HOJE.v;
    try { const s0 = JSON.parse(sessionStorage.getItem("em-f5v") || "null"); if (s0) { Object.assign(st, s0); if (st.fonte === "hoy") st.nivel = HOJE.v; } } catch (_) {}
    escala(); ligar(); render(false);
    sec.dataset.texto = "1";
    const f = folgas();
    mapa = await MAPA.criar(N.mapa.querySelector("[data-mapa]"), { base: BASE, tema: "claro", relevo: "claro-C1", temaExtra: C1, nivel: st.nivel, pad: f.pad, livre: f.livre,
      maxNomes: 12, todosNomes: true, tetoNomes: 60, lugares: LUGARES, escala: { l: 66, b: 18 + f.pe }, forcar2d: Q.get("2d") === "1", parado: Q.get("mov") === "0",
      aoUmDedo: avisarDedos, aoMudarVista: () => setTimeout(voltarVisivel, 50), pintar, pontos,
      aoTocar: k => { if (st.ver === "tormenta") { if (!k || !T || T.erro) return; const agora = performance.now(); if (agora - ultimoToque < 300) return; ultimoToque = agora; escolherBarrioT(k, true); return; }
        if (!k || st.nivel < 1) return; st.sel = st.sel === k ? 0 : k; render(true); } });
    window.__f5v = { mapa, st, get T() { return T; } };
    const vistaBase = () => { const k = st.ver === "tormenta" ? st.selT : st.sel; return k ? mapa.vistaBarrio(k) : mapa.vistaCidade(); };
    reencaixe = () => { const g = folgas(); mapa.pad = g.pad; mapa.o.livre = g.livre; if (mapa.o.escala) mapa.o.escala.b = 18 + g.pe; mapa.vista(vistaBase(), false); mapa.pedir(true); escala(); regPos(); };
    modoMapa = null; render(false);
    if (st.ver === "tormenta" ? st.selT : st.sel) mapa.vista(vistaBase(), false);
    let larg = innerWidth;
    new ResizeObserver(() => { if (innerWidth !== larg) { larg = innerWidth; reencaixe(); } else { const g = folgas(); mapa.pad = g.pad; mapa.o.livre = g.livre; mapa.pedir(true); escala(); regPos(); } grafico(N.hist.querySelector(".t-hist"), st.lido); }).observe(N.mapa);
    // no computador o pé livre é só a parte do mapa abaixo da tela: some quando a página rola e o mapa fica preso no topo
    // durante a rolagem só a variável CSS muda (barato); a escala da régua e o mapa se refazem quando a rolagem para
    let pePend = false, peAtual = -99, tPe = 0;
    const refazerPe = () => { if (mapa.o.escala) mapa.o.escala.b = 18 + peAtual; const g = folgas(); mapa.pad = g.pad; mapa.o.livre = g.livre; mapa.pedir(true); escala(); regPos(); };
    const ajustarPe = () => { pePend = false; if (!PC || palco.hidden) return; const pe = Math.max(0, Math.round(palco.getBoundingClientRect().bottom - innerHeight));
      if (Math.abs(pe - peAtual) < 2) return; peAtual = pe; palco.style.setProperty("--f5v-pe", pe + "px"); clearTimeout(tPe); tPe = setTimeout(refazerPe, 120); };
    addEventListener("scroll", () => { if (!pePend) { pePend = true; requestAnimationFrame(ajustarPe); } }, { passive: true });
    requestAnimationFrame(ajustarPe);
    MQ.addEventListener("change", () => { PC = MQ.matches; arrumar(); render(false); requestAnimationFrame(reencaixe); });
    new MutationObserver(() => { const antes = !palco.hidden; arrumar(); if (PC && !palco.hidden && !antes) requestAnimationFrame(() => { mapa.pedir(true); escala(); regPos(); }); }).observe(sec, { attributes: true, attributeFilter: ["hidden"] });
    requestAnimationFrame(() => requestAnimationFrame(() => { sec.dataset.pronto = "1"; sec.dataset.modo = mapa.modo; }));
    fetch(ASSETS + "emergencia-historico.json").then(r => r.json()).then(h => { H = h; if (st.ver !== "tormenta") render(false); });
  }
  window.F5V = { iniciar, get st() { return st; }, render };
})();

/* Painel: a aba «Asunción» carrega o mapa e o histórico só na primeira vez que abre. */
(function () {
  var sec = document.getElementById("em-a-asuncion"); if (!sec) return;
  var feito = false;
  function talvez() {
    if (feito || sec.hidden) return; feito = true;
    window.F5V.iniciar(sec).catch(function (err) { console.error(err); sec.querySelector("[data-f5v]").innerHTML = '<p class="em-fonte">El mapa de Asunción no cargó. Probá de nuevo más tarde.</p>'; });
  }
  new MutationObserver(talvez).observe(sec, { attributes: true, attributeFilter: ["hidden"] }); talvez();
})();
