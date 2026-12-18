/* Gráfico de linha no padrão FT/NYT/Reuters para o painel de emergência (rodada de 15/12/2026).
   Uma série forte na cor da marca; as outras em cinza claro com rótulo direto no fim da linha (sem legenda);
   linhas de referência num estilo só, todas com nome; uma anotação por série, só no pico; eixo Y que contém tudo.
   Leitura navegável num lugar só: o cabeçalho do gráfico (número grande e a linha de baixo) vira o ponto lido e volta ao
   soltar. No celular, arrastar o dedo na horizontal lê; na vertical a página continua rolando (touch-action: pan-y). */
(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  var COR = { forte: "#2c3459", fraca: "#c2c2c2", fracaTx: "#737373", ref: "#8c8c8c", refTx: "#595959", grade: "#ececec", eixo: "#595959", faixa: "#f0f0f0" };
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  // cor por série (Davy, 15/12/2026: "cor para cada ano para facilitar a comparação"); sem se.cor, o padrão antigo
  function corL(se) { return se.cor || (se.forte ? COR.forte : COR.fraca); }
  function corT(se) { return se.cor || (se.forte ? COR.forte : COR.fracaTx); }
  function br(v, n) { return Number(v).toFixed(n == null ? 2 : n).replace(".", ","); }

  function linha(alvo, c) {
    var velho = alvo.querySelector("svg"); if (velho) velho.remove();
    var W = Math.max(280, Math.round(alvo.clientWidth || 343)), H = c.h || 200;
    var m = { e: c.yun ? 36 : 26, d: c.margemDir == null ? 52 : c.margemDir, t: 16, b: c.xtit ? 40 : 24 };
    var sx = function (x) { return m.e + (x - c.xmin) / (c.xmax - c.xmin) * (W - m.e - m.d); };
    var sy = function (v) { return m.t + (c.ymax - v) / (c.ymax - c.ymin) * (H - m.t - m.b); };
    var s = '<svg viewBox="0 0 ' + W + " " + H + '" width="100%" role="img" aria-label="' + esc(c.aria) + '" style="touch-action:pan-y;display:block;overflow:visible">';
    if (c.faixa) {
      s += '<rect x="' + m.e + '" y="' + sy(c.faixa.b) + '" width="' + (W - m.e - m.d) + '" height="' + (sy(c.faixa.a) - sy(c.faixa.b)) + '" fill="' + COR.faixa + '"/>';
      s += '<text x="' + (W - m.d - 6) + '" y="' + (sy(c.faixa.a) + 13) + '" font-size="12" text-anchor="end" fill="' + COR.refTx + '">' + esc(c.faixa.rot) + "</text>";
    }
    (c.yticks || []).forEach(function (v) {
      s += '<line x1="' + m.e + '" x2="' + (W - m.d) + '" y1="' + sy(v) + '" y2="' + sy(v) + '" stroke="' + COR.grade + '"/>' +
        '<text x="' + (m.e - 6) + '" y="' + (sy(v) + 4) + '" font-size="12" text-anchor="end" fill="' + COR.eixo + '">' + v + (v === c.yticks[c.yticks.length - 1] && c.yun ? " " + c.yun : "") + "</text>";
    });
    (c.refs || []).forEach(function (r) {
      s += '<line x1="' + m.e + '" x2="' + (W - m.d) + '" y1="' + sy(r.v) + '" y2="' + sy(r.v) + '" stroke="' + COR.ref + '" stroke-width="1" stroke-dasharray="4 3"/>' +
        // r.meio: rótulo no meio, acima da linha (onde a série passa longe dele)
        '<text x="' + (r.meio ? (m.e + W - m.d) / 2 : r.dir ? W - m.d - 4 : m.e + 6) + '" y="' + (sy(r.v) + (r.dir && !r.meio ? 14 : -5)) + '"' + (r.meio ? ' text-anchor="middle"' : r.dir ? ' text-anchor="end"' : "") + ' font-size="12" fill="' + COR.refTx + '" stroke="#fff" stroke-width="3" paint-order="stroke">' + esc(r.rot) + "</text>";
    });
    s += '<line x1="' + m.e + '" x2="' + (W - m.d) + '" y1="' + (H - m.b) + '" y2="' + (H - m.b) + '" stroke="' + COR.eixo + '"/>';
    (c.xticks || []).forEach(function (t, i, a) {
      var anc = i === 0 ? "start" : (i === a.length - 1 ? "end" : "middle");
      s += '<text x="' + sx(t[0]) + '" y="' + (H - m.b + 16) + '" font-size="12" text-anchor="' + anc + '" fill="' + COR.eixo + '">' + esc(t[1]) + "</text>";
    });
    var fracas = c.series.filter(function (se) { return !se.forte; }), fortes = c.series.filter(function (se) { return se.forte; });
    var fins = [], A = !!c.anim, ax = function (x) { return A ? ' class="em-ax" data-ax="' + x.toFixed(1) + '"' : ""; };
    var idc = "em-clip-" + Math.random().toString(36).slice(2, 8);
    if (A) s += '<clipPath id="' + idc + '"><rect class="em-clip" x="0" y="0" width="' + m.e + '" height="' + H + '"/></clipPath><g clip-path="url(#' + idc + ')">';
    fracas.concat(fortes).forEach(function (se) {
      var pts = se.pts.filter(function (p) { return p[0] >= c.xmin && p[0] <= c.xmax; }); se._pts = pts;
      if (!pts.length) return;
      var d = pts.map(function (p, i) { return (i ? "L" : "M") + sx(p[0]).toFixed(1) + " " + sy(p[1]).toFixed(1); }).join(" ");
      if (se.area) s += '<path d="' + d + " L" + sx(pts[pts.length - 1][0]).toFixed(1) + " " + (H - m.b) + " L" + sx(pts[0][0]).toFixed(1) + " " + (H - m.b) + 'Z" fill="rgba(44,52,89,.08)"/>';
      s += '<path d="' + d + '" fill="none" stroke="' + corL(se) + '" stroke-width="' + (se.forte ? (se.cor ? 3 : 2.5) : (se.cor ? 2 : 1.5)) + '"' + (se.tracejado ? ' stroke-dasharray="5 4"' : "") + ' stroke-linejoin="round" stroke-linecap="round"/>';
      var u = pts[pts.length - 1];
      if (se.forte) s += '<circle' + ax(sx(u[0])) + ' cx="' + sx(u[0]) + '" cy="' + sy(u[1]) + '" r="4" fill="' + corL(se) + '"/>';
      if (se.rot) fins.push({ x: sx(u[0]) + 6, y: sy(u[1]) + 4, t: se.rot, forte: se.forte, ax: sx(u[0]), cor: corT(se) });
      if (se.pico) {
        var px = sx(se.pico.x), py = sy(se.pico.v);
        if (se.pico.x <= c.xmax) {
          s += '<g' + ax(px) + '><circle cx="' + px + '" cy="' + py + '" r="3" fill="#fff" stroke="' + corT(se) + '" stroke-width="1.5"/>' +
            '<text x="' + px + '" y="' + (py - 8) + '" font-size="12" text-anchor="' + (se.pico.anc || "middle") + '" fill="' + corT(se) + '" stroke="#fff" stroke-width="3" paint-order="stroke">' + esc(se.pico.rot) + "</text></g>";
        }
      }
    });
    if (A) s += "</g>";
    s += '<g class="cursor" visibility="hidden"><line y1="' + m.t + '" y2="' + (H - m.b) + '" stroke="#0d0d0d" stroke-width="1"/></g>';
    // rótulos diretos no fim de cada linha, afastados 13 px no mínimo (nada sobreposto)
    fins.sort(function (a, b) { return a.y - b.y; });
    for (var i = 1; i < fins.length; i++) if (fins[i].y - fins[i - 1].y < 13) fins[i].y = fins[i - 1].y + 13;
    fins.forEach(function (f) {
      s += '<text' + ax(f.ax) + ' x="' + Math.min(f.x, W - 2) + '" y="' + f.y + '" font-size="12" font-weight="' + (f.forte ? 700 : 600) + '" fill="' + (f.cor || (f.forte ? COR.forte : COR.fracaTx)) + '" stroke="#fff" stroke-width="3" paint-order="stroke"' +
        (f.x > W - m.d + 40 ? ' text-anchor="end"' : "") + ">" + esc(f.t) + "</text>";
    });
    (c.notas || []).forEach(function (n) {
      s += '<text' + ax(W) + ' x="' + sx(n.x) + '" y="' + sy(n.v) + '" font-size="12" text-anchor="' + (n.anc || "end") + '" fill="' + COR.fracaTx + '">' + esc(n.rot) + "</text>";
    });
    if (c.xtit) s += '<text x="' + ((m.e + W - m.d) / 2) + '" y="' + (H - 4) + '" font-size="12" text-anchor="middle" fill="' + COR.eixo + '">' + esc(c.xtit) + "</text>";
    s += '<rect x="' + m.e + '" y="0" width="' + (W - m.e - m.d) + '" height="' + H + '" fill="transparent"/></svg>';
    alvo.insertAdjacentHTML("afterbegin", s);
    var svg = alvo.querySelector("svg"), cur = svg.querySelector(".cursor"), ln = cur.querySelector("line");
    var bolas = c.series.map(function (se) {
      var b = document.createElementNS(NS, "circle"); b.setAttribute("r", se.forte ? 5 : 4);
      b.setAttribute("fill", corL(se)); b.setAttribute("stroke", "#fff"); b.setAttribute("stroke-width", 2); cur.appendChild(b); return b;
    });
    var num = c.num, sub = c.sub, guardado = null, cart = null;
    if (c.cartao) { // cartão de leitura perto do cursor (Davy, 15/12: "Día 12… é 12 de quando?"); montado por quem chama, com esc
      // legenda fixa ACIMA das curvas, não caixa flutuante por cima delas (Davy, 16/12/2026: "as informações tampam o
      // gráfico"). Parada, mostra o dia de referência (c.xPadrao); ao ler, troca para o dia lido e volta ao soltar.
      cart = document.createElement("div"); cart.className = "em-g-cartao"; cart.setAttribute("aria-live", "polite");
      var velhoC = alvo.querySelector(".em-g-cartao"); if (velhoC) velhoC.remove(); alvo.insertBefore(cart, alvo.firstChild);
      cart.innerHTML = c.cartao(c.xPadrao != null ? c.xPadrao : c.xmax);
    }
    function ler(ev) {
      var r = svg.getBoundingClientRect(), x = c.xmin + ((ev.clientX - r.left) / r.width * W - m.e) / (W - m.e - m.d) * (c.xmax - c.xmin);
      x = Math.max(c.xmin, Math.min(c.xmax, x));
      var lidos = [];
      c.series.forEach(function (se, i) {
        var best = null; (se._pts || []).forEach(function (p) { if (!best || Math.abs(p[0] - x) < Math.abs(best[0] - x)) best = p; });
        var perto = best && Math.abs(best[0] - x) <= (c.tol || 1.5);
        bolas[i].setAttribute("visibility", perto ? "visible" : "hidden");
        if (perto) { bolas[i].setAttribute("cx", sx(best[0])); bolas[i].setAttribute("cy", sy(best[1])); lidos.push([se, best]); }
      });
      var xx = Math.round(x); ln.setAttribute("x1", sx(xx)); ln.setAttribute("x2", sx(xx)); cur.setAttribute("visibility", "visible");
      if (!guardado) guardado = [num && num.innerHTML, sub && sub.innerHTML];
      if (cart) {
        cart.innerHTML = c.cartao(xx);
      }
      var o = c.ler ? c.ler(lidos, xx) : {};
      if (num && o.num != null) num.innerHTML = o.num;
      if (sub && o.sub != null) sub.innerHTML = o.sub;
    }
    function soltar() {
      cur.setAttribute("visibility", "hidden"); if (cart) cart.innerHTML = c.cartao(c.xPadrao != null ? c.xPadrao : c.xmax);
      if (guardado) { if (num) num.innerHTML = guardado[0]; if (sub) sub.innerHTML = guardado[1]; guardado = null; }
    }
    /* corrida (M1, 15/12/2026): o recorte anda da esquerda para a direita em c.anim ms; cada série leva uma bolinha
       na ponta; rótulo e pico surgem quando a ponta chega neles; tocar no gráfico termina na hora (interrompível) */
    var corrida = null;
    if (A) {
      var clip = svg.querySelector(".em-clip"), marcas = [].slice.call(svg.querySelectorAll(".em-ax")), dia = c.diaRot;
      var cabecas = c.series.map(function (se) {
        var b = document.createElementNS(NS, "circle"); b.setAttribute("r", se.forte ? 4.5 : 3);
        b.setAttribute("fill", corL(se)); b.setAttribute("visibility", "hidden"); svg.insertBefore(b, cur); return b;
      });
      var pos = function (px) {
        clip.setAttribute("width", px);
        marcas.forEach(function (el) { if (+el.getAttribute("data-ax") <= px + 0.5) el.classList.add("on"); });
        var x = c.xmin + (px - m.e) / (W - m.e - m.d) * (c.xmax - c.xmin), lidos = [];
        c.series.forEach(function (se, i) {
          var ps = se._pts || [], a = null, b = null;
          for (var k = 0; k < ps.length; k++) { if (ps[k][0] <= x) a = ps[k]; else { b = ps[k]; break; } }
          if (!a) { cabecas[i].setAttribute("visibility", "hidden"); return; }
          var y = b && b[0] > a[0] ? a[1] + (b[1] - a[1]) * Math.min(1, (x - a[0]) / (b[0] - a[0])) : a[1];
          var fim = !b; cabecas[i].setAttribute("visibility", fim ? "hidden" : "visible");
          cabecas[i].setAttribute("cx", sx(fim ? a[0] : x)); cabecas[i].setAttribute("cy", sy(y));
        });
        if (dia) dia.innerHTML = "<b>Día " + Math.max(c.xmin, Math.round(x)) + "</b>";
      };
      var raf = 0, fimCb = null;
      var terminar = function () {
        cancelAnimationFrame(raf); clip.setAttribute("width", W);
        marcas.forEach(function (el) { el.classList.add("on"); }); cabecas.forEach(function (b) { b.setAttribute("visibility", "hidden"); });
        if (dia && c.diaFim != null) dia.innerHTML = c.diaFim;
        svg.classList.remove("correndo"); corrida.ativa = false; if (fimCb) { var f = fimCb; fimCb = null; f(); }
      };
      corrida = {
        ativa: false,
        tocar: function (aoFim) {
          fimCb = aoFim || null; corrida.ativa = true; svg.classList.add("correndo");
          marcas.forEach(function (el) { el.classList.remove("on"); });
          var t0 = performance.now(), dur = c.anim, x0 = m.e, x1 = W - m.d;
          (function passo(t) {
            var p = Math.min(1, (t - t0) / dur), e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; // devagar no começo e no fim
            pos(x0 + (x1 - x0) * e);
            if (p < 1) raf = requestAnimationFrame(passo); else terminar();
          })(t0);
        },
        terminar: terminar, pronto: function () { pos(W); terminar(); }
      };
      svg.addEventListener("pointerdown", function () { if (corrida.ativa) terminar(); });
    }
    svg.addEventListener("pointermove", function (e) { if (!corrida || !corrida.ativa) ler(e); });
    svg.addEventListener("pointerdown", function (e) { if (!corrida || !corrida.ativa) ler(e); });
    svg.addEventListener("pointerleave", soltar); svg.addEventListener("pointercancel", soltar);
    svg.addEventListener("pointerup", function (e) { if (e.pointerType !== "mouse") soltar(); });
    return corrida;
  }

  /* barras com rótulo direto (luz): sem eixo Y, o número em cima de cada barra, a meta tracejada */
  function barras(alvo, c) {
    var W = Math.max(280, Math.round(alvo.clientWidth || 343)), H = c.h || 150, b = 22, t = 18, n = c.dados.length, gap = 10;
    var bw = (W - gap * (n - 1)) / n, max = Math.max.apply(null, c.dados.map(function (d) { return d.v; }));
    var s = '<svg viewBox="0 0 ' + W + " " + H + '" width="100%" role="img" aria-label="' + esc(c.aria) + '" style="display:block">';
    c.dados.forEach(function (d, i) {
      var x = i * (bw + gap), h = Math.max(2, (H - b - t) * d.v / max), y = H - b - h;
      s += d.meta ? '<rect x="' + (x + .75) + '" y="' + y + '" width="' + (bw - 1.5) + '" height="' + h + '" fill="none" stroke="' + COR.forte + '" stroke-dasharray="3 2"/>'
        : '<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + h + '" fill="' + (i === n - 2 ? COR.forte : COR.fraca) + '"/>';
      s += '<text x="' + (x + bw / 2) + '" y="' + (y - 5) + '" font-size="12" font-weight="' + (i === n - 2 ? 700 : 400) + '" text-anchor="middle" fill="' + (i === n - 2 ? COR.forte : COR.fracaTx) + '">' + esc(d.rot) + "</text>" +
        '<text x="' + (x + bw / 2) + '" y="' + (H - 6) + '" font-size="12" text-anchor="middle" fill="' + COR.eixo + '">' + esc(d.x) + "</text>";
    });
    alvo.insertAdjacentHTML("afterbegin", s + "</svg>");
  }
  window.EMGraf = { linha: linha, barras: barras, br: br };
})();
