/* Mapa de crise M3 do painel de emergência (El Nacional v6, I-014). Escolha do Davy em 15/12/2026 (rodada do mapa de
   todo o Paraguai): fundo cinza do OpenStreetMap (Protomaps, recorte do Paraguai até o zoom 14, PMTiles) com só a água
   em azul; a cor forte é só do dado. Substitui o Leaflet e os quatro scripts antigos (mapa, calor, portos, detalhe).
   Tudo o que é rótulo ou ícone é camada «symbol» do MapLibre: a colisão nativa garante que nada se sobreponha, nem aos
   nomes do mapa de fundo (o que não cabe some e volta ao aproximar). O detalhe por zoom vem do próprio fundo (barrios,
   ruas e nomes de rua) mais os hospitais do OSM a partir do zoom 13.
   Fora de Asunción só há o que existe: portos da DMH, a área do alerta CAP enquanto vigente e as famílias por
   departamento da SEN, marcadas «según la prensa». Asunción: as 7 zonas do informe municipal (C2, nome e famílias) com a
   mancha de calor (heatmap nativo, esmaece ao aproximar) e os refúgios agrupados.
   MapLibre 6.22.0 ESM (a 4.7.1 tem CVE crítica), pmtiles 3.2.1 e @protomaps/basemaps 5.1.0, servidos do protótipo.
   Segurança: o dado entra só como propriedade de feição (o MapLibre desenha texto, não HTML); o detalhe vai para a folha
   pelo window.EMDetalhe, que monta com textContent. Plano B: sem WebGL ou sem o arquivo do mapa, aparece o aviso e as
   listas de refúgios e portos continuam em «Más». */
import * as maplibregl from "./mapa-lib/maplibre-6.22.0/maplibre-gl.mjs";

const caixa = document.getElementById("em-mapa"), off = document.getElementById("em-mapa-off");
const raiz = document.body.dataset.raiz || "../";
const reduz = matchMedia("(prefers-reduced-motion: reduce)");
const mil = n => Number(n).toLocaleString("es-PY");
const falhou = () => { if (off) off.hidden = false; };
const QUADROS = { asu: [[-57.665, -25.33], [-57.575, -25.24]], py: [[-62.65, -27.6], [-54.25, -19.3]] };
// a folha cobre a parte de baixo do mapa no celular (--em-espia): o enquadramento desconta essa faixa
const MARGEM = () => { const cel = !matchMedia("(min-width: 1000px)").matches, f = document.getElementById("em-folha");
  const cobre = cel && f ? Math.max(0, innerHeight - f.getBoundingClientRect().top) : 0;
  const topo = document.querySelector(".em-topo");
  return { top: topo ? Math.round(topo.getBoundingClientRect().height) + 24 : 104, bottom: Math.min(cobre + 16, caixa.clientHeight - 180), left: 16, right: cel ? 16 : 56 }; };
const COR = { dado: "#c0392b", noite: "#1f2c66", zona: "#d35400", prensa: "#7a2e12" };
const CORES_ZONA = ["#f9e3b4", "#f3b25f", "#e2702a", "#c8102e", "#7d0a1d"]; // C2, as mesmas do mapa anterior

async function iniciar() {
  if (!caixa || !window.pmtiles || !window.basemaps) return falhou();
  let M;
  try { M = await (await fetch(raiz + "assets/emergencia-mapa-py.json?v=" + (document.querySelector("main.em")?.dataset.coleta || "").slice(0, 16), { cache: "no-cache" })).json(); }
  catch (e) { return falhou(); }
  const proto = new pmtiles.Protocol();
  maplibregl.addProtocol("pmtiles", proto.tile);
  const flavor = Object.assign({}, basemaps.namedFlavor("grayscale"), { water: "#c3d0e6", earth: "#f2f2f0", background: "#f2f2f0", boundaries: "#9b9b9b" });
  const fundo = basemaps.layers("protomaps", flavor, { lang: "es" }).filter(l => !["pois", "address_label", "landcover"].includes(l.id));
  let mapa;
  try {
    mapa = new maplibregl.Map({
      container: caixa, attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, cooperativeGestures: false,
      bounds: QUADROS.asu, fitBoundsOptions: { padding: MARGEM() }, maxZoom: 17, minZoom: 4.5,
      // folga larga ao sul: no celular a folha cobre metade da tela, e o limite antigo (30° S) prendia o sul do Paraguai
      // embaixo dela (Davy, 15/12: "não dá para literalmente descer o mapa")
      maxBounds: [[-72, -42], [-44, -10]],
      style: { version: 8, glyphs: new URL(raiz + "assets/mapa-lib/glifos/{fontstack}/{range}.pbf", location.href).href.replace("%7Bfontstack%7D", "{fontstack}").replace("%7Brange%7D", "{range}"),
        sources: { protomaps: { type: "vector", url: "pmtiles://" + new URL(M.pmtiles || raiz + "assets/mapa-lib/paraguai-20261012-z14.pmtiles", location.href).href,
          attribution: "© OpenStreetMap (ODbL) · Protomaps" } }, layers: fundo },
    });
  } catch (e) { return falhou(); }
  mapa.touchZoomRotate.disableRotation();
  mapa.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
  mapa.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
  mapa.on("styleimagemissing", e => { if (!mapa.hasImage(e.id)) mapa.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) }); });
  mapa.on("error", e => { if (e && e.sourceId === "protomaps" && !mapa.loaded()) falhou(); });

  function circulo(cor, r, borda, vazio) { // ícone desenhado no canvas: entra na colisão junto com os rótulos
    const px = 2, t = (r + borda) * 2 * px, c = document.createElement("canvas"); c.width = c.height = t;
    const g = c.getContext("2d"); g.beginPath(); g.arc(t / 2, t / 2, r * px, 0, 7); g.fillStyle = vazio ? "#fff" : cor; g.fill();
    g.lineWidth = borda * px; g.strokeStyle = vazio ? cor : "#fff"; g.stroke();
    return { width: t, height: t, data: g.getImageData(0, 0, t, t).data };
  }
  const ROT = { "text-font": ["Noto Sans Medium"], "text-size": 12, "text-optional": false, "icon-allow-overlap": false, "text-allow-overlap": false, "text-padding": 3, "icon-padding": 2 };
  const HALO = { "text-color": "#1b1f2a", "text-halo-color": "#ffffff", "text-halo-width": 1.6 };
  const vigente = M.cap_vence && new Date(M.cap_vence).getTime() > Date.now();

  // ---- chuva: o dado vem do emergencia.json (window.EM_DADOS e, depois, a revisão sem recarregar) ----
  /* ---- camadas (Davy, 15/12/2026): a pessoa liga o que quer ver; legenda, seletor de chuva e enquadramento seguem.
     Estado na URL (?capas=lluvia,rios): compartilha e sobrevive ao F5. MODO "uno" = uma camada por vez; "varios" = combinar. */
  const GRUPOS = { lluvia: ["chu-t"], rios: ["porto", "porto-asu"], refugios: ["ref-c", "ref-p", "hosp"],
    familias: ["dep-f", "dep-sd", "dep-sd-t", "dep-t", "zon-f", "zon-l", "zon-t", "calor"], alerta: ["cap-f", "cap-l", "cap-t"] };
  const NOMES = Object.keys(GRUPOS), qs = new URLSearchParams(location.search), mainEl = document.querySelector("main.em");
  const MODO = qs.get("modo") || (mainEl && mainEl.dataset.modoCapas) || "varios"; // A1 (Davy, 15/12/2026): chips que se combinam
  const PADRAO = ((mainEl && mainEl.dataset.capas) || "rios,familias").split(","); // B1 (Davy, 15/12/2026): abre no rio e nas famílias de Asunción
  let ATIVAS = new Set((qs.has("capas") ? qs.get("capas").split(",") : PADRAO).filter(k => GRUPOS[k]));
  /* alerta vencido (16/12/2026): sem área no mapa, o botão "Alerta DMH" ligava e não mostrava nada. Sai o botão e a
     legenda; volta sozinho quando o coletor trouxer um alerta novo e a página for regenerada. */
  if (!vigente) { ATIVAS.delete("alerta"); document.querySelectorAll('.em-capas [data-cam="alerta"], #em-legenda [data-cam="alerta"]').forEach(n => n.remove()); }
  let CHUVA = (window.EMPainel && window.EMPainel.dado && window.EMPainel.dado().chuva) || (window.EM_DADOS || {}).chuva || null, JAN = "24";
  const MES = ["ene.", "feb.", "mar.", "abr.", "may.", "jun.", "jul.", "ago.", "sep.", "oct.", "nov.", "dic."];
  const dm = iso => +iso.slice(8, 10) + " " + MES[+iso.slice(5, 7) - 1]; // um formato de data no painel (15/12/2026)
  const mmRot = v => (v >= 10 ? Math.round(v) : Number(v).toFixed(1).replace(".", ",")) + " mm";
  function chuvaFC() {
    const est = (CHUVA && CHUVA.estacoes) || [];
    return { type: "FeatureCollection", features: est.map(e => { const mm = JAN === "72" ? e.mm72 : e.mm24;
      return { type: "Feature", geometry: { type: "Point", coordinates: [e.lon, e.lat] },
        properties: { cod: e.cod, nome: e.nome, cidade: e.cidade, depto: e.depto, mm, rot: mmRot(mm), mm24: e.mm24, mm72: e.mm72, dias: JSON.stringify(e.dias), ultima: e.ultima,
          // duas estações a menos de 2 km (as do aeroporto de Encarnación): fica a de mais chuva, a outra não se repete
          dup: est.some(o => o !== e && (JAN === "72" ? o.mm72 : o.mm24) > mm && Math.hypot((o.lat - e.lat) * 111, (o.lon - e.lon) * 100) < 2) ? 1 : 0 } }; }) };
  }
  function periodo() {
    if (!CHUVA) return "";
    if (JAN === "72") return "lluvia del " + dm(CHUVA.dias[0]) + " al " + dm(CHUVA.dias[2]);
    return CHUVA.janela24 === "24h" ? "lluvia en las últimas 24 h" : "lluvia desde ayer 00:00";
  }
  function legenda() { // período e hora do dado; velho (plano B ou mais de 2 h) fica em laranja com "dato de las HH:MM"
    const l = document.getElementById("em-leg-chuva"), g = document.querySelector(".em-chuva");
    if (!l || !g) return;
    const tem = !!(CHUVA && CHUVA.estacoes && CHUVA.estacoes.length) && ATIVAS.has("lluvia"); l.hidden = g.hidden = !tem; if (!tem) return;
    const idadeMin = (Date.now() - new Date(CHUVA.dado_de).getTime()) / 60000, velho = CHUVA.ok === false || idadeMin > 120;
    const hh = CHUVA.dado_de.slice(11, 16);
    l.classList.toggle("velho", velho);
    l.querySelector("b").textContent = periodo() + (velho ? " · dato de las " + hh + " del " + dm(CHUVA.dado_de) + ", la DMH no respondió después" : " · DMH, " + hh);
  }
  function quadroDe(k) { // onde a camada tem dado: é para lá que o mapa vai quando ela é ligada
    const pts = [];
    const junta = c => { if (typeof c[0] === "number") pts.push(c); else c.forEach(junta); };
    if (k === "lluvia" && CHUVA) { const est = CHUVA.estacoes, mx = Math.max(...est.map(e => JAN === "72" ? e.mm72 : e.mm24));
      est.filter(e => (JAN === "72" ? e.mm72 : e.mm24) >= Math.max(10, mx * 0.25)).forEach(e => pts.push([e.lon, e.lat])); }
    if (k === "rios") M.portos.features.forEach(f => pts.push(f.geometry.coordinates));
    if (k === "refugios") return QUADROS.asu;
    if (k === "familias") return QUADROS.py;
    if (k === "alerta" && M.cap && M.cap.features) M.cap.features.forEach(f => junta(f.geometry.coordinates));
    if (!pts.length) return null;
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    return [[Math.min(...xs) - 0.3, Math.min(...ys) - 0.3], [Math.max(...xs) + 0.3, Math.max(...ys) + 0.3]];
  }
  // mola criticamente amortecida (sem repique), a mesma régua do resto do painel
  const mola = t => 1 - (1 + 9 * t) * Math.exp(-9 * t);
  function camadas(enquadrar) {
    NOMES.forEach(k => GRUPOS[k].forEach(l => { if (mapa.getLayer(l)) mapa.setLayoutProperty(l, "visibility", ATIVAS.has(k) ? "visible" : "none"); }));
    if (mapa.getLayer("asu-t")) mapa.setLayoutProperty("asu-t", "visibility", ATIVAS.has("rios") || ATIVAS.has("familias") ? "visible" : "none");
    document.querySelectorAll(".em-capas button").forEach(b => b.setAttribute("aria-pressed", String(ATIVAS.has(b.dataset.cam))));
    document.querySelectorAll("#em-legenda [data-cam]").forEach(sp => { if (sp.id !== "em-leg-chuva") sp.hidden = sp.dataset.cam === "nada" ? ATIVAS.size > 0 : !ATIVAS.has(sp.dataset.cam); });
    legenda();
    const u = new URL(location.href); u.searchParams.set("capas", [...ATIVAS].join(",") || "ninguna"); history.replaceState(history.state, "", u);
    if (!enquadrar || !ATIVAS.size) return;
    const qs_ = [...ATIVAS].map(quadroDe).filter(Boolean); if (!qs_.length) return;
    const b = [[Math.min(...qs_.map(q => q[0][0])), Math.min(...qs_.map(q => q[0][1]))], [Math.max(...qs_.map(q => q[1][0])), Math.max(...qs_.map(q => q[1][1]))]];
    // o nome do porto sai à direita do ponto ("Encarnación 10,35 m"): sem essa folga, o do canto leste ficava cortado
    const pad = Object.assign({}, MARGEM()); if (ATIVAS.has("rios") && typeof pad.right === "number") pad.right += 130;
    if ((ATIVAS.has("rios") || ATIVAS.has("familias")) && typeof pad.left === "number") pad.left += 100; // "Asunción · río 7,10 m" sai à esquerda do ponto
    mapa.fitBounds(b, { padding: pad, maxZoom: ATIVAS.size === 1 && ATIVAS.has("refugios") ? 13 : 9, duration: reduz.matches || enquadrar === "ja" ? 0 : 900, easing: mola });
  }
  document.querySelectorAll(".em-capas button").forEach(b => b.addEventListener("click", () => {
    const k = b.dataset.cam;
    if (MODO === "uno") ATIVAS = new Set([k]);
    else if (ATIVAS.has(k)) ATIVAS.delete(k); else ATIVAS.add(k);
    camadas(ATIVAS.has(k));
  }));
  legenda();
  document.querySelectorAll(".em-chuva button").forEach(b => b.addEventListener("click", () => {
    JAN = b.dataset.ch;
    document.querySelectorAll(".em-chuva button").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    if (mapa.getSource("chuva")) mapa.getSource("chuva").setData(chuvaFC());
    legenda();
  }));

  mapa.on("load", () => {
    mapa.addImage("porto", circulo(COR.noite, 6, 2), { pixelRatio: 2 });
    mapa.addImage("porto-alto", circulo(COR.dado, 6, 2), { pixelRatio: 2 });
    mapa.addImage("porto-sd", circulo("#8c8c8c", 5, 2, true), { pixelRatio: 2 }); // sem referência de normal: vazado e cinza
    { // hachura cinza = sem dado (convenção dos mapas de jornal), nunca o branco que se lê como "normal"
      const t = 8, c = document.createElement("canvas"); c.width = c.height = t; const g = c.getContext("2d");
      g.strokeStyle = "rgba(120,120,120,.55)"; g.lineWidth = 1.2; g.beginPath(); g.moveTo(-1, t + 1); g.lineTo(t + 1, -1); g.stroke();
      mapa.addImage("sem-dado", { width: t, height: t, data: g.getImageData(0, 0, t, t).data });
    }
    mapa.addImage("ref", circulo(COR.noite, 5, 1.5), { pixelRatio: 2 });
    mapa.addImage("ref-ver", circulo(COR.noite, 4.5, 2, true), { pixelRatio: 2 });
    mapa.addImage("ref-g", circulo(COR.noite, 10, 2), { pixelRatio: 2 });
    mapa.addImage("hosp", circulo("#c5221f", 4.5, 1.5), { pixelRatio: 2 });
    ["deptos", "deptos_pt", "zonas", "calor", "portos"].forEach(k => mapa.addSource(k, { type: "geojson", data: M[k] }));
    if (vigente) mapa.addSource("cap", { type: "geojson", data: M.cap });
    mapa.addSource("refugios", { type: "geojson", data: M.refugios, cluster: true, clusterRadius: 32, clusterMaxZoom: 15 });
    const antes = mapa.getLayer("roads_labels_minor") ? "roads_labels_minor" : undefined; // dado por baixo dos nomes de rua
    // fora de Asunción: departamentos com famílias (SEN, 14/12/2026, via imprensa)
    mapa.addLayer({ id: "dep-f", type: "fill", source: "deptos", filter: [">", ["get", "fam"], 0], maxzoom: 9.5,
      paint: { "fill-color": COR.zona, "fill-opacity": ["interpolate", ["linear"], ["get", "fam"], 2500, 0.12, 3500, 0.22] } }, antes);
    mapa.addLayer({ id: "dep-sd", type: "fill", source: "deptos", filter: ["==", ["get", "fam"], 0], maxzoom: 9.5,
      paint: { "fill-pattern": "sem-dado", "fill-opacity": 0.6 } }, antes);
    mapa.addLayer({ id: "dep-l", type: "line", source: "deptos", maxzoom: 9.5, paint: { "line-color": "#8a8f9f", "line-width": 0.7, "line-dasharray": [2, 2] } }, antes);
    // limites dos 68 barrios de Asunción (L1, escolha do Davy, 16/12/2026): só ao aproximar, em cinza fino, para a
    // pessoa achar o próprio bairro sem competir com a cor das zonas afetadas. OpenStreetMap (ODbL).
    mapa.addSource("barrios", { type: "geojson", data: raiz + "assets/emergencia-barrios-linhas.json" });
    mapa.addLayer({ id: "bar-l", type: "line", source: "barrios", minzoom: 12, filter: ["==", ["geometry-type"], "LineString"],
      paint: { "line-color": "#6b7080", "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.6, 15, 1.2],
        "line-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0, 12.6, 0.55] } }, antes);
    mapa.addLayer({ id: "bar-t", type: "symbol", source: "barrios", minzoom: 13, filter: ["==", ["geometry-type"], "Point"],
      layout: { "text-field": ["get", "nome"], "text-font": ["Noto Sans Medium"], "text-size": 11, "text-max-width": 7,
        "text-transform": "uppercase", "text-letter-spacing": 0.06, "symbol-sort-key": 10 },
      paint: { "text-color": "#5c6069", "text-halo-color": "#ffffff", "text-halo-width": 1.4,
        "text-opacity": ["interpolate", ["linear"], ["zoom"], 13, 0, 13.4, 1] } }, antes);
    if (vigente) {
      mapa.addLayer({ id: "cap-f", type: "fill", source: "cap", paint: { "fill-color": "#f9ab00", "fill-opacity": ["interpolate", ["linear"], ["zoom"], 5, 0.16, 10, 0.06] } }, antes);
      mapa.addLayer({ id: "cap-l", type: "line", source: "cap", paint: { "line-color": "#d97a00", "line-width": 2.5, "line-dasharray": [2, 1] } }, antes);
    }
    // Asunción: as 7 zonas (C2) com a mancha de calor por cima, que esmaece ao aproximar
    const max = Math.max(...M.zonas.features.map(f => f.properties.familias));
    const passo = CORES_ZONA.flatMap((c, i) => i ? [Math.round(max * (i / CORES_ZONA.length) ** 2), c] : [c]);
    // Davy, 15/12: sem zoom, Asunción parecia "tranquila" por ficar mais clara que os departamentos. As zonas aparecem
    // desde o país inteiro, mais fortes quanto mais longe, para Asunción ser sempre a mancha mais escura do mapa.
    mapa.addLayer({ id: "zon-f", type: "fill", source: "zonas",
      paint: { "fill-color": ["step", ["get", "familias"], ...passo], "fill-opacity": ["interpolate", ["linear"], ["zoom"], 6, 0.95, 9.5, 0.7, 12, 0.5, 15, 0.2] } }, antes);
    mapa.addLayer({ id: "zon-l", type: "line", source: "zonas", minzoom: 9.5, paint: { "line-color": "#fff", "line-width": 1.2 } }, antes);
    mapa.addLayer({ id: "calor", type: "heatmap", source: "calor", minzoom: 10, maxzoom: 16,
      paint: { "heatmap-weight": ["interpolate", ["linear"], ["get", "w"], 0, 0, 12, 1], "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 10, 0.6, 14, 1.2],
        "heatmap-radius": ["interpolate", ["exponential", 2], ["zoom"], 10, 8, 15, 80],
        "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(249,227,180,0)", 0.3, "rgba(243,178,95,.5)", 0.6, "rgba(226,112,42,.7)", 1, "rgba(200,16,46,.8)"],
        "heatmap-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0.75, 15, 0.15] } }, antes);
    // rótulos (todos symbol, na mesma colisão)
    mapa.addLayer({ id: "dep-t", type: "symbol", source: "deptos_pt", filter: [">", ["get", "fam"], 0], maxzoom: 8.5,
      layout: { ...ROT, "text-field": ["coalesce", ["get", "txt"], ["concat", ["get", "nome"], "\n", ["number-format", ["get", "fam"], { locale: "es-PY" }], " familias\nsegún la prensa"]], "text-size": 11 },
      paint: { ...HALO, "text-color": COR.prensa } });
    mapa.addLayer({ id: "dep-sd-t", type: "symbol", source: "deptos_pt", filter: ["==", ["get", "fam"], 0], minzoom: 5.5, maxzoom: 8.5,
      layout: { ...ROT, "text-field": ["concat", ["get", "nome"], "\nsin datos de familias"], "text-size": 10.5 },
      paint: { ...HALO, "text-color": "#6b6b6b" } });
    if (vigente) mapa.addLayer({ id: "cap-t", type: "symbol", source: "cap", minzoom: 5, maxzoom: 11,
      layout: { "symbol-placement": "line", "symbol-spacing": 320, "text-field": "Alerta de tormentas", "text-font": ["Noto Sans Medium"],
        "text-size": 11, "text-keep-upright": true, "text-allow-overlap": false, "text-padding": 4 },
      paint: { "text-color": "#9a5200", "text-halo-color": "#fff", "text-halo-width": 1.6 } });
    const pAsu = M.portos.features.find(f => f.properties.nome.startsWith("Asun"));
    mapa.addSource("asu", { type: "geojson", data: { type: "Feature", geometry: { type: "Point", coordinates: [-57.60, -25.29] },
      properties: { rot: "Asunción" + (pAsu ? " · río " + pAsu.properties.rot.replace(/^\D+/, "") : "") + "\n" + mil(M.asu.familias) + " familias desplazadas" } } });
    mapa.addLayer({ id: "zon-t", type: "symbol", source: "zonas", minzoom: 11, maxzoom: 15,
      layout: { ...ROT, "text-field": ["get", "rot"], "text-size": 11, "text-font": ["Noto Sans Italic"] }, paint: { ...HALO, "text-color": "#1f2c66" } });
    mapa.addLayer({ id: "ref-c", type: "symbol", source: "refugios", filter: ["has", "point_count"], minzoom: 10,
      layout: { ...ROT, "icon-image": "ref-g", "text-field": ["get", "point_count_abbreviated"], "text-size": 11 }, paint: { "text-color": "#fff" } });
    mapa.addLayer({ id: "ref-p", type: "symbol", source: "refugios", filter: ["!", ["has", "point_count"]], minzoom: 10,
      layout: { ...ROT, "icon-image": ["case", ["==", ["get", "ver"], 1], "ref-ver", "ref"], "text-field": ["step", ["zoom"], "", 14, ["get", "nome"]],
        "text-anchor": "left", "text-offset": [0.8, 0], "text-optional": true, "text-size": 11 }, paint: { ...HALO } });
    mapa.addLayer({ id: "hosp", type: "symbol", source: "protomaps", "source-layer": "pois", minzoom: 13,
      filter: ["in", ["get", "kind"], ["literal", ["hospital", "clinic"]]],
      layout: { ...ROT, "icon-image": "hosp", "text-field": ["step", ["zoom"], "", 15, ["coalesce", ["get", "name:es"], ["get", "name"]]], "text-anchor": "left", "text-offset": [0.7, 0], "text-optional": true, "text-size": 11 },
      paint: { ...HALO, "text-color": "#8c1d18" } });
    // o porto de Asunción só aparece ao aproximar; no zoom do país, o rótulo da cidade já leva o nível do rio
    const PORTO = { type: "symbol", source: "portos",
      layout: { ...ROT, "icon-image": ["match", ["get", "est"], "acima", "porto-alto", "normal", "porto", "porto-sd"],
        // nível e, embaixo, a variação em 24 h: sem referência de normal, a subida é o que diz se o rio está crescendo
        "text-field": ["format", ["get", "rot"], {}, "\n", {}, ["coalesce", ["get", "var_rot"], ""], { "font-scale": 0.85 }], "text-justify": "left",
        "text-anchor": "left", "text-offset": [0.8, 0], "symbol-sort-key": ["-", 0, ["get", "nivel"]] },
      paint: { ...HALO, "text-color": ["match", ["get", "est"], "acima", COR.noite, "normal", COR.noite, "#4a4a4a"] } };
    const ehAsu = ["==", ["slice", ["get", "nome"], 0, 4], "Asun"];
    mapa.addLayer({ ...PORTO, id: "porto", filter: ["!", ehAsu] });
    mapa.addLayer({ ...PORTO, id: "porto-asu", filter: ehAsu, minzoom: 8.5 });
    // chuva por estação da DMH (C1/H1 do Davy, 15/12/2026): círculo maior e mais escuro quanto mais chuva, os mm ao
    // lado; o nome da cidade entra a partir do zoom 8. Vem depois dos portos: na colisão a chuva ganha
    // (a de Encarnación, 286 mm, é a notícia); o porto vizinho volta ao aproximar. Asunción (asu-t) vem depois e ganha de tudo.
    mapa.addSource("chuva", { type: "geojson", data: chuvaFC() });
    const MM = ["get", "mm"], AZ = ["#9ec5e8", "#5b8fd1", "#2b5fb0", "#173f86", "#0b2a63"];
    AZ.forEach((c, i) => mapa.addImage("chu-" + i, circulo(c, 12, 1.5), { pixelRatio: 2 }));
    mapa.addImage("chu-z", circulo("#8c8c8c", 4, 1.5, true), { pixelRatio: 2 });
    // bolha e número no MESMO símbolo: entram juntos na colisão (nada sobreposto; o que não cabe volta ao aproximar)
    const TAM = ["interpolate", ["exponential", 0.5], MM, 1, 0.34, 50, 0.62, 300, 1];
    mapa.addLayer({ id: "chu-t", type: "symbol", source: "chuva", filter: ["!=", ["get", "dup"], 1],
      layout: { ...ROT, "icon-image": ["case", ["<", MM, 1], "chu-z", ["step", MM, "chu-0", 10, "chu-1", 50, "chu-2", 100, "chu-3", 200, "chu-4"]],
        "icon-size": ["interpolate", ["linear"], ["zoom"], 5, ["*", 0.8, TAM], 10, ["*", 1.25, TAM]],
        "text-field": ["step", ["zoom"], ["case", ["<", MM, 1], ["format", "", {}], ["format", ["get", "rot"], {}]], 8.5,
          ["case", ["<", MM, 1], ["format", "", {}], ["format", ["coalesce", ["get", "cidade"], ["get", "nome"]], { "font-scale": 0.85 }, "\n", {}, ["get", "rot"], {}]]],
        "text-size": 11.5, "text-variable-anchor": ["right", "left", "top", "bottom"], "text-justify": "auto",
        "text-radial-offset": ["interpolate", ["linear"], ["zoom"], 5, ["interpolate", ["exponential", 0.5], MM, 1, 0.55, 300, 1.15], 10, ["interpolate", ["exponential", 0.5], MM, 1, 0.75, 300, 1.6]],
        // folga de 6 px em volta do círculo (16/12/2026): na visão do país, estações vizinhas se encostavam; fica a que
        // choveu mais (sort-key), a outra volta ao aproximar
        "icon-padding": 6, "symbol-sort-key": ["-", 0, MM] },
      paint: { ...HALO, "text-color": "#173f86" } });
    // sem zoom, Asunción é um ponto: a mancha vermelha forte no lugar dela diz que é ali o pior da emergência (Davy, 15/12).
    // É o ícone do próprio rótulo e vem depois dos portos, para ser colocada primeiro: na colisão, o vizinho (Ita Enramada,
    // a 6 km) some no zoom do país e volta ao aproximar.
    mapa.addImage("asu-mancha", circulo(CORES_ZONA[3], 12, 2), { pixelRatio: 2 });
    mapa.addLayer({ id: "asu-t", type: "symbol", source: "asu", maxzoom: 8.5,
      layout: { ...ROT, "icon-image": "asu-mancha", "icon-size": ["interpolate", ["linear"], ["zoom"], 4.5, 0.7, 8.5, 1.2],
        "text-field": ["get", "rot"], "text-anchor": "right", "text-offset": [-1.3, 0] },
      paint: { ...HALO, "text-color": CORES_ZONA[4] } });

    // toque: o detalhe abre na folha (window.EMDetalhe, montado com textContent)
    const abrir = p => { if (window.EMDetalhe) window.EMDetalhe(p); };
    mapa.on("click", "ref-c", async e => {
      const f = e.features[0], z = await mapa.getSource("refugios").getClusterExpansionZoom(f.properties.cluster_id);
      mapa.easeTo({ center: f.geometry.coordinates, zoom: z + 0.2, duration: reduz.matches ? 0 : 600 });
    });
    mapa.on("click", "ref-p", e => { const p = e.features[0].properties, c = e.features[0].geometry.coordinates;
      abrir({ tipo: "ref", r: { nome: p.nome, familias: p.familias, zona: p.zona, georref: p.ver ? "VERIFICAR" : "", lat: c[1], lon: c[0] } }); });
    ["chu-t"].forEach(l => mapa.on("click", l, e => {
      const p = e.features[0].properties, c = e.features[0].geometry.coordinates;
      abrir({ tipo: "chuva", e: Object.assign({}, p, { dias: JSON.parse(p.dias), lat: c[1], lon: c[0] }), janela: JAN, C: CHUVA });
    }));
    ["porto", "porto-asu"].forEach(l => mapa.on("click", l, e => { const p = e.features[0].properties; abrir({ tipo: "por", p: { nome: p.nome, nivel: p.nivel, variacao_cm: p.var, data: p.data } }); }));
    mapa.on("click", "hosp", e => { const p = e.features[0].properties, c = e.features[0].geometry.coordinates;
      abrir({ tipo: "saude", h: { nome: p["name:es"] || p.name || "Centro de salud", tipo: p.kind === "hospital" ? "hospital" : "saude", lat: c[1], lon: c[0] } }); });
    mapa.on("click", "zon-f", e => {
      if (mapa.queryRenderedFeatures(e.point, { layers: ["ref-c", "ref-p", "porto", "porto-asu", "hosp", "chu-t"] }).length) return; // o ponto por cima ganha
      const p = e.features[0].properties;
      abrir({ tipo: "zonam", z: { id: p.id, nome: p.nome, familias: p.familias, barrios: typeof p.barrios === "string" ? JSON.parse(p.barrios) : p.barrios } });
    });
    ["ref-c", "ref-p", "porto", "porto-asu", "hosp", "zon-f", "chu-t"].forEach(l => {
      mapa.on("mouseenter", l, () => { mapa.getCanvas().style.cursor = "pointer"; });
      mapa.on("mouseleave", l, () => { mapa.getCanvas().style.cursor = ""; });
    });
    // ao abrir: com ?capas= no endereço, já no enquadramento dessas camadas; sem ele (B1, 15/12/2026), fica em Asunción
    // V1 (Davy, 16/12/2026): abre SEMPRE em Asunción, onde estão os dados, mesmo com ?capas= no endereço (o endereço
    // guarda as camadas a cada toque, e reabrir caía no país inteiro, cheio de departamentos sem dado)
    camadas(null);
    const vpy = document.getElementById("em-ver-py");
    if (vpy) vpy.addEventListener("click", () => {
      const py = vpy.getAttribute("aria-pressed") !== "true";
      vpy.setAttribute("aria-pressed", String(py));
      vpy.lastChild.textContent = py ? "Volver a Asunción" : "Ver todo Paraguay";
      // cada estado com o seu ícone (Davy, 16/12/2026: "os ícones dos dois botões estão iguais"): globo para o país, alfinete para voltar à cidade
      const ic = vpy.querySelector("svg"); if (ic) ic.innerHTML = py ? '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>' : '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/>';
      mapa.fitBounds(py ? QUADROS.py : QUADROS.asu, { padding: MARGEM(), duration: reduz.matches ? 0 : 900, easing: mola });
    });
    window.MAPA_PRONTO = true;
  });

  window.addEventListener("resize", () => mapa.resize());

  // medição: dois ícones/rótulos nossos com âncoras a menos de 12 px contam como sobreposição (teste e régua)
  // alerta que encolhe (Davy, 16/12/2026): o primeiro gesto da pessoa no mapa (arrastar, aproximar, girar) deixa o
  // cartão numa linha e devolve espaço ao mapa; tocar na linha devolve o cartão. Movimento do próprio código não conta.
  const pil = document.querySelector(".em-topo .em-pilula"), alAbrir = pil && pil.querySelector(".al-abrir");
  if (pil && alAbrir) {
    const encolher = sim => { pil.classList.toggle("encolhido", sim); alAbrir.setAttribute("aria-expanded", String(!sim)); };
    ["dragstart", "zoomstart", "rotatestart", "pitchstart"].forEach(ev => mapa.on(ev, e => { if (e.originalEvent) encolher(true); }));
    // a seta abre e fecha; com o cartão encolhido, tocar em qualquer parte dele também abre
    alAbrir.addEventListener("click", e => { e.stopPropagation(); encolher(!pil.classList.contains("encolhido")); });
    pil.addEventListener("click", e => { if (pil.classList.contains("encolhido")) { e.preventDefault(); encolher(false); } });
    // R1 (Davy, 16/12/2026): no celular o cartão já nasce encolhido (nível e ação; onde e até quando), porque o
    // número, a tendência e a hora do dado estão na faixa de estado da folha; no computador abre inteiro
    if (innerWidth < 1000 || innerHeight < 640) encolher(true);
  }
  window.medirSobreposicao = () => {
    const camadas = ["chu-t", "porto", "porto-asu", "dep-sd-t", "ref-c", "ref-p", "hosp", "dep-t", "zon-t", "asu-t"].filter(l => mapa.getLayer(l));
    const fs = mapa.queryRenderedFeatures({ layers: camadas }).filter(x => x.geometry.type === "Point");
    const pts = fs.map(x => mapa.project(x.geometry.coordinates)), nome = x => x.layer.id + ":" + String(x.properties.nome || x.properties.rot || x.properties.id || "").slice(0, 24);
    const pares = []; // quais se encostam: o teste mostra os nomes, não só o número (16/12/2026)
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) < 12) pares.push(nome(fs[i]) + " / " + nome(fs[j]));
    return { visiveis: pts.length, sobrepostos: pares.length, zoom: +mapa.getZoom().toFixed(2), pares: pares.slice(0, 6) };
  };
  window.EMMapa = {
    mapa, mil,
    refugios() { return (M.refugios && M.refugios.features) || []; },
    camadas() { return [...ATIVAS]; },
    ligar(lista) { ATIVAS = new Set(lista.filter(k => GRUPOS[k])); camadas(true); },
    chuva(c) { if (!c) return; CHUVA = c; if (mapa.getSource("chuva")) mapa.getSource("chuva").setData(chuvaFC()); legenda(); },
    irPara(id) { // a lista de refúgios em «Más» leva ao ponto no mapa e abre o detalhe
      const f = M.refugios.features.find(x => x.properties.id === id); if (!f) return;
      mapa.easeTo({ center: f.geometry.coordinates, zoom: 15.5, duration: reduz.matches ? 0 : 700 });
      const p = f.properties, c = f.geometry.coordinates;
      if (window.EMDetalhe) window.EMDetalhe({ tipo: "ref", r: { nome: p.nome, familias: p.familias, zona: p.zona, georref: p.ver ? "VERIFICAR" : "", lat: c[1], lon: c[0] } });
    },
  };
}
iniciar().catch(falhou);
