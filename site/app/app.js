/*
 * Jornada 40h — dashboard da escala 5x2 (entregável pago).
 * Roda inteiro no navegador em cima de ../js/escala.js (gerarEscala, montarDias, DIAS…).
 * Os dados do cliente ficam no aparelho (localStorage) e no link pessoal (#d=…, o fragmento
 * não vai ao servidor). Nada é enviado para fora.
 */
(function () {
  "use strict";

  var VERSOES = {
    "42": { jornadaSemanal: 42, jornadaDiariaMax: 8.4, rotulo: "42 h", quando: "a partir de dez/2026" },
    "40": { jornadaSemanal: 40, jornadaDiariaMax: 8, rotulo: "40 h", quando: "a partir de dez/2027" }
  };
  var SEMANAS = ["A", "B"];
  var SEM_POR_MES = 4.33;
  var INTERJORNADA_MIN = 11 * 60;
  // Base legal das regras da escala. Texto conferido na compilação do Planalto (via github.com/ctresb/leis,
  // out/2026); não substitui o Diário Oficial nem a convenção coletiva da categoria.
  var FONTE = {
    cf: "https://www.planalto.gov.br/ccivil_03/constituicao/constituicaocompilado.htm",
    ec141: "https://www.planalto.gov.br/ccivil_03/constituicao/emendas/emc/emc141.htm",
    clt: "https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm",
    l605: "https://www.planalto.gov.br/ccivil_03/leis/l0605.htm",
    l10101: "https://www.planalto.gov.br/ccivil_03/leis/l10101.htm"
  };
  var LEIS = {
    jornada: { ref: "CF, art. 7º, XIII", fonte: "cf", regra: "Jornada normal de até 8 h por dia e 40 h por semana (redação da EC 141/2026), com compensação de horários por acordo ou convenção. A EC 141 reduz o limite semanal aos poucos: por isso a escala tem a versão de 42 h e a de 40 h." },
    he: { ref: "CLT, art. 59", fonte: "clt", regra: "A jornada pode ter no máximo 2 horas extras por dia, pagas com pelo menos 50% a mais que a hora normal (§ 1º; CF, art. 7º, XVI)." },
    interjornada: { ref: "CLT, art. 66", fonte: "clt", regra: "Entre duas jornadas, no mínimo 11 horas seguidas de descanso." },
    dsr: { ref: "CLT, art. 67; Lei 605/1949, art. 1º", fonte: "clt", regra: "Todo empregado tem um descanso semanal de 24 horas seguidas, de preferência no domingo. A escala 5x2 dá 2 folgas por semana, acima desse mínimo." },
    intervalo: { ref: "CLT, art. 71", fonte: "clt", regra: "Turno de mais de 6 h tem intervalo de 1 a 2 h para refeição; de 4 a 6 h, 15 minutos. O intervalo não conta como hora trabalhada (§ 2º)." },
    domingo: { ref: "Lei 10.101/2000, art. 6º", fonte: "l10101", regra: "No comércio, o trabalho no domingo é permitido (respeitada a lei do município), e a folga semanal precisa cair no domingo pelo menos 1 vez a cada 3 semanas. Para mulheres, a CLT (art. 386) pede revezamento quinzenal." },
    mulher: { ref: "CLT, art. 386", fonte: "clt", regra: "Havendo trabalho aos domingos, a escala das mulheres é de revezamento quinzenal: a folga cai no domingo pelo menos 1 vez a cada 2 semanas." },
    revezamento: { ref: "CLT, art. 67, parágrafo único", fonte: "clt", regra: "Onde há trabalho no domingo, a escala de revezamento é organizada por mês e fica à vista da fiscalização." }
  };
  function lei(k) { return " (" + LEIS[k].ref + ")"; }
  var LS_KEY = "j40h:escala:v1";
  var XLSX_URL = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
  // Modo conta (/painel): o estado vem do banco e é salvo nele. Sem isso, fica no aparelho e no link.
  var PAINEL = window.J40H_PAINEL || null;

  var $ = function (s) { return document.querySelector(s); };
  var state = null;
  var hashOrigem = "";

  /* ------------------------------------------------------------------ */
  /* Utilidades                                                         */
  /* ------------------------------------------------------------------ */

  function min(hhmm) { var p = String(hhmm || "0:0").split(":"); return (parseInt(p[0], 10) || 0) * 60 + (parseInt(p[1], 10) || 0); }
  function hhmm(m) { m = ((Math.round(m) % 1440) + 1440) % 1440; var h = Math.floor(m / 60), r = m % 60; return (h < 10 ? "0" : "") + h + ":" + (r < 10 ? "0" : "") + r; }
  function falada(m) { m = ((Math.round(m) % 1440) + 1440) % 1440; var h = Math.floor(m / 60), r = m % 60; return r ? h + "h" + (r < 10 ? "0" : "") + r : h + "h"; }
  function horas(h) { var v = Math.round(h * 10) / 10; return String(v).replace(".", ",") + " h"; }
  // Duração de turno como se fala: 8h24, 9 h.
  function hm(h) { var t = Math.round(h * 60), m = t % 60; return Math.floor(t / 60) + (m ? "h" + (m < 10 ? "0" : "") + m : " h"); }
  function brl(v) { return "R$ " + Math.round(v).toLocaleString("pt-BR"); }
  function brl2(v) { return "R$ " + v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function uid() { return Math.random().toString(36).slice(2, 9); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function dur(c) { var a = min(c.inicio), b = min(c.fim); if (b <= a) b += 1440; return (b - a) / 60; }
  // Almoço fora da jornada (s.intervalo === "fora"): o turno na loja é a jornada + o intervalo, e as horas
  // da pessoa descontam o intervalo. "dentro" (escalas antigas mantidas pelo dono): o intervalo fica dentro do turno.
  function fora(s) { return !!s && s.intervalo === "fora"; }
  // Intervalo de refeição de quem trabalha mais de 6 h, escolhido pelo dono: 1 h (padrão) ou 2 h (CLT, art. 71).
  function imin(s) { return s && Number(s.intervaloMin) === 120 ? 120 : 60; }
  // Folga da mulher no domingo a cada 2 semanas (CLT, art. 386): vale sempre, salvo convenção coletiva aplicada que diga o contrário.
  function domMulher(s) { return !(s && s.regras && s.regras.domingoMulher === false); }
  // Convenção com folga no domingo a cada 2 semanas para todos (regras.domingoTodos === 2): como a da mulher, para todo mundo.
  function domTodos(s) { return !!(s && s.regras && s.regras.domingoTodos === 2); }
  // Quem precisa folgar no domingo a cada 2 semanas: a mulher (CLT, art. 386) ou todos, pela convenção.
  function domQuinzenal(s, p) { return domTodos(s) || (p.sexo === "F" && domMulher(s)); }
  // Limites da versão (42 h ou 40 h) com a convenção aplicada: ela só baixa a jornada, nunca sobe.
  function versaoEf(s, v) {
    var V = VERSOES[v], r = (s && s.regras) || {};
    var js = Number(r.jornadaSemanal) > 0 ? Math.min(V.jornadaSemanal, Number(r.jornadaSemanal)) : V.jornadaSemanal;
    var jd = Number(r.jornadaDiaria) > 0 ? Math.min(V.jornadaDiariaMax, Number(r.jornadaDiaria)) : V.jornadaDiariaMax;
    return { jornadaSemanal: js, jornadaDiariaMax: jd, rotulo: V.rotulo, quando: V.quando, jornada: horas(js), cct: js < V.jornadaSemanal || jd < V.jornadaDiariaMax };
  }
  function regrasMotor(s, v) { return { jornadaDiariaMax: versaoEf(s, v).jornadaDiariaMax, intervaloFora: fora(s), intervaloMin: imin(s) }; }
  function pausaMin(c, s) { return fora(s) ? intervaloDe(Math.round(dur(c) * 60), imin(s)) : 0; }
  function trab(c, s) { return dur(c) - pausaMin(c, s) / 60; }
  // Início do almoço (1 h ou 2 h), em minutos no eixo do turno [ini, fim): o marcado na grade ou o meio do turno.
  function almocoIni(c, s, ini, fim) {
    var L = pausaMin(c, s);
    if (L < 60) return null;
    if (c.almoco && /^\d\d:\d\d$/.test(c.almoco)) { var a = min(c.almoco); while (a < ini) a += 1440; if (a + L <= fim) return a; }
    return ini + Math.round((fim - ini - L) / 2 / 30) * 30;
  }
  // Pedaços em que a pessoa está no balcão: o turno sem o almoço.
  function presencas(c, s, abre) {
    var x = faixaTurno(c, abre), a = almocoIni(c, s, x[0], x[1]);
    return a == null ? [x] : [[x[0], a], [a + pausaMin(c, s), x[1]]];
  }
  function textoAlmoco(c, s) {
    var x = faixaTurno(c, 0), a = almocoIni(c, s, x[0], x[1]);
    return a == null ? "" : "almoço " + falada(a % 1440) + "–" + falada((a + pausaMin(c, s)) % 1440);
  }
  function slug(s) { return String(s || "escala").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "escala"; }

  function b64urlEncode(str) {
    var bytes = new TextEncoder().encode(str), bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function b64urlDecode(s) {
    s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "=";
    var bin = atob(s), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function toast(msg) {
    var t = $("#toast"); t.textContent = msg; t.classList.add("on");
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove("on"); }, 2600);
  }

  /* ------------------------------------------------------------------ */
  /* Estado e persistência                                              */
  /* ------------------------------------------------------------------ */

  function estadoExemplo() {
    var f = {};
    DIAS.forEach(function (d) { f[d] = d === "dom" ? null : { abre: "06:00", fecha: d === "sab" ? "14:00" : "19:00", pessoas: 2 }; });
    var s = {
      v: 1,
      negocio: { nome: "Meu negócio", tipo: "Padaria" },
      funcionamento: f,
      equipe: exemploEquipe(4, "Padaria").map(function (p) { return { id: uid(), nome: p.nome, funcao: p.funcao, salario: null, folgaFixa: "" }; }),
      custos: { salario: 1800, encargos: 1.7, he: 50 },
      versao: "42", semana: "A", escalas: {}
    };
    gerarTudo(s);
    return s;
  }

  // Catálogo de funções (nasce das funções que a equipe já tem) e horários de pico válidos.
  function normalizarFuncoesPicos(s) {
    var fs = [], vistos = {}, idsUsados = {};
    (Array.isArray(s.funcoes) ? s.funcoes : []).forEach(function (f) {
      var nome = String((f && f.nome) || "").trim().slice(0, 40), k = normFuncao(nome);
      if (!k || vistos[k]) return;
      var id = f.id && !idsUsados[f.id] ? String(f.id) : uid();
      vistos[k] = id; idsUsados[id] = 1; fs.push({ id: id, nome: nome });
    });
    s.equipe.forEach(function (p) {
      var k = normFuncao(p.funcao); if (!k || vistos[k]) return;
      var id = uid(); vistos[k] = id; fs.push({ id: id, nome: String(p.funcao).trim().slice(0, 40) });
    });
    s.funcoes = fs;
    var hora = /^([01]\d|2[0-3]):[0-5]\d$/;
    s.picos = (Array.isArray(s.picos) ? s.picos : []).map(function (pc) {
      pc = pc || {};
      return {
        id: pc.id || uid(),
        dias: DIAS.filter(function (d) { return (pc.dias || []).indexOf(d) >= 0; }),
        inicio: String(pc.inicio || ""), fim: String(pc.fim || ""),
        funcao: fs.some(function (f) { return f.id === pc.funcao; }) ? pc.funcao : "",
        pessoas: Math.max(1, Math.min(50, Math.round(Number(pc.pessoas) || 1)))
      };
    }).filter(function (pc) { return hora.test(pc.inicio) && hora.test(pc.fim) && pc.inicio !== pc.fim; });
  }
  function nomeFuncao(s, id) { var f = (s.funcoes || []).filter(function (x) { return x.id === id; })[0]; return f ? f.nome : ""; }
  // Picos para o motor e para as contas: função pelo nome.
  function picosMotor(s) {
    return (s.picos || []).map(function (pc) { return { dias: pc.dias, inicio: pc.inicio, fim: pc.fim, funcao: pc.funcao ? nomeFuncao(s, pc.funcao) : "", pessoas: pc.pessoas }; });
  }
  // Dia para as contas de necessidade: pessoas ao mesmo tempo e picos no eixo do dia.
  function diaNec(s, d) {
    var f = s.funcionamento[d]; if (!f) return null;
    return { pessoas: Math.max(1, Number(f.pessoas) || 1), picos: picosDoDia(picosMotor(s), d, min(f.abre)) };
  }
  // Necessidade da meia hora que começa em t (minutos no eixo do dia): total e por função (nome normalizado).
  function necessidade(s, d, t) { var dn = diaNec(s, d); return dn ? necessidadeBloco(dn, t) : { total: 0, porFuncao: {} }; }
  // Maior número de pessoas pedido ao mesmo tempo no dia (pessoas do dia ou pico, o que for maior).
  function pessoasNecessarias(s, d) {
    var f = s.funcionamento[d]; if (!f) return 0;
    var dn = diaNec(s, d), m = dn.pessoas;
    dn.picos.forEach(function (pc) { for (var t = pc.ini; t < pc.fim; t += 30) m = Math.max(m, necessidadeBloco(dn, t).total); });
    return m;
  }
  // Horas de gente pedidas no dia (pessoas × horas, mais os picos).
  function horasPedidas(s, d) {
    var f = s.funcionamento[d]; if (!f) return 0;
    var dn = diaNec(s, d), a = min(f.abre), b = min(f.fecha); if (b <= a) b += 1440;
    if (!dn.picos.length) return dur({ inicio: f.abre, fim: f.fecha }) * dn.pessoas;
    var h = 0; for (var t = a; t < b; t += 30) h += necessidadeBloco(dn, t).total * Math.min(30, b - t) / 60;
    return h;
  }

  // Formato do link pessoal: o mesmo estado, sem nada além do necessário.
  function normalizar(s) {
    s.v = 1;
    s.negocio = s.negocio || { nome: "", tipo: "" };
    s.custos = s.custos || { salario: 1800, encargos: 1.7, he: 50 };
    // "1.621" lido como número vira 1,621: salário abaixo de R$ 100 é o ponto de milhar perdido.
    if (Number(s.custos.salario) > 0 && Number(s.custos.salario) < 100) s.custos.salario = Math.round(Number(s.custos.salario) * 1000);
    s.versao = VERSOES[s.versao] ? s.versao : "42";
    s.semana = s.semana === "B" ? "B" : "A";
    s.equipe = (s.equipe || []).map(function (p) {
      var np = Array.isArray(p.naoPode) ? p.naoPode.filter(function (d) { return DIAS.indexOf(d) >= 0; }) : [];
      var hs = Number(p.horas) > 0 ? Math.min(60, Math.round(Number(p.horas))) : null;
      return { id: p.id || uid(), nome: p.nome || "", funcao: p.funcao || "", salario: p.salario || null, horas: hs, horasDia: horasDiaDe(p.horasDia), folgaFixa: p.folgaFixa || "", naoPode: np,
        sexo: p.sexo === "F" || p.sexo === "M" ? p.sexo : "", naoFolgaCom: Array.isArray(p.naoFolgaCom) ? p.naoFolgaCom.slice() : [] };
    });
    simetrizarPares(s.equipe);
    normalizarFuncoesPicos(s);
    s.pendente = !!s.pendente;
    if (s.intervalo !== "fora" && s.intervalo !== "dentro") s.intervalo = undefined;
    s.intervaloMin = imin(s);
    s.regras = normRegras(s.regras);
    s.convencao = normConvencao(s.convencao);
    if (!s.convencao) delete s.convencao;
    if (!s.escalas || !s.escalas["42"] || !s.escalas["40"]) { s.intervalo = s.intervalo || "fora"; gerarTudo(s); }
    return s;
  }

  // Par que não folga junto: só ids que existem, sem a própria pessoa, sem repetição, e sempre dos dois lados.
  function simetrizarPares(equipe) {
    var ids = equipe.map(function (p) { return p.id; });
    equipe.forEach(function (p) {
      p.naoFolgaCom = (p.naoFolgaCom || []).filter(function (id, i, a) { return id !== p.id && ids.indexOf(id) >= 0 && a.indexOf(id) === i; });
    });
    equipe.forEach(function (p) {
      p.naoFolgaCom.forEach(function (id) {
        var q = equipe[ids.indexOf(id)];
        if (q.naoFolgaCom.indexOf(p.id) < 0) q.naoFolgaCom.push(p.id);
      });
    });
  }

  /* ------------------------------------------------------------------ */
  /* Convenção coletiva (CCT) anexada                                   */
  /* ------------------------------------------------------------------ */

  // A CLT vale sempre; a convenção só muda o que diz de forma expressa. Só estes tipos o painel sabe aplicar.
  var TIPOS_CCT = ["jornadaSemanal", "jornadaDiaria", "intervaloMin", "domingoMulher", "domingoTodos", "adicionalHE", "pisoSalarial"];
  // Faixas aceitas (iguais às do servidor): fora delas a regra é ignorada.
  var FAIXA_CCT = { jornadaSemanal: [20, 44], jornadaDiaria: [4, 10] };
  // Jornada da convenção só vale se for menor que a da lei (a maior das versões); nunca sobe.
  var MAX_SEMANAL = Math.max(VERSOES["42"].jornadaSemanal, VERSOES["40"].jornadaSemanal);
  var MAX_DIARIA = Math.max(VERSOES["42"].jornadaDiariaMax, VERSOES["40"].jornadaDiariaMax);
  function cctMuda(r) {
    return r.tipo === "jornadaSemanal" ? r.valor < MAX_SEMANAL - 1e-9 : r.tipo === "jornadaDiaria" ? r.valor < MAX_DIARIA - 1e-9 : true;
  }
  // Regras de escala do estado: domingoMulher sempre; jornadaSemanal, jornadaDiaria e domingoTodos só quando a convenção aplicada traz.
  function normRegras(r) {
    r = r && typeof r === "object" ? r : {};
    var o = { domingoMulher: r.domingoMulher !== false };
    ["jornadaSemanal", "jornadaDiaria"].forEach(function (k) {
      var n = Number(r[k]), f = FAIXA_CCT[k];
      if (n >= f[0] && n <= f[1]) o[k] = Math.round(n * 10) / 10;
    });
    if (Number(r.domingoTodos) === 2) o.domingoTodos = 2;
    return o;
  }
  function normConvencao(c) {
    if (!c || typeof c !== "object") return null;
    var t = function (v, n) { return typeof v === "string" ? v.slice(0, n) : ""; };
    var vistos = {};
    var regras = (Array.isArray(c.regras) ? c.regras : []).filter(function (r) {
      if (!r || TIPOS_CCT.indexOf(r.tipo) < 0 || vistos[r.tipo]) return false;
      var n = Number(r.valor), f = FAIXA_CCT[r.tipo];
      if (r.tipo === "domingoTodos" ? n !== 2 : f ? !(n >= f[0] && n <= f[1]) : r.tipo !== "domingoMulher" && !(n > 0)) return false;
      vistos[r.tipo] = 1;
      return true;
    }).map(function (r) {
      var n = Number(r.valor);
      return { tipo: r.tipo, valor: r.tipo === "domingoMulher" ? false : r.tipo === "intervaloMin" ? (n === 120 ? 120 : 60) : FAIXA_CCT[r.tipo] ? Math.round(n * 10) / 10 : n, texto: t(r.texto, 200), clausula: t(r.clausula, 60) };
    });
    var outras = (Array.isArray(c.outras) ? c.outras : []).filter(function (x) { return x && x.texto; }).slice(0, 12).map(function (x) { return { texto: t(x.texto, 300), clausula: t(x.clausula, 60) }; });
    var aplicadas = (Array.isArray(c.aplicadas) ? c.aplicadas : []).filter(function (k, i, a) { return TIPOS_CCT.indexOf(k) >= 0 && a.indexOf(k) === i; });
    return { nome: t(c.nome, 160) || "Convenção coletiva", registro: t(c.registro, 40), vigencia: t(c.vigencia, 80), categoria: t(c.categoria, 200), lidaEm: t(c.lidaEm, 30), regras: regras, outras: outras, aplicadas: aplicadas };
  }

  // "Intervalo de 2 h para refeição (cláusula 12ª)"
  function textoRegraCct(r) {
    var t = r.tipo === "jornadaSemanal" ? "Jornada de " + horas(r.valor) + " por semana"
      : r.tipo === "jornadaDiaria" ? "Jornada de até " + hm(r.valor) + " por dia"
      : r.tipo === "domingoTodos" ? "Folga no domingo a cada 2 semanas para todos"
      : r.tipo === "intervaloMin" ? "Intervalo de " + hm(r.valor / 60) + " para refeição"
      : r.tipo === "domingoMulher" ? "Mulheres no rodízio de domingo como os homens, sem a folga no domingo a cada 2 semanas"
      : r.tipo === "adicionalHE" ? "Hora extra com adicional de " + r.valor + "%"
      : "Piso salarial de " + brl2(r.valor);
    return t + (r.clausula ? " (" + r.clausula + ")" : "");
  }

  // Aplica as regras escolhidas e monta a escala de novo. Devolve os textos do que mudou.
  function aplicarConvencao(s, conv, tipos) {
    conv = normConvencao(conv);
    s.regras = { domingoMulher: true };
    var feitas = [], textos = [];
    conv.regras.forEach(function (r) {
      if (tipos.indexOf(r.tipo) < 0) return;
      if (r.tipo === "intervaloMin") s.intervaloMin = r.valor;
      else if (r.tipo === "domingoMulher") s.regras.domingoMulher = false;
      else if (r.tipo === "jornadaSemanal" || r.tipo === "jornadaDiaria") { if (!cctMuda(r)) return; s.regras[r.tipo] = r.valor; } // só se for menor que a da lei
      else if (r.tipo === "domingoTodos") s.regras.domingoTodos = 2;
      else if (r.tipo === "adicionalHE") s.custos.he = r.valor;
      else if (r.valor > Number(s.custos.salario)) s.custos.salario = r.valor; // piso: só sobe o salário médio
      else return;
      feitas.push(r.tipo); textos.push(textoRegraCct(r));
    });
    conv.aplicadas = feitas;
    conv.lidaEm = conv.lidaEm || new Date().toISOString().slice(0, 10);
    s.convencao = conv;
    if (s.briefingAplicado) { delete s.briefingAplicado.convencao; delete s.briefingAplicado.convencaoFalhou; }
    gerarTudo(s); s.pendente = false;
    return textos;
  }

  // PDF (File) ou texto colado → convenção lida pela IA (rota do painel). Rejeita com a mensagem para o dono.
  function lerConvencaoIA(arquivo, texto) {
    var op = arquivo ? (function () { var fd = new FormData(); fd.append("arquivo", arquivo); return { method: "POST", credentials: "same-origin", body: fd }; })()
      : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ texto: texto }) };
    return fetch(PAINEL.ia + "/convencao", op).catch(function () { throw new Error("Sem conexão. Confira a internet e tente de novo."); }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.status === 401) { location.href = PAINEL.login; throw new Error("Entre de novo."); }
        if (!r.ok || !d.convencao) throw new Error(d.erro || "Não foi possível ler a convenção. Tente de novo.");
        var c = normConvencao(d.convencao); c.lidaEm = new Date().toISOString().slice(0, 10);
        return c;
      });
    });
  }
  function erroArquivoCct(f) {
    if (!f) return "";
    if (f.type !== "application/pdf" && !/\.pdf$/i.test(f.name || "")) return "O arquivo da convenção precisa ser um PDF.";
    if (f.size > 10 * 1024 * 1024) return "O PDF da convenção passa de 10 MB.";
    return "";
  }

  var cctLida = null; // convenção lida e ainda não aplicada (card em "Negócio e equipe")
  function renderCct() {
    if (!(PAINEL && PAINEL.ia)) return;
    $("#cct").hidden = false;
    var c = cctLida || state.convencao, h = "";
    if (c) {
      var info = [c.registro && "Registro " + c.registro, c.vigencia && "Vigência " + c.vigencia, c.categoria].filter(Boolean).join(" · ");
      h += '<div class="cct-lida"><h4>' + esc(c.nome) + "</h4>" + (info ? '<p class="muted sm">' + esc(info) + "</p>" : "");
      h += c.regras.length ? "<p><b>O que muda na escala</b></p><ul>" + c.regras.map(function (r) {
        var marcada = cctLida ? true : c.aplicadas.indexOf(r.tipo) >= 0;
        var nota = r.tipo === "pisoSalarial" && r.valor <= Number(state.custos.salario) ? " — seu salário médio já é maior, não muda"
          : !cctMuda(r) ? " — não é menor que a jornada da lei, não muda" : "";
        return '<li><label class="chk"><input type="checkbox" data-cct-tipo="' + r.tipo + '"' + (marcada ? " checked" : "") + "> <span>" + esc(textoRegraCct(r) + nota) + "</span></label></li>";
      }).join("") + "</ul>" : '<p class="muted sm">A convenção não muda nada que o painel aplica sozinho: vale a CLT.</p>';
      if (c.outras.length) h += "<p><b>Outras regras da convenção — confira com seu contador</b></p><ul class=\"cct-outras\">" + c.outras.map(function (x) {
        return "<li>" + esc(x.texto + (x.clausula ? " (" + x.clausula + ")" : "")) + "</li>";
      }).join("") + "</ul>";
      h += '<div class="cct-acts"><button type="button" class="b sm" data-cct="aplicar">Aplicar e montar a escala de novo</button>' +
        (cctLida ? '<button type="button" class="b ghost sm" data-cct="descartar">Descartar</button>' : '<button type="button" class="b ghost sm" data-cct="remover">Remover convenção</button>') + "</div>";
      if (!cctLida && c.aplicadas.length) h += '<p class="muted sm">Aplicada: ' + esc(c.regras.filter(function (r) { return c.aplicadas.indexOf(r.tipo) >= 0; }).map(textoRegraCct).join("; ")) + ".</p>";
      h += "</div>";
    }
    if (!cctLida) h += '<div class="cct-form"><label>' + (state.convencao ? "Ler outra convenção (PDF)" : "PDF da convenção") + '<input type="file" id="cctArq" accept="application/pdf,.pdf"></label>' +
      '<label>ou cole o texto<textarea id="cctTexto" rows="3" maxlength="200000" placeholder="Cole aqui o texto da convenção"></textarea></label>' +
      '<div class="cct-acts"><button type="button" class="b ghost sm" data-cct="ler">Ler convenção</button><span class="muted sm" id="cctStatus"></span></div></div>';
    h += '<p class="cct-err" id="cctErr" hidden></p>';
    $("#cctConteudo").innerHTML = h;
  }

  var salvarTimer = null;
  function salvar() {
    if (PAINEL) {
      $("#tSalvo").textContent = "salvando…";
      clearTimeout(salvarTimer);
      salvarTimer = setTimeout(salvarNaConta, 600);
      return;
    }
    try { localStorage.setItem(LS_KEY, JSON.stringify({ hash: hashOrigem, state: state })); $("#tSalvo").textContent = "salvo neste aparelho"; }
    catch (e) { $("#tSalvo").textContent = "não foi possível salvar neste aparelho: use Copiar link"; }
  }

  function salvarNaConta() {
    fetch(PAINEL.api, { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ estado: state }) })
      .then(function (r) {
        if (r.status === 401) { location.href = PAINEL.login; return; }
        $("#tSalvo").textContent = r.ok ? "salvo na sua conta" : "erro ao salvar: tente de novo";
      })
      .catch(function () { $("#tSalvo").textContent = "sem conexão: alterações não salvas"; });
  }

  function carregar() {
    var salvo = null;
    try { salvo = JSON.parse(localStorage.getItem(LS_KEY) || "null"); } catch (e) { salvo = null; }
    var m = location.hash.match(/[#&]d=([A-Za-z0-9_-]+)/);
    if (m) {
      hashOrigem = m[1];
      // Mesmo link aberto de novo: vale o que foi editado neste aparelho.
      if (salvo && salvo.hash === hashOrigem && salvo.state) return normalizar(salvo.state);
      try { return normalizar(JSON.parse(b64urlDecode(m[1]))); }
      catch (e) { toast("Link inválido ou incompleto. Abrindo a última escala salva."); }
    }
    if (salvo && salvo.state) { hashOrigem = salvo.hash || ""; return normalizar(salvo.state); }
    return null;
  }

  function linkPessoal() {
    var h = b64urlEncode(JSON.stringify(state));
    hashOrigem = h;
    salvar();
    var url = location.origin + location.pathname + "#d=" + h;
    try { history.replaceState(null, "", "#d=" + h); } catch (e) {}
    return url;
  }

  /* ------------------------------------------------------------------ */
  /* Geração (motor) e cálculo                                          */
  /* ------------------------------------------------------------------ */

  // Meio período: carga semanal (horas) menor que a jornada da versão. O motor monta os turnos de quem
  // é tempo integral; quem é meio período entra depois, nos horários que ainda faltam gente.
  // Jornada própria: horasDia menor que a jornada diária da versão. A pessoa fica no motor, com turno desse
  // tamanho, 5 dias por semana; horas (se houver) limita a semana. Só horas, sem horasDia = meio período.
  function horasDiaDe(x) { var n = Number(x); return n > 0 ? Math.min(8.4, Math.round(n * 10) / 10) : null; }
  function jornadaPropria(p, v, s) { var h = Number(p.horasDia) || 0; return h > 0 && h < versaoEf(s, v).jornadaDiariaMax - 1e-9; }
  function parcial(p, v, s) { var h = Number(p.horas) || 0; return !jornadaPropria(p, v, s) && h > 0 && h < versaoEf(s, v).jornadaSemanal - 1e-9; }
  function limiteSemana(p, v, s) {
    var J = versaoEf(s, v).jornadaSemanal;
    if (parcial(p, v, s)) return Number(p.horas);
    if (jornadaPropria(p, v, s)) return Math.min(Number(p.horas) > 0 ? Number(p.horas) : Infinity, Number(p.horasDia) * 5, J);
    return J;
  }
  function diaMax(p, v, s) { return jornadaPropria(p, v, s) ? Number(p.horasDia) : versaoEf(s, v).jornadaDiariaMax; }
  // Reparos que trocam turnos entre pessoas só trocam dentro da mesma classe: mesmo tamanho e mesmo limite semanal.
  function classeTurno(p, v, s) { return diaMax(p, v, s) + "|" + limiteSemana(p, v, s); }
  // Turnos de quem tem jornada própria num dia aberto (mesmo gerador do motor).
  function turnosDaPessoa(s, v, p, d) {
    var dia = montarDias(s.funcionamento, regrasMotor(s, v))[d];
    if (!dia || !dia.aberto) return [];
    return turnosProprios(dia.abre, dia.fecha, Math.round(Number(p.horasDia) * 60), fora(s), imin(s));
  }
  // Quem tem jornada própria pode ficar sozinha na classe, sem com quem trocar para ter 11 h de descanso.
  // Busca exata por pessoa: em cada dia de trabalho, o turno dela pode virar abertura, meio ou fechamento com
  // as mesmas horas de trabalho (não muda a semana dela); primeiro tenta o turno atual.
  function repararProprios(s, v, g, pessoas) {
    pessoas.forEach(function (p) {
      var lin = g[p.id]; if (!lin) return;
      if (DIAS.every(function (d, i) { return i === 0 || descanso(lin[DIAS[i - 1]], lin[d]) >= INTERJORNADA_MIN; })) return;
      var ops = DIAS.map(function (d) {
        var c = lin[d]; if (!c || c.tipo !== "turno") return [c];
        var tr = Math.round(trab(c, s) * 60), dia = montarDias(s.funcionamento, regrasMotor(s, v))[d];
        var outros = dia && dia.aberto ? turnosProprios(dia.abre, dia.fecha, tr, fora(s), imin(s)).map(function (t) {
          return { tipo: "turno", inicio: hhmm(t.inicio % 1440), fim: hhmm(t.fim % 1440), rotulo: t.rotulo };
        }).filter(function (x) { return Math.abs(trab(x, s) - trab(c, s)) < 1e-9 && !(x.inicio === c.inicio && x.fim === c.fim); }) : [];
        return [c].concat(outros);
      });
      var escolha = [];
      (function busca(i) {
        if (i === DIAS.length) return true;
        for (var k = 0; k < ops[i].length; k++) {
          if (i > 0 && descanso(escolha[i - 1], ops[i][k]) < INTERJORNADA_MIN) continue;
          escolha[i] = ops[i][k];
          if (busca(i + 1)) return true;
        }
        return false;
      })(0) && DIAS.forEach(function (d, i) { lin[d] = escolha[i]; });
    });
  }


  function entradaMotor(s, v, sem, lista) {
    var vistos = {}, nomeDe = {}, L = lista || s.equipe;
    L.forEach(function (p, i) {
      var nome = (p.nome || "Pessoa " + (i + 1)).trim();
      while (vistos[nome]) nome = nome + " ·";
      vistos[nome] = true;
      nomeDe[p.id] = nome;
    });
    var funcionarios = L.map(function (p) {
      var f = { nome: nomeDe[p.id], funcao: p.funcao };
      if (p.folgaFixa) f.folgaFixa = p.folgaFixa;
      if (p.naoPode && p.naoPode.length) f.naoPode = p.naoPode.slice();
      if (p.sexo) f.sexo = p.sexo;
      if (v && jornadaPropria(p, v, s)) { f.horasDia = Number(p.horasDia); f.horasSemana = limiteSemana(p, v, s); }
      // Parceiros fora da lista (meio período) não entram no motor: ficam só no alerta.
      var par = (p.naoFolgaCom || []).filter(function (id) { return nomeDe[id]; }).map(function (id) { return nomeDe[id]; });
      if (par.length) f.naoFolgaCom = par;
      return f;
    });
    return {
      negocio: { nome: s.negocio.nome, tipo: s.negocio.tipo },
      funcionamento: s.funcionamento,
      funcionarios: funcionarios,
      salarioMedio: s.custos.salario,
      semana: sem,
      picos: picosMotor(s),
      regras: { jornadaSemanal: versaoEf(s, v).jornadaSemanal, jornadaDiariaMax: versaoEf(s, v).jornadaDiariaMax, intervaloFora: fora(s), intervaloMin: imin(s), domingoMulher: domMulher(s), domingoTodos: domTodos(s) ? 2 : null }
    };
  }

  function gerar(s, v, sem) {
    var integrais = s.equipe.filter(function (p) { return !parcial(p, v, s); });
    var saida = integrais.length ? gerarEscala(entradaMotor(s, v, sem, integrais)) : { grade: [] };
    var g = {};
    integrais.forEach(function (p, i) {
      var linha = saida.grade[i];
      g[p.id] = {};
      DIAS.forEach(function (d) {
        var c = linha ? linha.dias[d] : { tipo: "livre" };
        g[p.id][d] = c.tipo === "turno" ? { tipo: "turno", inicio: c.inicio, fim: c.fim, rotulo: c.rotulo } : { tipo: c.tipo };
      });
    });
    // Reparo das 11 h troca turnos entre pessoas do mesmo dia: só entre quem tem o mesmo tamanho de turno.
    var porTam = {};
    integrais.forEach(function (p) { var k = classeTurno(p, v, s); (porTam[k] = porTam[k] || []).push(p.id); });
    Object.keys(porTam).forEach(function (k) { repararDescanso(g, porTam[k]); });
    // Quem ainda ficou sem 11 h (sozinho na classe ou sem troca possível): muda o próprio turno, mesmas horas.
    repararProprios(s, v, g, integrais);
    // Almoço de quem é tempo integral antes: o meio período entra nos buracos que sobram, inclusive na hora do almoço.
    marcarAlmocos(s, g, integrais.map(function (p) { return p.id; }));
    cobrirComReserva(s, v, g, integrais);
    preencherReservas(s, v, g, integrais);
    encaixarParciais(s, v, g, sem);
    marcarAlmocos(s, g, s.equipe.filter(function (p) { return parcial(p, v, s); }).map(function (p) { return p.id; }));
    return g;
  }

  // Início e fim de um turno em minutos, no mesmo eixo do dia (turno que vira a noite passa de 1440).
  function faixaTurno(c, abre) {
    var i = min(c.inicio), e = min(c.fim);
    if (i < abre - 120) { i += 1440; e += 1440; }
    if (e <= i) e += 1440;
    return [i, e];
  }

  // Coloca quem é meio período nos horários com menos gente que o pedido: a cada passo, o turno (até a
  // jornada diária e o que resta da carga semanal) que cobre mais meia-horas em falta, respeitando
  // folga fixa, dias que a pessoa não pode, 2 folgas e 11 h de descanso entre um dia e outro.
  // Mulher em meio período não pega o domingo na semana B: assim folga no domingo a cada 2 semanas (CLT, art. 386).
  function encaixarParciais(s, v, g, sem) {
    var R = versaoEf(s, v), maxDia = Math.round(R.jornadaDiariaMax * 60), fo = fora(s), im = imin(s);
    var liq = function (pres) { return pres - (fo ? intervaloDe(pres, im) : 0); };
    var parciais = s.equipe.filter(function (p) { return parcial(p, v, s); });
    if (!parciais.length) return;
    var falta = {};
    DIAS.forEach(function (d) {
      var f = s.funcionamento[d]; if (!f) return;
      var a = min(f.abre), b = min(f.fecha); if (b <= a) b += 1440;
      var dn = diaNec(s, d), bl = [];
      var turnos = Object.keys(g).map(function (id) { return g[id][d]; }).filter(function (c) { return c && c.tipo === "turno"; }).map(function (c) { return presencas(c, s, a); });
      for (var t = a; t < b; t += 30) {
        var n = 0; turnos.forEach(function (ps) { if (ps.some(function (x) { return x[0] <= t && t < x[1]; })) n++; });
        bl.push({ t: t, f: Math.max(0, necessidadeBloco(dn, t).total - n) });
      }
      falta[d] = { a: a, b: b, bl: bl };
    });
    parciais.forEach(function (p) {
      var resta = Math.round(Math.min(Number(p.horas), R.jornadaSemanal) * 60), usados = {}, nUsados = 0;
      g[p.id] = {};
      var cabe = function (d, ini, fim) {
        var i = DIAS.indexOf(d), ant = usados[DIAS[i - 1]], prox = usados[DIAS[i + 1]];
        return (!ant || ini + 1440 - ant[1] >= INTERJORNADA_MIN) && (!prox || prox[0] + 1440 - fim >= INTERJORNADA_MIN);
      };
      while (resta >= 120 && nUsados < 5) {
        var melhor = null, lim = Math.min(maxDia, resta), limPres = presencaDe(lim, fo, im);
        DIAS.forEach(function (d) {
          var F = falta[d];
          if (!F || usados[d] || p.folgaFixa === d || (p.naoPode || []).indexOf(d) >= 0) return;
          if (d === "dom" && sem === "B" && domQuinzenal(s, p)) return;
          for (var i = 0; i < F.bl.length; i++) {
            if (!F.bl[i].f) continue;
            var ganho = 0;
            for (var j = i; j < F.bl.length && (j - i + 1) * 30 <= limPres; j++) {
              if (!F.bl[j].f) continue;
              ganho += F.bl[j].f;
              var ini = F.bl[i].t, fim = F.bl[j].t + 30;
              if (fim - ini < 120) { fim = Math.min(F.b, ini + 120); ini = Math.max(F.a, fim - 120); }
              if (liq(fim - ini) > lim || !cabe(d, ini, fim)) continue;
              if (!melhor || ganho > melhor.ganho || (ganho === melhor.ganho && fim - ini < melhor.fim - melhor.ini)) melhor = { d: d, ini: ini, fim: fim, ganho: ganho };
            }
          }
        });
        if (!melhor) break;
        usados[melhor.d] = [melhor.ini, melhor.fim]; nUsados++;
        resta -= liq(melhor.fim - melhor.ini);
        g[p.id][melhor.d] = { tipo: "turno", inicio: hhmm(melhor.ini), fim: hhmm(melhor.fim), rotulo: "Meio período" };
        falta[melhor.d].bl.forEach(function (x) { if (x.t >= melhor.ini && x.t < melhor.fim && x.f) x.f--; });
      }
      DIAS.forEach(function (d) { if (!g[p.id][d]) g[p.id][d] = { tipo: "folga" }; });
    });
  }

  // Marca o almoço de 1 h de cada turno (almoço fora da jornada), escalonado para o balcão não esvaziar:
  // cada almoço vai para a hora, entre 1h30 depois da entrada e 1h30 antes da saída, com mais gente sobrando.
  // ids: de quem marcar (os outros mantêm o almoço que já têm e contam como ausentes nessa hora).
  function marcarAlmocos(s, g, ids) {
    if (!fora(s)) return;
    DIAS.forEach(function (d) {
      var f = s.funcionamento[d]; if (!f) return;
      var a = min(f.abre), dn = diaNec(s, d), n = {}, nf = {}, funcDe = {};
      var need = function (t) { return necessidadeBloco(dn, t).total; };
      s.equipe.forEach(function (p) { funcDe[p.id] = normFuncao(p.funcao); });
      var cs = ids.map(function (id) { return g[id] && g[id][d]; }).filter(function (c) { return c && c.tipo === "turno"; });
      var fDaCel = {};
      ids.forEach(function (id) { var c = g[id] && g[id][d]; if (c && c.tipo === "turno") fDaCel[cs.indexOf(c)] = funcDe[id] || ""; });
      cs.forEach(function (c) { delete c.almoco; });
      Object.keys(g).forEach(function (id) {
        var c = g[id][d]; if (!c || c.tipo !== "turno") return;
        var ps = cs.indexOf(c) >= 0 ? [faixaTurno(c, a)] : presencas(c, s, a), k = funcDe[id] || "";
        ps.forEach(function (x) { for (var t = a + Math.ceil((x[0] - a) / 30) * 30; t < x[1]; t += 30) { n[t] = (n[t] || 0) + 1; if (k) { nf[k] = nf[k] || {}; nf[k][t] = (nf[k][t] || 0) + 1; } } });
      });
      cs.map(function (c, i) { return { c: c, k: fDaCel[i] || "" }; }).sort(function (p, q) { return faixaTurno(p.c, a)[0] - faixaTurno(q.c, a)[0]; }).forEach(function (o) {
        var c = o.c, k = o.k, L = pausaMin(c, s);
        if (L < 60) return;
        // Horários na mesma grade de 30 min da cobertura, que começa na abertura.
        var x = faixaTurno(c, a), meio = a + Math.round((x[0] + (x[1] - x[0] - L) / 2 - a) / 30) * 30, melhor = null;
        for (var t = a + Math.ceil((x[0] + 90 - a) / 30) * 30; t + L <= x[1] - 90; t += 30) {
          var folga = Infinity;
          for (var u = t; u < t + L; u += 30) {
            folga = Math.min(folga, (n[u] || 0) - need(u));
            // Pico da função dela nessa meia hora: o almoço não pode deixar a função abaixo do pedido.
            var pf = k ? necessidadeBloco(dn, u).porFuncao[k] || 0 : 0;
            if (pf) folga = Math.min(folga, ((nf[k] || {})[u] || 0) - pf);
          }
          if (!melhor || folga > melhor.f || (folga === melhor.f && Math.abs(t - meio) < Math.abs(melhor.t - meio))) melhor = { t: t, f: folga };
        }
        var ini = melhor ? melhor.t : meio;
        c.almoco = hhmm(ini % 1440);
        for (var w = ini; w < ini + L; w += 30) { n[w] = (n[w] || 0) - 1; if (k && nf[k]) nf[k][w] = (nf[k][w] || 0) - 1; }
      });
    });
  }

  // Tempo integral não fica de reserva: horas iguais entre os colegas. O dia livre vira o turno que cai onde há
  // menos gente, sem ferir folga fixa, "não pode", 11 h de descanso nem o limite da semana. Se nada couber, fica
  // livre e o aviso "Horas diferentes" explica.
  function preencherReservas(s, v, g, integrais) {
    var dias = montarDias(s.funcionamento, regrasMotor(s, v));
    var gente = function (d, a, t) {
      var n = 0;
      Object.keys(g).forEach(function (id) { var c = g[id][d]; if (c && c.tipo === "turno" && presencas(c, s, a).some(function (y) { return y[0] <= t && t < y[1]; })) n++; });
      return n;
    };
    DIAS.forEach(function (d, i) {
      var dia = dias[d]; if (!dia || !dia.aberto) return;
      integrais.forEach(function (p) {
        var lin = g[p.id]; if (!lin || !lin[d] || lin[d].tipo !== "livre") return;
        if (p.folgaFixa === d || (p.naoPode || []).indexOf(d) >= 0) return;
        var h = 0; DIAS.forEach(function (x) { if (lin[x] && lin[x].tipo === "turno") h += trab(lin[x], s); });
        var base = jornadaPropria(p, v, s) ? turnosProprios(dia.abre, dia.fecha, Math.round(Number(p.horasDia) * 60), fora(s), imin(s)) : dia.turnos;
        var melhor = null;
        base.forEach(function (t, k) {
          var c = { tipo: "turno", inicio: hhmm(t.inicio % 1440), fim: hhmm(t.fim % 1440), rotulo: t.rotulo };
          if (h + trab(c, s) > limiteSemana(p, v, s) + 1e-9) return;
          if (descanso(lin[DIAS[i - 1]], c) < INTERJORNADA_MIN || descanso(c, lin[DIAS[i + 1]]) < INTERJORNADA_MIN) return;
          var fx = faixaTurno(c, dia.abre), soma = 0, n = 0;
          for (var b = fx[0]; b < fx[1]; b += 30) { soma += gente(d, dia.abre, b); n++; }
          var media = n ? soma / n : 0;
          if (!melhor || media < melhor.media - 1e-9 || (Math.abs(media - melhor.media) < 1e-9 && trab(c, s) > melhor.h)) melhor = { c: c, media: media, h: trab(c, s) };
        });
        // Nenhum turno do dia cabe nas 11 h de descanso (fechou ontem, abre amanhã): turno sob medida do mesmo
        // tamanho, que começa 11 h depois do turno de ontem ou termina 11 h antes do de amanhã.
        if (!melhor && !jornadaPropria(p, v, s) && base.length) {
          var maior = Math.max.apply(null, base.map(function (t) { return t.fim - t.inicio; }));
          var ant = lin[DIAS[i - 1]], prox = lin[DIAS[i + 1]], cands = [];
          if (ant && ant.tipo === "turno") { var fa = min(ant.fim); if (fa <= min(ant.inicio)) fa += 1440; var ini = Math.max(dia.abre, fa + INTERJORNADA_MIN - 1440); cands.push([ini, Math.min(dia.fecha, ini + maior)]); }
          if (prox && prox.tipo === "turno") { var ip = min(prox.inicio) + 1440, fim = Math.min(dia.fecha, ip - INTERJORNADA_MIN); cands.push([Math.max(dia.abre, fim - maior), fim]); }
          cands.forEach(function (x) {
            if (x[1] - x[0] < maior) return;
            var c = { tipo: "turno", inicio: hhmm(x[0] % 1440), fim: hhmm(x[1] % 1440), rotulo: "Meio" };
            if (melhor || h + trab(c, s) > limiteSemana(p, v, s) + 1e-9) return;
            if (descanso(lin[DIAS[i - 1]], c) < INTERJORNADA_MIN || descanso(c, lin[DIAS[i + 1]]) < INTERJORNADA_MIN) return;
            melhor = { c: c };
          });
        }
        if (!melhor) return;
        lin[d] = melhor.c;
        marcarAlmocos(s, g, [p.id]);
      });
    });
  }

  // Com o almoço fora da jornada, o motor (que não conhece o almoço) deixa buraco na hora em que a equipe almoça.
  // Quem está de reserva no dia e ainda tem turno e horas livres na semana entra no turno que mais cobre.
  function cobrirComReserva(s, v, g, integrais) {
    if (!fora(s)) return;
    var R = versaoEf(s, v), dias = montarDias(s.funcionamento, regrasMotor(s, v));
    var deficit = function (d) {
      var f = s.funcionamento[d], a = min(f.abre), b = min(f.fecha), dn = diaNec(s, d), out = [];
      if (b <= a) b += 1440;
      var ps = Object.keys(g).map(function (id) { return g[id][d]; }).filter(function (c) { return c && c.tipo === "turno"; }).map(function (c) { return presencas(c, s, a); });
      for (var t = a; t < b; t += 30) {
        var n = 0; ps.forEach(function (x) { if (x.some(function (y) { return y[0] <= t && t < y[1]; })) n++; });
        if (n < necessidadeBloco(dn, t).total) out.push(t);
      }
      return out;
    };
    for (var rodada = 0; rodada < 30; rodada++) {
      var melhor = null;
      DIAS.forEach(function (d, i) {
        var dia = dias[d]; if (!dia || !dia.aberto) return;
        var buraco = deficit(d); if (!buraco.length) return;
        integrais.forEach(function (p) {
          var lin = g[p.id]; if (!lin || !lin[d] || lin[d].tipo !== "livre") return;
          if (p.folgaFixa === d || (p.naoPode || []).indexOf(d) >= 0) return;
          var nT = 0, h = 0; DIAS.forEach(function (x) { if (lin[x] && lin[x].tipo === "turno") { nT++; h += trab(lin[x], s); } });
          // Também pode trocar um turno de outro dia que esteja sobrando (sem abrir buraco lá): resolve quem já
          // tem 5 turnos e quem não descansaria 11 h por causa do dia vizinho.
          var trocas = (nT < 5 ? [null] : []).concat(DIAS.filter(function (x) {
            if (x === d || !lin[x] || lin[x].tipo !== "turno") return false;
            var antes = deficit(x).length, c0 = lin[x]; lin[x] = { tipo: "livre" };
            var ok = deficit(x).length === antes; lin[x] = c0; return ok;
          }));
          trocas.forEach(function (x) {
            var c0 = x ? lin[x] : null;
            if (x) lin[x] = { tipo: "livre" };
            // Turnos do motor e um sob medida que começa no primeiro horário descoberto (cobre os almoços
            // sem precisar abrir a loja).
            // Quem tem jornada própria só recebe turnos do tamanho dela.
            var base = jornadaPropria(p, v, s) ? turnosProprios(dia.abre, dia.fecha, Math.round(Number(p.horasDia) * 60), fora(s), imin(s)) : dia.turnos;
            var maior = Math.max.apply(null, base.map(function (t) { return t.fim - t.inicio; }));
            var cands = base.concat([{ inicio: buraco[0], fim: Math.min(dia.fecha, buraco[0] + maior), rotulo: "Meio" }]);
            cands.forEach(function (t) {
              var c = { tipo: "turno", inicio: hhmm(t.inicio % 1440), fim: hhmm(t.fim % 1440), rotulo: t.rotulo };
              if (h - (c0 ? trab(c0, s) : 0) + trab(c, s) > limiteSemana(p, v, s) + 1e-9) return;
              if (descanso(lin[DIAS[i - 1]], c) < INTERJORNADA_MIN || descanso(c, lin[DIAS[i + 1]]) < INTERJORNADA_MIN) return;
              var fx = faixaTurno(c, dia.abre), ganho = buraco.filter(function (b) { return fx[0] <= b && b < fx[1]; }).length;
              if (ganho && (!melhor || ganho > melhor.ganho)) melhor = { ganho: ganho, id: p.id, d: d, c: c, x: x };
            });
            if (x) lin[x] = c0;
          });
        });
      });
      if (!melhor) return;
      if (melhor.x) g[melhor.id][melhor.x] = { tipo: "livre" };
      g[melhor.id][melhor.d] = melhor.c;
      marcarAlmocos(s, g, [melhor.id]);
    }
  }

  // Descanso entre o fim de um turno e o início do turno do dia seguinte (minutos).
  function descanso(c1, c2) {
    if (!c1 || !c2 || c1.tipo !== "turno" || c2.tipo !== "turno") return Infinity;
    var fim = min(c1.fim); if (fim <= min(c1.inicio)) fim += 1440;
    return min(c2.inicio) + 1440 - fim;
  }

  // Nota da grade: menos violações é melhor; com o mesmo número, violação mais adiante na semana
  // é melhor (permite empurrar o problema em cadeia até o domingo, onde não há dia seguinte).
  function notaDescanso(g, ids) {
    var total = 0, primeira = DIAS.length;
    for (var i = 0; i < DIAS.length - 1; i++) {
      ids.forEach(function (id) {
        if (descanso(g[id][DIAS[i]], g[id][DIAS[i + 1]]) < INTERJORNADA_MIN) { total++; primeira = Math.min(primeira, i); }
      });
    }
    return total * 100 - primeira;
  }

  // O motor pode pôr quem fecha num dia para abrir no outro (19h → 5h30 = 10,5 h).
  // Busca exata: em cada dia mantém os mesmos turnos (cobertura igual) e só muda quem pega qual,
  // tentando primeiro a atribuição original. Memoriza becos sem saída; se estourar o limite,
  // cai no ajuste guloso.
  function repararDescanso(g, ids) {
    if (notaDescanso(g, ids) <= -DIAS.length) return;
    var dias = DIAS.map(function (d) {
      var quem = ids.filter(function (id) { return g[id][d] && g[id][d].tipo === "turno"; });
      var tipos = {}, ordem = [];
      quem.forEach(function (id) {
        var c = g[id][d], k = c.inicio + "-" + c.fim;
        if (!tipos[k]) { tipos[k] = { cell: c, n: 0 }; ordem.push(k); }
        tipos[k].n++;
      });
      return { d: d, quem: quem, tipos: tipos, ordem: ordem };
    });
    var falhou = {}, nos = 0, LIMITE = 200000;

    function dfs(i, prev) {
      if (i === DIAS.length) return [];
      if (++nos > LIMITE) return null;
      var D = dias[i];
      var chave = i + "|" + D.quem.map(function (id) { return prev[id] ? prev[id].inicio + prev[id].fim : ""; }).join(",");
      if (falhou[chave]) return null;
      var atual = {}, resto = {}, achou = null;
      D.ordem.forEach(function (k) { resto[k] = D.tipos[k].n; });
      (function atribui(j) {
        if (achou || nos > LIMITE) return;
        if (j === D.quem.length) {
          var r = dfs(i + 1, atual);
          if (r) achou = [clone(atual)].concat(r);
          return;
        }
        var id = D.quem[j], o = g[id][D.d], ko = o.inicio + "-" + o.fim;
        var ks = [ko].concat(D.ordem.filter(function (k) { return k !== ko; }));
        for (var x = 0; x < ks.length && !achou; x++) {
          var k = ks[x];
          if (!resto[k] || descanso(prev[id], D.tipos[k].cell) < INTERJORNADA_MIN) continue;
          resto[k]--; atual[id] = D.tipos[k].cell;
          atribui(j + 1);
          resto[k]++; delete atual[id];
        }
      })(0);
      if (!achou) falhou[chave] = true;
      return achou;
    }

    var sol = dfs(0, {});
    if (sol) {
      sol.forEach(function (a, i) { Object.keys(a).forEach(function (id) { g[id][DIAS[i]] = clone(a[id]); }); });
      return;
    }
    repararGuloso(g, ids);
  }

  // 1) Dia a dia, mantém os turnos do dia e redistribui quem pega qual: os turnos mais tarde vão
  //    primeiro para quem não pode entrar cedo (fechou ontem) e, no empate, para quem folga antes
  //    (fechar compromete o dia seguinte). 2) Ajuste fino com trocas enquanto a nota melhorar.
  function repararGuloso(g, ids) {
    DIAS.forEach(function (d, i) {
      var quem = ids.filter(function (id) { return g[id][d] && g[id][d].tipo === "turno"; });
      var turnos = quem.map(function (id) { return g[id][d]; })
        .sort(function (a, b) { return min(b.inicio) - min(a.inicio); });
      function cedo(id) { // primeira hora em que pode entrar (minutos do dia), pelo turno de ontem
        var ont = i > 0 ? g[id][DIAS[i - 1]] : null;
        if (!ont || ont.tipo !== "turno") return -Infinity;
        var fim = min(ont.fim); if (fim <= min(ont.inicio)) fim += 1440;
        return fim + INTERJORNADA_MIN - 1440;
      }
      function sequencia(id) { var n = 0; for (var j = i + 1; j < DIAS.length && g[id][DIAS[j]] && g[id][DIAS[j]].tipo === "turno"; j++) n++; return n; }
      var livres = quem.slice(), novo = {};
      turnos.forEach(function (t) {
        var podem = livres.filter(function (id) { return min(t.inicio) >= cedo(id); });
        var lista = podem.length ? podem : livres;
        lista.sort(function (a, b) { return (cedo(b) - cedo(a)) || (sequencia(a) - sequencia(b)); });
        var id = lista[0];
        novo[id] = t;
        livres.splice(livres.indexOf(id), 1);
      });
      quem.forEach(function (id) { g[id][d] = novo[id]; });
    });

    var nota = notaDescanso(g, ids);
    while (nota > 0 - DIAS.length) {
      var melhor = null;
      DIAS.forEach(function (dia) {
        ids.forEach(function (a, ia) {
          ids.forEach(function (b, ib) {
            if (ib <= ia) return;
            var ca = g[a][dia], cb = g[b][dia];
            if (!ca || !cb || ca.tipo !== "turno" || cb.tipo !== "turno" || (ca.inicio === cb.inicio && ca.fim === cb.fim)) return;
            g[a][dia] = cb; g[b][dia] = ca;
            var n = notaDescanso(g, ids);
            if (n < nota && (!melhor || n < melhor.n)) melhor = { n: n, dia: dia, a: a, b: b };
            g[a][dia] = ca; g[b][dia] = cb;
          });
        });
      });
      if (!melhor) break;
      var t = g[melhor.a][melhor.dia]; g[melhor.a][melhor.dia] = g[melhor.b][melhor.dia]; g[melhor.b][melhor.dia] = t;
      nota = melhor.n;
    }
  }

  function gerarTudo(s) {
    s.escalas = {};
    Object.keys(VERSOES).forEach(function (v) {
      s.escalas[v] = {};
      SEMANAS.forEach(function (sem) { s.escalas[v][sem] = gerar(s, v, sem); });
      repararVirada(s, v);
      repararPicos(s, v);
      equalizarCiclo(s, v);
      apararParaIgualar(s, v);
    });
  }

  // Pico de função descoberto: troca os turnos de um dia entre alguém da função e alguém de outra função
  // (mesma classe de jornada, mesmas horas). O dia fica com os mesmos turnos, então a cobertura total não muda;
  // a troca só vale se o pico melhora sem piorar descanso, lei nem cobertura.
  function repararPicos(s, v) {
    if (!(s.picos || []).some(function (pc) { return pc.funcao && pc.dias.length; })) return;
    var E = s.escalas[v];
    var integ = s.equipe.filter(function (p) { return !parcial(p, v, s); });
    var cls = {}, fun = {};
    integ.forEach(function (p) { cls[p.id] = classeTurno(p, v, s); fun[p.id] = normFuncao(p.funcao); });
    function vizinho(w, d, passo) {
      var i = DIAS.indexOf(d) + passo, k = SEMANAS.indexOf(w);
      if (i < 0) return [SEMANAS[(k + SEMANAS.length - 1) % SEMANAS.length], DIAS[DIAS.length - 1]];
      if (i >= DIAS.length) return [SEMANAS[(k + 1) % SEMANAS.length], DIAS[0]];
      return [w, DIAS[i]];
    }
    function descansoOk(w, id, d) {
      var c = celula(s, v, w, id, d), a = vizinho(w, d, -1), b = vizinho(w, d, 1);
      return descanso(celula(s, v, a[0], id, a[1]), c) >= INTERJORNADA_MIN && descanso(c, celula(s, v, b[0], id, b[1])) >= INTERJORNADA_MIN;
    }
    SEMANAS.forEach(function (w) {
      var g = E[w]; if (!g) return;
      for (var volta = 0; volta < 40; volta++) {
        var calc = calcular(s, v, w);
        if (!calc.picos.length) return;
        var base = { pico: horasPico(calc), falta: calc.falta, erros: calc.erros.length }, feito = false;
        calc.picos.some(function (x) {
          var k = normFuncao(x.funcao), d = x.d;
          var trabalha = integ.filter(function (p) { var c = g[p.id] && g[p.id][d]; return c && c.tipo === "turno"; }).map(function (p) { return p.id; });
          // Troca o dia do pico sozinho ou junto com o dia antes ou depois (para manter as 11 h de descanso).
          var i = DIAS.indexOf(d), blocos = [[d]];
          if (i > 0) blocos.push([DIAS[i - 1], d]);
          if (i < DIAS.length - 1) blocos.push([d, DIAS[i + 1]]);
          var serve = function (a, b, dd) {
            var ca = g[a][dd], cb = g[b][dd];
            return ca && cb && ca.tipo === "turno" && cb.tipo === "turno" && Math.abs(trab(ca, s) - trab(cb, s)) < 1e-9;
          };
          return trabalha.filter(function (a) { return fun[a] === k; }).some(function (a) {
            return trabalha.some(function (b) {
              if (fun[b] === k || cls[b] !== cls[a]) return false;
              return blocos.some(function (ds) {
                if (!ds.every(function (dd) { return serve(a, b, dd); })) return false;
                if (ds.every(function (dd) { return g[a][dd].inicio === g[b][dd].inicio && g[a][dd].fim === g[b][dd].fim; })) return false;
                var antes = [clone(g[a]), clone(g[b])];
                ds.forEach(function (dd) { var t = g[a][dd]; g[a][dd] = g[b][dd]; g[b][dd] = t; });
                marcarAlmocos(s, g, [a, b]);
                var c2 = calcular(s, v, w);
                if (ds.every(function (dd) { return descansoOk(w, a, dd) && descansoOk(w, b, dd); }) && horasPico(c2) < base.pico - 0.01 && c2.falta <= base.falta + 0.01 && c2.erros.length <= base.erros) return (feito = true);
                g[a] = antes[0]; g[b] = antes[1];
                return false;
              });
            });
          });
        });
        // Sem troca: alguém da função que está de reserva no dia e tem horas sobrando na semana pega um turno do dia.
        if (!feito) calc.picos.some(function (x) {
          var k = normFuncao(x.funcao), d = x.d;
          return integ.filter(function (p) { return fun[p.id] === k && g[p.id] && g[p.id][d] && g[p.id][d].tipo === "livre"; }).some(function (p) {
            var horasSem = DIAS.reduce(function (t, dd) { var c = g[p.id][dd]; return t + (c && c.tipo === "turno" ? trab(c, s) : 0); }, 0);
            var vistos = {};
            return integ.filter(function (q) { var c = g[q.id] && g[q.id][d]; return cls[q.id] === cls[p.id] && c && c.tipo === "turno"; }).some(function (q) {
              var t = g[q.id][d], kk = t.inicio + "-" + t.fim;
              if (vistos[kk] || horasSem + trab(t, s) > limiteSemana(p, v, s) + 1e-9) return false;
              vistos[kk] = 1;
              var antes = clone(g[p.id]);
              g[p.id][d] = { tipo: "turno", inicio: t.inicio, fim: t.fim, rotulo: t.rotulo };
              marcarAlmocos(s, g, [p.id]);
              var c2 = calcular(s, v, w);
              if (descansoOk(w, p.id, d) && horasPico(c2) < base.pico - 0.01 && c2.falta <= base.falta + 0.01 && c2.erros.length <= base.erros) return (feito = true);
              g[p.id] = antes;
              return false;
            });
          });
        });
        if (!feito) return;
      }
    });
  }

  // A semana anterior no rodízio (A e B se alternam: antes da A vem a B, antes da B vem a A).
  function semanaAntes(sem) { return SEMANAS[(SEMANAS.indexOf(sem) + SEMANAS.length - 1) % SEMANAS.length]; }

  // Problemas de uma pessoa no ciclo A, B, A…: dias seguidos além de 6, descanso < 11 h (inclusive na virada),
  // horas acima do limite, nenhum domingo de folga e turno em dia que ela não pode.
  function notaCiclo(s, v, p, ids) {
    var id = p.id, n = 0, seq = [], lim = limiteSemana(p, v, s);
    var proib = (p.naoPode || []).concat(p.folgaFixa ? [p.folgaFixa] : []).map(function (d) { return String(d).toLowerCase().slice(0, 3); });
    SEMANAS.forEach(function (w) {
      var h = 0;
      DIAS.forEach(function (d) {
        var c = celula(s, v, w, id, d);
        seq.push(c);
        if (c.tipo === "turno") { h += trab(c, s); if (proib.indexOf(d) >= 0) n += 100; }
      });
      if (h > lim + 1e-9) n += 10;
    });
    if (s.funcionamento.dom && SEMANAS.every(function (w) { return celula(s, v, w, id, "dom").tipo === "turno"; })) n += domQuinzenal(s, p) ? 100 : 10;
    (p.naoFolgaCom || []).forEach(function (q) {
      if (ids.indexOf(q) < 0) return;
      SEMANAS.forEach(function (w) {
        DIAS.forEach(function (d) { if (s.funcionamento[d] && celula(s, v, w, id, d).tipo === "folga" && celula(s, v, w, q, d).tipo === "folga") n += 10; });
      });
    });
    var L = seq.length, ini = -1;
    for (var i = 0; i < L; i++) if (seq[i].tipo !== "turno") { ini = i; break; }
    if (ini < 0) return n + 1000;
    for (var k = 1, run = 0; k <= L; k++) {
      var c = seq[(ini + k) % L];
      if (c.tipo === "turno") { run++; if (run > 6) n += 10; } else run = 0;
      if (descanso(c, seq[(ini + k + 1) % L]) < INTERJORNADA_MIN) n += 10;
    }
    return n;
  }

  // O motor monta A e B separadas. Na virada (domingo de uma, segunda da outra) alguém pode ficar mais de
  // 6 dias seguidos sem folga, ou sem as 11 h de descanso. Troca entre duas pessoas os turnos de 1 ou 2 dias
  // da mesma semana (o dia continua com os mesmos turnos, a cobertura não muda) enquanto os problemas diminuírem.
  function repararVirada(s, v) {
    var E = s.escalas[v];
    if (!SEMANAS.every(function (w) { return E[w]; })) return;
    var ids = s.equipe.filter(function (p) { return !parcial(p, v, s) && SEMANAS.every(function (w) { return E[w][p.id]; }); }).map(function (p) { return p.id; });
    var pessoa = {};
    s.equipe.forEach(function (p) { pessoa[p.id] = p; });
    var turno = function (w, id, d) { return celula(s, v, w, id, d).tipo === "turno"; };

    var nota = function (id) { return notaCiclo(s, v, pessoa[id], ids); };

    var notas = {};
    ids.forEach(function (id) { notas[id] = nota(id); });
    for (var volta = 0; volta < 100; volta++) {
      if (!ids.some(function (id) { return notas[id] > 0; })) return;
      var melhor = null;
      SEMANAS.forEach(function (w) {
        // Trocas possíveis: 1 dia em que as duas trabalham em horários diferentes, ou 2 dias em que uma
        // trabalha e a outra folga (as duas mantêm o mesmo número de folgas na semana).
        var opcoes = [];
        DIAS.forEach(function (d, i) {
          opcoes.push([d]);
          for (var j = i + 1; j < DIAS.length; j++) opcoes.push([d, DIAS[j]]);
        });
        ids.forEach(function (a, ia) {
          ids.forEach(function (b, ib) {
            if (ib <= ia || notas[a] + notas[b] === 0 || classeTurno(pessoa[a], v, s) !== classeTurno(pessoa[b], v, s)) return;
            opcoes.forEach(function (ds) {
              if (ds.length === 1) {
                var ca = E[w][a][ds[0]], cb = E[w][b][ds[0]];
                if (!turno(w, a, ds[0]) || !turno(w, b, ds[0]) || (ca.inicio === cb.inicio && ca.fim === cb.fim)) return;
              } else {
                var x = turno(w, a, ds[0]), y = turno(w, a, ds[1]);
                if (x === y || turno(w, b, ds[0]) === x || turno(w, b, ds[1]) === y) return;
              }
              var troca = function () { ds.forEach(function (d) { var t = E[w][a][d]; E[w][a][d] = E[w][b][d]; E[w][b][d] = t; }); };
              troca();
              var na = nota(a), nb = nota(b), ganho = notas[a] + notas[b] - na - nb;
              troca();
              if (ganho > 0 && (!melhor || ganho > melhor.ganho)) melhor = { ganho: ganho, w: w, a: a, b: b, ds: ds, na: na, nb: nb };
            });
          });
        });
      });
      if (!melhor) return;
      melhor.ds.forEach(function (d) { var t = E[melhor.w][melhor.a][d]; E[melhor.w][melhor.a][d] = E[melhor.w][melhor.b][d]; E[melhor.w][melhor.b][d] = t; });
      notas[melhor.a] = melhor.na; notas[melhor.b] = melhor.nb;
    }
  }

  // Somas das semanas A e B que os reparos não podem piorar: horas de pico descobertas, pontos fora da lei, horas sem cobertura.
  function estadoCiclo(s, v) {
    var o = { pico: 0, erros: 0, falta: 0 };
    SEMANAS.forEach(function (w) { var c = calcular(s, v, w); o.pico += horasPico(c); o.erros += c.erros.length; o.falta += c.falta; });
    return o;
  }

  // Quem é tempo integral sem restrição que explique menos horas (dia que não pode, folga fixa, dia de reserva).
  function semRestricao(s, v, p) {
    return integralCheio(p, v, s) && !(p.naoPode || []).some(function (d) { return s.funcionamento[d]; }) && !(p.folgaFixa && s.funcionamento[p.folgaFixa]) &&
      !SEMANAS.some(function (w) { return DIAS.some(function (d) { return s.funcionamento[d] && celula(s, v, w, p.id, d).tipo === "livre"; }); });
  }

  // Quando a conta do dia curto não fecha (ex.: 6 domingos curtos para 8 pessoas), quem ficou com mais horas no
  // ciclo A+B tem os turnos aparados até o total do colega com menos: entra mais tarde ou sai mais cedo, de 6 em
  // 6 minutos (o resto, menor, no fim), espalhado pelos turnos das duas semanas, e só onde os outros já cobrem o horário (pessoas, picos e
  // funções). O intervalo continua o mesmo; se não der para aparar tudo sem abrir buraco, o aviso explica.
  function apararParaIgualar(s, v) {
    var E = s.escalas[v];
    if (!SEMANAS.every(function (w) { return E[w]; })) return;
    var ids = s.equipe.filter(function (p) { return !parcial(p, v, s) && SEMANAS.every(function (w) { return E[w][p.id]; }); }).map(function (p) { return p.id; });
    var G = s.equipe.filter(function (p) { return ids.indexOf(p.id) >= 0 && semRestricao(s, v, p); });
    if (G.length < 2) return;
    var total = function (id) { return SEMANAS.reduce(function (t, w) { return t + DIAS.reduce(function (u, d) { var c = celula(s, v, w, id, d); return u + (c.tipo === "turno" ? trab(c, s) : 0); }, 0); }, 0); };
    var T = Math.min.apply(null, G.map(function (p) { return total(p.id); }));
    var funcDe = {};
    s.equipe.forEach(function (p) { funcDe[p.id] = normFuncao(p.funcao); });
    var base = estadoCiclo(s, v);
    G.forEach(function (p) {
      var M = Math.round((total(p.id) - T) * 60);
      if (M < 1) return;
      var guarda = SEMANAS.map(function (w) { return clone(E[w][p.id]); }), nota0 = notaCiclo(s, v, p, ids);
      var turnos = [];
      SEMANAS.forEach(function (w) { DIAS.forEach(function (d) { var c = E[w][p.id][d]; if (c && c.tipo === "turno" && s.funcionamento[d]) turnos.push({ w: w, d: d, corte: 0 }); }); });
      // Corta 6 min de um lado do turno, se quem fica cobre cada meia hora tocada (folga = sobra mínima nesses blocos).
      var cortar = function (t, lado, passo) {
        var g = E[t.w], c = g[p.id][t.d], a = min(s.funcionamento[t.d].abre), x = faixaTurno(c, a), L = pausaMin(c, s);
        var ni = lado === "ini" ? x[0] + passo : x[0], nf = lado === "fim" ? x[1] - passo : x[1];
        var c2 = clone(c); c2.inicio = hhmm(ni % 1440); c2.fim = hhmm(nf % 1440); c2.aparado = true;
        if (pausaMin(c2, s) !== L) return null;
        if (L >= 60) {
          var al = almocoIni(c, s, x[0], x[1]);
          if (al < ni + 60 || al + L > nf - 60) return null;
          c2.almoco = hhmm(al % 1440);
        }
        var r0 = lado === "ini" ? x[0] : nf, r1 = lado === "ini" ? ni : x[1], dn = diaNec(s, t.d), folga = Infinity;
        for (var b = a + Math.floor((r0 - a) / 30) * 30; b < r1; b += 30) {
          var nb = necessidadeBloco(dn, b), outros = 0, porF = {};
          Object.keys(g).forEach(function (id) {
            var cq = id === p.id ? null : g[id][t.d];
            if (!cq || cq.tipo !== "turno" || !presencas(cq, s, a).some(function (y) { return y[0] <= b && b < y[1]; })) return;
            outros++;
            if (funcDe[id]) porF[funcDe[id]] = (porF[funcDe[id]] || 0) + 1;
          });
          folga = Math.min(folga, outros - nb.total);
          Object.keys(nb.porFuncao).forEach(function (k) { folga = Math.min(folga, (porF[k] || 0) - nb.porFuncao[k]); });
        }
        return folga < 0 ? null : { c: c2, folga: folga };
      };
      while (M >= 1) {
        var passo = Math.min(6, M);
        // Primeiro o turno menos aparado (corte espalhado); no turno, o lado com mais gente sobrando (a hora da troca).
        var feito = turnos.slice().sort(function (x, y) { return x.corte - y.corte; }).some(function (t) {
          var op = ["fim", "ini"].map(function (l) { return cortar(t, l, passo); }).filter(Boolean).sort(function (x, y) { return y.folga - x.folga; })[0];
          if (!op) return false;
          E[t.w][p.id][t.d] = op.c; t.corte += passo; M -= passo;
          return true;
        });
        if (!feito) break;
      }
      var e2 = estadoCiclo(s, v);
      if (notaCiclo(s, v, p, ids) > nota0 || e2.erros > base.erros || e2.pico > base.pico + 0.01 || e2.falta > base.falta + 0.01) {
        SEMANAS.forEach(function (w, k) { E[w][p.id] = guarda[k]; });
        return;
      }
      base = e2;
    });
  }

  // Horas iguais no ciclo A+B: quem trabalha o dia curto (domingo de 6,5 h, sábado de 4 h…) faz menos horas
  // nessa semana. O motor monta A e B separadas e pode dar o dia curto sempre às mesmas pessoas. Troca entre duas
  // pessoas de tempo integral os turnos de 1 ou 2 dias da mesma semana (o dia continua com os mesmos turnos, a
  // cobertura não muda) enquanto a soma A+B ficar mais parecida, sem piorar lei, folga fixa, "não pode", par que
  // não folga junto, domingo da mulher, picos nem cobertura. O que a conta não fecha (ex.: 6 domingos curtos para
  // 8 pessoas) fica no aviso "Horas diferentes".
  function equalizarCiclo(s, v) {
    var E = s.escalas[v];
    if (!SEMANAS.every(function (w) { return E[w]; })) return;
    var ids = s.equipe.filter(function (p) { return !parcial(p, v, s) && SEMANAS.every(function (w) { return E[w][p.id]; }); }).map(function (p) { return p.id; });
    var integ = s.equipe.filter(function (p) { return ids.indexOf(p.id) >= 0 && !jornadaPropria(p, v, s); });
    if (integ.length < 2) return;
    var horasDe = function (w, id, ds) { return (ds || DIAS).reduce(function (t, d) { var c = celula(s, v, w, id, d); return t + (c.tipo === "turno" ? trab(c, s) : 0); }, 0); };
    var tot = {}, notas = {};
    integ.forEach(function (p) { tot[p.id] = horasDe("A", p.id) + horasDe("B", p.id); notas[p.id] = notaCiclo(s, v, p, ids); });
    var espalho = function () { var h = integ.map(function (p) { return tot[p.id]; }); return Math.max.apply(null, h) - Math.min.apply(null, h); };
    if (espalho() < 0.01) return;
    var estado = function () { return estadoCiclo(s, v); };
    var base = estado(), dias = montarDias(s.funcionamento, regrasMotor(s, v));
    // Reserva que sobrou porque nenhum turno do dia dá 11 h de descanso com o dia vizinho: troca o turno do vizinho
    // com o de um colega (mesmas horas, o dia continua com os mesmos turnos) e põe a pessoa no dia livre.
    SEMANAS.forEach(function (w) {
      var g = E[w];
      integ.forEach(function (p) {
        DIAS.forEach(function (d, i) {
          var dia = dias[d], lin = g[p.id];
          if (!dia || !dia.aberto || !lin[d] || lin[d].tipo !== "livre" || p.folgaFixa === d || (p.naoPode || []).indexOf(d) >= 0) return;
          var h = horasDe(w, p.id);
          var viz = [DIAS[i - 1], DIAS[i + 1]].filter(function (x) { return x && lin[x] && lin[x].tipo === "turno"; });
          dia.turnos.some(function (t) {
            var c = { tipo: "turno", inicio: hhmm(t.inicio % 1440), fim: hhmm(t.fim % 1440), rotulo: t.rotulo };
            if (h + trab(c, s) > limiteSemana(p, v, s) + 1e-9) return false;
            var ruins = viz.filter(function (x) { return DIAS.indexOf(x) < i ? descanso(lin[x], c) < INTERJORNADA_MIN : descanso(c, lin[x]) < INTERJORNADA_MIN; });
            if (ruins.length !== 1) return false;
            var x = ruins[0], antes = DIAS.indexOf(x) < i;
            return integ.some(function (q) {
              if (q.id === p.id) return false;
              var cq = g[q.id][x], cp = lin[x];
              if (!cq || cq.tipo !== "turno" || Math.abs(trab(cq, s) - trab(cp, s)) > 1e-9 || (cq.inicio === cp.inicio && cq.fim === cp.fim)) return false;
              if (antes ? descanso(cq, c) < INTERJORNADA_MIN : descanso(c, cq) < INTERJORNADA_MIN) return false;
              var guarda = [clone(lin), clone(g[q.id])], np = notaCiclo(s, v, p, ids), nq = notaCiclo(s, v, q, ids);
              g[q.id][x] = cp; lin[x] = cq; lin[d] = c;
              marcarAlmocos(s, g, [p.id, q.id]);
              var e2 = estado();
              if (notaCiclo(s, v, p, ids) <= np && notaCiclo(s, v, q, ids) <= nq && e2.erros <= base.erros && e2.pico <= base.pico + 0.01 && e2.falta <= base.falta + 0.01) {
                notas[p.id] = notaCiclo(s, v, p, ids); notas[q.id] = notaCiclo(s, v, q, ids); tot[p.id] += trab(c, s); base = e2;
                return true;
              }
              g[p.id] = guarda[0]; g[q.id] = guarda[1]; lin = g[p.id];
              return false;
            });
          });
        });
      });
    });
    var opcoes = [];
    DIAS.forEach(function (d, i) {
      if (!s.funcionamento[d]) return;
      opcoes.push([d]);
      for (var j = i + 1; j < DIAS.length; j++) if (s.funcionamento[DIAS[j]]) opcoes.push([d, DIAS[j]]);
    });
    var turno = function (w, id, d) { return celula(s, v, w, id, d).tipo === "turno"; };
    for (var volta = 0; volta < 80 && espalho() >= 0.01; volta++) {
      var cands = [];
      SEMANAS.forEach(function (w) {
        integ.forEach(function (a) {
          integ.forEach(function (b) {
            if (tot[a.id] <= tot[b.id] + 0.01) return;
            opcoes.forEach(function (ds) {
              if (ds.length === 1) { if (!turno(w, a.id, ds[0]) || !turno(w, b.id, ds[0])) return; }
              else {
                var x = turno(w, a.id, ds[0]), y = turno(w, a.id, ds[1]);
                if (x === y || turno(w, b.id, ds[0]) === x || turno(w, b.id, ds[1]) === y) return;
              }
              // a perde horas, b ganha o mesmo tanto; vale se as duas somas ficam mais perto.
              var da = horasDe(w, b.id, ds) - horasDe(w, a.id, ds);
              if (da > -0.01 || tot[b.id] - da > tot[a.id] + 0.01) return;
              cands.push({ ganho: -da, w: w, a: a, b: b, ds: ds, da: da });
            });
          });
        });
      });
      // Primeiro a troca que fecha mais diferença sem passar do meio.
      cands.sort(function (p, q) { return Math.abs(tot[q.a.id] - tot[q.b.id]) - Math.abs(tot[p.a.id] - tot[p.b.id]) || q.ganho - p.ganho; });
      var feito = cands.slice(0, 400).some(function (o) {
        var g = E[o.w];
        var troca = function () { o.ds.forEach(function (d) { var t = g[o.a.id][d]; g[o.a.id][d] = g[o.b.id][d]; g[o.b.id][d] = t; }); };
        troca();
        var na = notaCiclo(s, v, o.a, ids), nb = notaCiclo(s, v, o.b, ids);
        if (na <= notas[o.a.id] && nb <= notas[o.b.id]) {
          var e2 = estado();
          if (e2.erros <= base.erros && e2.pico <= base.pico + 0.01 && e2.falta <= base.falta + 0.01) {
            notas[o.a.id] = na; notas[o.b.id] = nb; tot[o.a.id] += o.da; tot[o.b.id] -= o.da; base = e2;
            return true;
          }
        }
        troca();
        return false;
      });
      if (!feito) return;
    }
  }

  function celula(s, v, sem, id, d) {
    var f = s.funcionamento[d];
    if (!f) return { tipo: "fechado" };
    var g = s.escalas[v][sem][id];
    var c = g && g[d];
    if (!c || c.tipo === "fechado") return { tipo: "livre" };
    return c;
  }

  // Cobertura em blocos de 30 min, horas por pessoa e alertas legais.
  function calcular(s, v, sem) {
    var R = versaoEf(s, v);
    var res = { dias: {}, pessoas: [], falta: 0, sobra: 0, erros: [], avisos: [], trabalhandoNoDia: {}, picos: [] };
    var nomeDe = {}; (s.funcoes || []).forEach(function (f) { nomeDe[normFuncao(f.nome)] = f.nome; });
    DIAS.forEach(function (d) {
      var f = s.funcionamento[d];
      if (!f) { res.dias[d] = { aberto: false }; return; }
      var a = min(f.abre), b = min(f.fecha); if (b <= a) b += 1440;
      var need = Math.max(1, Number(f.pessoas) || 1), dn = diaNec(s, d);
      var quem = s.equipe.map(function (p) { return { f: normFuncao(p.funcao), c: celula(s, v, sem, p.id, d) }; }).filter(function (x) { return x.c.tipo === "turno"; })
        .map(function (x) { return { f: x.f, ps: presencas(x.c, s, a) }; });
      var turnos = quem.map(function (x) { return x.ps; });
      var blocos = [], falta = 0, sobra = 0, porF = {};
      for (var t = a; t < b; t += 30) {
        var n = 0; turnos.forEach(function (ps) { if (ps.some(function (x) { return x[0] <= t && t < x[1]; })) n++; });
        var nb = necessidadeBloco(dn, t);
        blocos.push({ t: t, n: n, need: nb.total });
        falta += Math.max(0, nb.total - n) * 0.5; sobra += Math.max(0, n - nb.total) * 0.5;
        // Pico por função: quem dessa função está no balcão nessa meia hora.
        Object.keys(nb.porFuncao).forEach(function (k) {
          var tem = quem.filter(function (x) { return x.f === k && x.ps.some(function (y) { return y[0] <= t && t < y[1]; }); }).length;
          var def = Math.max(0, nb.porFuncao[k] - tem), cur = porF[k];
          if (def > 0 && cur && cur.def === def && cur.fim === t) cur.fim = t + 30;
          else if (def > 0) { porF[k] = { d: d, funcao: nomeDe[k] || k, def: def, ini: t, fim: t + 30 }; res.picos.push(porF[k]); }
          else porF[k] = null;
        });
      }
      var faixas = [], cur = null;
      blocos.forEach(function (bl) {
        var def = Math.max(0, bl.need - bl.n);
        if (def > 0) {
          if (cur && cur.def === def && cur.fim === bl.t) cur.fim = bl.t + 30;
          else { cur = { def: def, ini: bl.t, fim: bl.t + 30 }; faixas.push(cur); }
        } else cur = null;
      });
      res.dias[d] = { aberto: true, abre: a, fecha: b, need: need, blocos: blocos, falta: falta, sobra: sobra, faixas: faixas };
      res.trabalhandoNoDia[d] = turnos.length;
      res.falta += falta; res.sobra += sobra;
    });

    s.equipe.forEach(function (p, idx) {
      var nome = p.nome || "Pessoa " + (idx + 1);
      var h = 0, folgas = 0, erros = {};
      DIAS.forEach(function (d, i) {
        var c = celula(s, v, sem, p.id, d);
        if (c.tipo !== "turno") { folgas++; return; }
        var du = trab(c, s); h += du;
        if (du > R.jornadaDiariaMax + 2 + 1e-9) { erros[d] = 1; res.erros.push(nome + " faz " + horas(du) + " " + prep(d) + ": passa do máximo de " + horas(R.jornadaDiariaMax + 2) + " por dia (jornada + 2 h extras)" + lei("he") + "."); }
        else if (jornadaPropria(p, v, s) && du > Number(p.horasDia) + 1e-9) res.avisos.push(nome + " faz " + horas(du) + " " + prep(d) + ": acima da jornada própria de " + horas(Number(p.horasDia)) + " por dia.");
        else if (du > R.jornadaDiariaMax + 1e-9) res.avisos.push(nome + " faz " + horas(du) + " " + prep(d) + ": " + horas(du - R.jornadaDiariaMax) + " de hora extra, paga com adicional" + lei("he") + ".");
        var prox = DIAS[i + 1];
        if (prox) {
          var c2 = celula(s, v, sem, p.id, prox);
          if (c2.tipo === "turno") {
            var fim = min(c.fim); if (fim <= min(c.inicio)) fim += 1440;
            var desc = min(c2.inicio) + 1440 - fim;
            if (desc < INTERJORNADA_MIN) { erros[prox] = 1; res.erros.push(nome + " descansa só " + horas(desc / 60) + " entre " + NOME_DIA[d].toLowerCase() + " e " + NOME_DIA[prox].toLowerCase() + " (mínimo de 11 h entre um dia e outro)" + lei("interjornada") + "."); }
          }
        }
      });
      // Virada do rodízio: o fim da semana anterior (a outra, A ou B) emenda com o começo desta.
      var ant = semanaAntes(sem);
      if (s.escalas[v][ant]) {
        var seq = 0, k = 0;
        for (var j = DIAS.length - 1; j >= 0 && celula(s, v, ant, p.id, DIAS[j]).tipo === "turno"; j--) seq++;
        while (k < DIAS.length && celula(s, v, sem, p.id, DIAS[k]).tipo === "turno") k++;
        if (seq && k && seq + k > 6) {
          erros[DIAS[k - 1]] = 1;
          res.erros.push(nome + " trabalha " + (seq + k) + " dias seguidos, de " + NOME_DIA[DIAS[DIAS.length - seq]].toLowerCase() + " da semana " + ant + " a " + NOME_DIA[DIAS[k - 1]].toLowerCase() + " da semana " + sem + ": o descanso semanal de 24 h precisa vir até o 7º dia" + lei("dsr") + ".");
        }
        var dAnt = descanso(celula(s, v, ant, p.id, DIAS[DIAS.length - 1]), celula(s, v, sem, p.id, DIAS[0]));
        if (dAnt < INTERJORNADA_MIN) { erros[DIAS[0]] = 1; res.erros.push(nome + " descansa só " + horas(dAnt / 60) + " entre o domingo da semana " + ant + " e a segunda da semana " + sem + " (mínimo de 11 h entre um dia e outro)" + lei("interjornada") + "."); }
      }
      var lim = limiteSemana(p, v, s);
      if (h > lim + 1e-9) res.erros.push(nome + " soma " + horas(h) + " na semana, " + horas(h - lim) + " acima " + (lim < R.jornadaSemanal ? "das " + horas(lim) + (jornadaPropria(p, v, s) ? " da jornada própria" : " do contrato de meio período") : "da jornada de " + R.jornada) + " (vira hora extra)" + lei("jornada") + ".");
      if (folgas < 2) res.erros.push(nome + " tem " + (folgas === 1 ? "só 1 folga" : "nenhuma folga") + " na semana. Na escala 5x2 são 2; a lei exige pelo menos 1 descanso de 24 h" + lei("dsr") + ".");
      res.pessoas.push({ id: p.id, nome: nome, horas: h, folgas: folgas, erros: erros, extra: Math.max(0, h - lim), limite: lim });
    });
    res.aMais = turnosAMais(s, v, sem, res);
    return res;
  }

  // Turnos a mais: sem eles o dia continua com gente suficiente em cada meia hora (pessoas, picos e funções).
  // Marca um por vez, de quem tem mais horas na semana (e foi cadastrado por último) para quem tem menos,
  // e só tira da conta o que já foi marcado: tirar todos os marcados juntos não abre buraco. Chave "id|dia".
  function turnosAMais(s, v, sem, res) {
    var out = {};
    DIAS.forEach(function (d) {
      var dia = res.dias[d]; if (!dia.aberto) return;
      var dn = diaNec(s, d), quem = [];
      s.equipe.forEach(function (p, i) {
        var c = celula(s, v, sem, p.id, d); if (c.tipo !== "turno") return;
        quem.push({ id: p.id, i: i, f: normFuncao(p.funcao), ps: presencas(c, s, dia.abre), h: Math.round(res.pessoas[i].horas * 100) });
      });
      quem.sort(function (x, y) { return (y.h - x.h) || (y.i - x.i); });
      var ficam = quem.slice();
      quem.forEach(function (x) {
        var resto = ficam.filter(function (y) { return y !== x; });
        var cobre = dia.blocos.every(function (bl) {
          var nb = necessidadeBloco(dn, bl.t);
          var em = resto.filter(function (y) { return y.ps.some(function (z) { return z[0] <= bl.t && bl.t < z[1]; }); });
          return em.length >= nb.total && Object.keys(nb.porFuncao).every(function (k) { return em.filter(function (y) { return y.f === k; }).length >= nb.porFuncao[k]; });
        });
        if (cobre) { ficam = resto; out[x.id + "|" + d] = true; }
      });
    });
    return out;
  }
  var TXT_A_MAIS = "Turno a mais: o dia já fica coberto sem ele. Você pode manter (horas iguais para todos), deixar a pessoa de reserva ou mandar para o banco de horas.";

  function prep(d) { return d === "sab" ? "no sábado" : d === "dom" ? "no domingo" : "na " + NOME_DIA[d].toLowerCase(); }

  function textoFaixa(fx) {
    return fx.map(function (f) { return (f.def === 1 ? "falta 1" : "faltam " + f.def) + " das " + falada(f.ini) + " às " + falada(f.fim); }).join(", ");
  }

  // Quantos turnos o horário pede na semana (pessoas ao mesmo tempo × turnos do dia) e quantas
  // pessoas isso exige: cada uma faz no máximo 5 turnos (2 folgas). É isso que limita, não as horas.
  function contaTurnos(s, v) {
    var R = versaoEf(s, v), dias = montarDias(s.funcionamento, regrasMotor(s, v)), total = 0, porDia = {};
    DIAS.forEach(function (d) {
      var f = s.funcionamento[d]; if (!f) return;
      var n = Math.max(1, (dias[d] && dias[d].turnos || []).length) * Math.max(1, Number(f.pessoas) || 1);
      // Pico com mais gente que o dia: 1 turno a mais para cada pessoa a mais no pico.
      var dn = diaNec(s, d), maior = dn.pessoas;
      dn.picos.forEach(function (pc) { for (var t = pc.ini; t < pc.fim; t += 30) maior = Math.max(maior, necessidadeBloco(dn, t).total); });
      n += maior - dn.pessoas;
      porDia[d] = n; total += n;
    });
    return { total: total, porDia: porDia, pessoas: Math.ceil(total / 5) };
  }

  // Monta a escala de novo com n pessoas a mais (e 1 em meio período de h horas, se h > 0) e mede o que
  // ainda falta. Vale a pior das semanas A e B: é isso que o dono vê depois de aplicar (memória por dados de entrada).
  var simCache = {};
  function simularContratacao(s, v, sem, n, h) {
    var k = JSON.stringify([s.funcionamento, s.equipe, v, sem, n, h || 0, s.intervalo, imin(s), s.regras, s.funcoes, s.picos]);
    if (simCache[k]) return simCache[k];
    var s2 = { negocio: s.negocio, funcionamento: s.funcionamento, custos: s.custos, intervalo: s.intervalo, intervaloMin: imin(s), regras: s.regras, funcoes: s.funcoes, picos: s.picos, equipe: s.equipe.slice(), escalas: {} };
    for (var i = 0; i < n; i++) s2.equipe.push({ id: "sim" + i, nome: "", funcao: "", naoPode: [] });
    if (h > 0) s2.equipe.push({ id: "simP", nome: "", funcao: "", horas: h, naoPode: [] });
    s2.escalas[v] = {};
    SEMANAS.forEach(function (w) { s2.escalas[v][w] = gerar(s2, v, w); });
    var c = SEMANAS.map(function (w) { return calcular(s2, v, w); }).sort(function (a, b) { return b.falta - a.falta; })[0];
    return (simCache[k] = { falta: c.falta, dias: DIAS.filter(function (d) { return c.dias[d].aberto && c.dias[d].falta; }), calc: c });
  }

  // Custo mensal de uma pessoa: salário dela (ou a média) × encargos; meio período sem salário
  // informado paga a média proporcional às horas.
  function custoPessoa(p, s, v) {
    var enc = Number(s.custos.encargos) || 1;
    if (Number(p.salario) > 0) return Number(p.salario) * enc;
    return (Number(s.custos.salario) || 0) * enc * (parcial(p, v, s) || jornadaPropria(p, v, s) ? limiteSemana(p, v, s) / versaoEf(s, v).jornadaSemanal : 1);
  }

  // Saídas para cobrir as horas descobertas, com custo mensal.
  function custos(s, v, calc) {
    var R = versaoEf(s, v), C = s.custos;
    var sal = Number(C.salario) || 0, enc = Number(C.encargos) || 1, adic = (Number(C.he) || 50) / 100;
    var valorHora = sal / (R.jornadaSemanal * 5);
    var folha = s.equipe.reduce(function (t, p) { return t + custoPessoa(p, s, v); }, 0);
    var extraGrade = calc.pessoas.reduce(function (t, p) { return t + p.extra; }, 0);
    var D = calc.falta;
    var ops = [];

    if (D > 0.01) {
      // Hora extra: limite legal de 2 h por pessoa por dia
      var maxDia = 0, inviavel = [];
      var longo = false;
      DIAS.forEach(function (d) {
        var dia = calc.dias[d]; if (!dia.aberto || !dia.falta) return;
        var cap = 2 * (calc.trabalhandoNoDia[d] || 0);
        // Hora extra estica um turno que já existe: até 2 h depois do fim ou antes do início.
        var seguido = dia.faixas.some(function (fx) {
          var ponta = fx.ini <= dia.abre || fx.fim >= dia.fecha;
          return (fx.fim - fx.ini) / 60 > (ponta ? 2 : 4) + 1e-9;
        });
        if (seguido) longo = true;
        if (dia.falta > cap + 1e-9 || seguido) inviavel.push(NOME_DIA[d].toLowerCase());
        maxDia = Math.max(maxDia, dia.falta / Math.max(1, calc.trabalhandoNoDia[d] || 0));
      });
      ops.push({
        id: "he", titulo: "Pagar hora extra", custo: (D + extraGrade) * SEM_POR_MES * valorHora * (1 + adic),
        viavel: !inviavel.length,
        txt: inviavel.length
          ? "Não resolve sozinha: em " + inviavel.join(", ") + (longo ? " o buraco passa de 2 h seguidas, e cada pessoa pode fazer no máximo 2 h extras por dia, esticando o próprio turno." : " seriam mais de 2 h extras por pessoa, acima do limite legal.")
          : horas(D) + " extras por semana divididas na equipe (até 2 h por pessoa por dia), com " + Math.round(adic * 100) + "% de adicional. Hora: " + brl(valorHora) + "."
      });

      // Contratar: monta a escala com 1, 2… pessoas a mais até cobrir tudo. A conta só por horas
      // (falta ÷ jornada) engana: o que limita são os turnos por dia, e quem entra também tem 2 folgas.
      var custoContr, txtContr, J = R.jornadaSemanal, parcial = function (h) { return Math.min(30, Math.ceil(h / 2) * 2); };
      var sims = [{ falta: D, dias: DIAS.filter(function (d) { return calc.dias[d].aberto && calc.dias[d].falta; }) }];
      for (var n = 1; n <= 4 && sims[n - 1].falta > 0.01; n++) sims.push(simularContratacao(s, v, s.semana || "A", n));
      var nInt = sims.length - 1, cobre = sims[nInt].falta <= 0.01;
      // Candidatas: k integrais + 1 meio período (até 30 h), ou só integrais. O meio período é testado
      // montando a escala de verdade: o encaixe pode não cobrir tudo (2 faltando na mesma hora, mais de 5 dias).
      var opcoesC = [];
      sims.forEach(function (sm, k) {
        if (sm.falta <= 0.01) { opcoesC.push({ n: k, h: 0, falta: 0, custo: k * sal * enc }); return; }
        if (sm.falta > 30) return;
        var melhor = null;
        for (var h = parcial(sm.falta); h <= 30 && h < J; h = h < 30 ? Math.min(30, h + 4) : 31) {
          var t = simularContratacao(s, v, s.semana || "A", k, h);
          if (!melhor || t.falta < melhor.falta - 0.01) melhor = { n: k, h: h, falta: t.falta, dias: sm.dias, custo: k * sal * enc + sal * (h / J) * enc };
          if (t.falta <= 0.01) break;
        }
        if (melhor) opcoesC.push(melhor);
      });
      // Primeiro o que cobre tudo; se nada cobre, o que deixa menos buraco.
      opcoesC.sort(function (a, b) { return (a.falta > 0.01) - (b.falta > 0.01) || (a.falta > 0.01 ? a.falta - b.falta : 0) || a.custo - b.custo; });
      var esc0 = opcoesC[0];
      var diasTxt = function (ds) { return (ds || []).map(function (d) { return NOME_DIA_CURTO[d].toLowerCase(); }).join(", "); };
      if (esc0) {
        custoContr = esc0.custo;
        txtContr = (esc0.n ? esc0.n + (esc0.n === 1 ? " pessoa" : " pessoas") + " em tempo integral (" + R.jornada + ")" + (esc0.h ? " e " : "") : "") +
          (esc0.h ? (esc0.n ? "1 em" : "1 pessoa em") + " meio período de " + esc0.h + " h por semana, nos horários que faltam (" + diasTxt(esc0.dias) + ")" : "") +
          ", com salário de " + brl(sal) + (esc0.h ? " (proporcional no meio período)" : "") + " × " + String(enc).replace(".", ",") + " de encargos.";
        if (esc0.falta > 0.01) txtContr += " Mesmo assim ainda ficam " + horas(esc0.falta) + " sem cobertura por semana: vale rever o horário ou o número de pessoas por dia.";
        if (esc0.h && sims[esc0.n + 1] && sims[esc0.n + 1].falta > 0.01) txtContr += " Mais 1 pessoa em tempo integral no lugar do meio período sairia mais caro e ainda deixaria " + horas(sims[esc0.n + 1].falta) + " sem cobertura: o que falta são turnos em dias específicos, não horas na semana.";
      } else {
        custoContr = nInt * sal * enc;
        txtContr = nInt + " pessoas em tempo integral ainda deixam " + horas(sims[nInt].falta) + " sem cobertura. Vale rever o horário de funcionamento ou o número de pessoas por dia.";
      }
      // Economia: o mesmo resultado só com gente em tempo integral (o que costuma ser feito) custaria mais.
      var kSo = -1; sims.forEach(function (sm, k) { if (kSo < 0 && k > 0 && sm.falta <= 0.01) kSo = k; });
      var economia = esc0 && esc0.falta <= 0.01 && kSo > 0 && kSo * sal * enc - esc0.custo > 1 ? { valor: Math.round(kSo * sal * enc - esc0.custo), n: kSo, base: Math.round(kSo * sal * enc) } : null;
      ops.push({ id: "contratar", titulo: "Contratar", custo: custoContr + extraGrade * SEM_POR_MES * valorHora * (1 + adic), viavel: !!esc0, txt: txtContr,
        plano: esc0 ? { n: esc0.n, h: esc0.h, dias: esc0.dias || [] } : null, economia: economia, acao: esc0 ? "Aplicar na escala" : "" });

      var piores = DIAS.filter(function (d) { return calc.dias[d].aberto && calc.dias[d].falta; });
      ops.push({
        id: "reduzir", titulo: "Reduzir horário ou atender com menos gente", custo: extraGrade * SEM_POR_MES * valorHora * (1 + adic), viavel: true, semFolha: true,
        txt: "Sem custo extra de folha, mas são " + horas(D) + " por semana de atendimento a menos (" + piores.map(function (d) { return NOME_DIA_CURTO[d]; }).join(", ") + "). Vale para horários de pouco movimento."
      });
      var melhores = ops.filter(function (o) { return o.viavel && !o.semFolha; }).sort(function (a, b) { return a.custo - b.custo; });
      if (melhores[0]) melhores[0].best = true;
    }
    return { folha: folha, valorHora: valorHora, D: D, extraGrade: extraGrade, ops: ops };
  }

  /* ------------------------------------------------------------------ */
  /* Render                                                             */
  /* ------------------------------------------------------------------ */

  function render() {
    var v = state.versao, sem = state.semana, R = versaoEf(state, v);
    var calc = calcular(state, v, sem);
    var cus = custos(state, v, calc);

    document.title = "Escala 5x2 · " + (state.negocio.nome || "Jornada 40h") + " · " + R.rotulo;
    $("#tNegocio").textContent = state.negocio.nome || "Minha escala";
    $("#tSemana").textContent = "· " + R.rotulo + " · semana " + sem;
    $("#tSub").textContent = "Escala 5x2 da equipe na jornada de " + R.rotulo + " (" + R.quando + ")" + (R.cct ? ", com a convenção coletiva: " + R.jornada + " por semana" + (R.jornadaDiariaMax < VERSOES[v].jornadaDiariaMax ? " e até " + hm(R.jornadaDiariaMax) + " por dia" : "") : "") + ", semana " + sem + " do rodízio.";
    $("#sbNegocio").textContent = state.negocio.nome || "Meu negócio";
    $("#sbTipo").textContent = [state.negocio.tipo, state.equipe.length + (state.equipe.length === 1 ? " pessoa" : " pessoas")].filter(Boolean).join(" · ");
    var hr = new Date().getHours();
    $("#tSaud").textContent = (hr < 12 ? "Bom dia" : hr < 18 ? "Boa tarde" : "Boa noite") + (state.negocio.nome ? ", " + state.negocio.nome : "");
    $("#tData").textContent = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    $("#sbAlertas").hidden = !calc.erros.length;
    $("#sbAlertas").textContent = calc.erros.length;
    $("#phInfo").textContent = (state.negocio.nome || "") + " · " + R.rotulo + " (" + R.quando + ") · semana " + sem + " · " + new Date().toLocaleDateString("pt-BR");
    document.querySelectorAll("[data-v]").forEach(function (b) { b.setAttribute("aria-selected", b.dataset.v === v ? "true" : "false"); });
    document.querySelectorAll("[data-s]").forEach(function (b) { b.setAttribute("aria-selected", b.dataset.s === sem ? "true" : "false"); });

    // KPIs
    var best = cus.ops.filter(function (o) { return o.best; })[0];
    $("#kpis").innerHTML =
      kpi(cus.D > 0.01 ? "red" : "green", "i-clock", "Horas sem cobertura", horas(cus.D), "por semana, na versão de " + R.rotulo) +
      kpi("blue", "i-users", "Equipe", state.equipe.length + (state.equipe.length === 1 ? " pessoa" : " pessoas"), "folha de ~" + brl(cus.folha) + "/mês") +
      kpi("gold", "i-money", "Saída mais barata", best ? brl(best.custo) + "/mês" : cus.D > 0.01 ? "—" : "R$ 0",
        best ? best.titulo.toLowerCase() + (best.economia ? " · economiza " + brl(best.economia.valor) + "/mês" : "") : cus.D > 0.01 ? "sem saída dentro da lei só com hora extra" :
        state.plano && state.plano.economia ? "tudo coberto · economia de " + brl(state.plano.economia) + "/mês" : "horário todo coberto") +
      kpi(calc.erros.length ? "red" : "green", "i-shield", "Pontos fora da lei", String(calc.erros.length), calc.erros.length ? "veja os alertas" : "jornada, folgas e descanso ok");

    renderGrade(calc);
    atualizarPerfil();
    renderCustos(cus);
    renderAlertas(calc, cus);
    renderDuvidas();
  }

  function kpi(cls, icone, rot, val, sub) {
    return '<div class="kpi ' + cls + '"><div><span>' + esc(rot) + "</span><b>" + esc(val) + "</b><small>" + esc(sub) + "</small></div>" +
      '<div class="kic"><svg class="ic"><use href="#' + icone + '"/></svg></div></div>';
  }

  // Rótulo curto na grade (o completo fica no title).
  var ROTULO_CURTO = { "abertura": "abre", "fechamento": "fecha", "meio": "meio", "turno único": "único" };
  var HOJE = ["dom", "seg", "ter", "qua", "qui", "sex", "sab"][new Date().getDay()];

  function iniciais(nome) {
    var partes = String(nome || "?").trim().split(/\s+/);
    return ((partes[0] || "?")[0] + (partes.length > 1 ? partes[partes.length - 1][0] : "")).toUpperCase();
  }

  var vista = (function () { try { return localStorage.getItem("j40h:vista") === "pessoa" ? "pessoa" : "turno"; } catch (e) { return "turno"; } })();

  function renderGrade(calc) {
    calc.ciclo = calc.ciclo || horasCiclo(state, state.versao);
    if (vista === "pessoa") renderGradePessoa(calc); else renderGradeTurno(calc);
    $("#grid").className = "grid " + (vista === "pessoa" ? "por-pessoa" : "por-turno");
    document.querySelectorAll("#vistas [data-vista]").forEach(function (b) { b.setAttribute("aria-selected", b.dataset.vista === vista ? "true" : "false"); });
    $("#legenda").hidden = vista === "turno";
    $("#pend").hidden = !state.pendente;
    renderEquipe(calc);
    renderExplica(calc);
    var nota = "Semana " + state.semana + ": quem folga no fim de semana alterna entre as semanas A e B. " + (fora(state) ? "Cada turno tem a jornada de trabalho + " + hm(imin(state) / 60) + " de almoço, marcado no cartão (alm.): o almoço não conta como trabalho e foi escalonado para não esvaziar o balcão." : "Intervalo de refeição (1 h para turnos acima de 6 h) fica dentro do turno e não conta como trabalho: combine o horário para não esvaziar o balcão.");
    var nc = textoNotaCiclo(state, state.versao, calc.ciclo);
    var E = state.escalas[state.versao], aparou = SEMANAS.some(function (w) { return E[w] && Object.keys(E[w]).some(function (id) { return DIAS.some(function (d) { return E[w][id][d] && E[w][id][d].aparado; }); }); });
    if (aparou) nc = (nc ? nc + " " : "") + "Para todos ficarem com as mesmas horas, alguns turnos começam mais tarde ou terminam mais cedo, só no horário em que já tem gente de sobra.";
    $("#gradeNota").innerHTML = esc(nota) + (nc ? '<span class="nota-ciclo" id="notaCiclo">' + esc(nc) + "</span>" : "");
  }

  function thDias() {
    var h = "";
    DIAS.forEach(function (d) {
      var f = state.funcionamento[d];
      h += '<th class="dia' + (d === HOJE ? " hoje" : "") + '"><button type="button" class="dia-b" data-dia="' + d + '" title="Editar horário de ' + NOME_DIA[d] + '"><b>' + NOME_DIA[d] + '<svg class="ic"><use href="#i-edit"/></svg></b>' +
        (f ? '<span class="hr">' + falada(min(f.abre)) + "–" + falada(min(f.fecha)) + '</span><span class="pp" title="pessoas ao mesmo tempo"><svg class="ic"><use href="#i-users"/></svg>' + f.pessoas + "</span>"
           : '<span class="hr">fechado</span>') + "</button></th>";
    });
    return h;
  }

  function tfootCobertura(calc) {
    var h = '<tfoot><tr class="cob"><td class="p">Cobertura</td>';
    DIAS.forEach(function (d) {
      var dia = calc.dias[d];
      if (!dia.aberto) { h += "<td></td>"; return; }
      h += '<td><div class="bars">' + dia.blocos.map(function (b) { return "<i" + (b.n < b.need ? ' class="f"' : b.n > b.need ? ' class="s"' : "") + ' title="' + hhmm(b.t) + ": " + b.n + " de " + b.need + '"></i>'; }).join("") + "</div>";
      h += dia.falta ? '<div class="cobtxt f"><b>' + horas(dia.falta) + " a cobrir</b><span>" + esc(textoFaixa(dia.faixas)) + "</span></div>" : '<div class="cobtxt"><b>Coberto</b></div>';
      h += "</td>";
    });
    return h + (vista === "pessoa" ? "<td></td>" : "") + "</tr></tfoot>";
  }

  // Grupo do turno pelo horário (não pelo rótulo): vale também para turnos editados à mão.
  var GRUPOS = [
    { id: "abertura", nome: "Abertura", sub: "entra quando abre" },
    { id: "meio", nome: "Meio do dia", sub: "reforço no movimento" },
    { id: "fechamento", nome: "Fechamento", sub: "sai quando fecha" },
    { id: "dia", nome: "Dia todo", sub: "abre e fecha" },
    { id: "folga", nome: "Folga", sub: "descanso da semana" },
    { id: "livre", nome: "Reserva", sub: "sem turno marcado" }
  ];

  function grupoDe(c, f) {
    if (c.tipo !== "turno") return c.tipo;
    var a = min(f.abre), b = min(f.fecha); if (b <= a) b += 1440;
    var i = min(c.inicio), e = min(c.fim); if (e <= i) e += 1440;
    var abre = i <= a + 15, fecha = e >= b - 15;
    return abre && fecha ? "dia" : abre ? "abertura" : fecha ? "fechamento" : "meio";
  }

  function renderGradeTurno(calc) {
    var v = state.versao, sem = state.semana;
    var mapa = {};
    GRUPOS.forEach(function (g) { mapa[g.id] = {}; DIAS.forEach(function (d) { mapa[g.id][d] = []; }); });
    state.equipe.forEach(function (p, i) {
      DIAS.forEach(function (d) {
        var f = state.funcionamento[d]; if (!f) return;
        var c = celula(state, v, sem, p.id, d);
        if (c.tipo !== "turno" && parcial(p, v, state)) return; // meio período: só aparece nos dias em que trabalha
        mapa[grupoDe(c, f)][d].push({ p: p, i: i, c: c, err: !!calc.pessoas[i].erros[d], mais: c.tipo === "turno" && !!calc.aMais[p.id + "|" + d] });
      });
    });
    var h = '<thead><tr><th class="p cap">Turno</th>' + thDias() + "</tr></thead><tbody>";
    GRUPOS.forEach(function (g) {
      var tem = DIAS.some(function (d) { return mapa[g.id][d].length; });
      if (!tem && g.id !== "folga") return;
      h += '<tr class="g-' + g.id + '"><td class="p"><b>' + g.nome + "</b><small>" + g.sub + "</small></td>";
      DIAS.forEach(function (d) {
        var lista = mapa[g.id][d], hj = d === HOJE ? " hoje" : "";
        if (!state.funcionamento[d]) { h += '<td class="fech' + hj + '"></td>'; return; }
        // Horário mais comum do turno no dia vai no topo; quem foge dele mostra o próprio horário.
        var cont = {}, topo = "";
        lista.forEach(function (x) { if (x.c.tipo === "turno") { var k = x.c.inicio + "-" + x.c.fim; cont[k] = (cont[k] || 0) + 1; if (!topo || cont[k] > cont[topo]) topo = k; } });
        h += '<td class="' + hj.trim() + '" data-ag="' + g.id + '" data-ad="' + d + '"' + (topo ? ' data-faixa="' + topo + '"' : "") + ">";
        if (topo) { var tt = topo.split("-"); h += '<div class="faixa">' + falada(min(tt[0])) + "–" + falada(min(tt[1])) + "</div>"; }
        h += '<div class="pcs">';
        lista.forEach(function (x) {
          var k = x.c.tipo === "turno" ? x.c.inicio + "-" + x.c.fim : "";
          var dif = k && k !== topo ? "<small>" + falada(min(x.c.inicio)) + "–" + falada(min(x.c.fim)) + "</small>" : "";
          var alm = x.c.tipo === "turno" ? textoAlmoco(x.c, state) : "";
          var tit = x.p.nome + " · " + NOME_DIA[d] + (x.c.tipo === "turno" ? " · " + falada(min(x.c.inicio)) + "–" + falada(min(x.c.fim)) + " (" + horas(trab(x.c, state)) + " de trabalho" + (alm ? ", " + alm : "") + ")" : x.c.tipo === "folga" ? " · folga" : " · reserva");
          if (alm) dif += '<small class="alm">alm. ' + alm.replace("almoço ", "").split("–")[0] + "</small>";
          if (x.mais) { tit += ". " + TXT_A_MAIS; dif += '<small class="amais">a mais</small>'; }
          h += '<button type="button" class="pc c' + (x.i % 8) + (x.err ? " erro" : "") + (x.mais ? " sobra" : "") + '" data-p="' + x.p.id + '" data-d="' + d + '" title="' + esc(tit) + '"><span class="dot"></span><span class="nm">' + esc(x.p.nome || "Pessoa") + "</span>" + dif + "</button>";
        });
        h += "</div></td>";
      });
      h += "</tr>";
    });
    h += "</tbody>" + tfootCobertura(calc);
    $("#grid").innerHTML = h;
  }

  function renderEquipe(calc) {
    var R = versaoEf(state, state.versao);
    var h = state.equipe.map(function (p, i) {
      var pc = calc.pessoas[i], over = pc.horas > pc.limite + 1e-9;
      var tags = [];
      if (parcial(p, state.versao, state)) tags.push("meio período " + p.horas + " h");
      if (jornadaPropria(p, state.versao, state)) tags.push(String(p.horasDia).replace(".", ",") + " h/dia" + (pc.limite < Number(p.horasDia) * 5 - 1e-9 ? ", " + horas(pc.limite) + " na semana" : ""));
      if (p.folgaFixa) tags.push("folga " + NOME_DIA_CURTO[p.folgaFixa].toLowerCase());
      if (p.naoPode && p.naoPode.length) tags.push("não pode " + p.naoPode.map(function (d) { return NOME_DIA_CURTO[d].toLowerCase(); }).join(", "));
      return '<button type="button" class="pp-chip c' + (i % 8) + '" data-pessoa="' + p.id + '" title="Editar ' + esc(p.nome) + '"><span class="ini">' + esc(iniciais(pc.nome)) + "</span><span><b>" + esc(pc.nome) + '</b><small><span class="' + (over ? "over" : "") + '">' + horas(pc.horas) + "</span>" + (calc.ciclo && calc.ciclo[i].difere ? ' <span class="media">(média ' + horas(calc.ciclo[i].media) + ")</span>" : "") + (p.funcao ? " · " + esc(p.funcao) : "") + (tags.length ? " · " + esc(tags.join(" · ")) : "") + "</small></span></button>";
    }).join("");
    $("#equipeStrip").innerHTML = h + '<button type="button" class="pp-chip add" id="btnAddPessoa2"><span class="ini"><svg class="ic"><use href="#i-plus"/></svg></span><span><b>Adicionar</b><small>pessoa na equipe</small></span></button>';
  }

  // Explica a escala com os números dela: turnos de cada dia e a conta das horas.
  function renderExplica(calc) {
    var R = versaoEf(state, state.versao);
    var dias = montarDias(state.funcionamento, regrasMotor(state, state.versao));
    var grupos = [];
    DIAS.forEach(function (d) {
      var f = state.funcionamento[d]; if (!f) return;
      var k = f.abre + f.fecha + f.pessoas, g = grupos.filter(function (x) { return x.k === k; })[0];
      if (g) g.dias.push(d); else grupos.push({ k: k, dias: [d], f: f, turnos: (dias[d] && dias[d].turnos) || [] });
    });
    var nomeDias = function (ds) {
      var idx = ds.map(function (d) { return DIAS.indexOf(d); });
      var seguidos = idx.every(function (x, j) { return !j || x === idx[j - 1] + 1; });
      if (ds.length > 2 && seguidos) return NOME_DIA[ds[0]] + " a " + NOME_DIA[ds[ds.length - 1]].toLowerCase();
      return ds.map(function (d, j) { return j ? NOME_DIA[d].toLowerCase() : NOME_DIA[d]; }).join(ds.length === 2 ? " e " : ", ");
    };
    var li = grupos.map(function (g) {
      var aberto = dur({ inicio: g.f.abre, fim: g.f.fecha });
      var t = "<b>" + nomeDias(g.dias) + "</b>: aberto " + falada(min(g.f.abre)) + "–" + falada(min(g.f.fecha)) + " (" + horas(aberto) + "), com " + g.f.pessoas + (Number(g.f.pessoas) === 1 ? " pessoa" : " pessoas") + " ao mesmo tempo. ";
      if (g.turnos.length <= 1) t += "Cabe num turno só de " + horas(aberto) + ".";
      else {
        t += "Como ninguém pode passar de " + horas(R.jornadaDiariaMax) + " de trabalho por dia" + (fora(state) ? " (" + hm(R.jornadaDiariaMax + imin(state) / 60) + " na loja, com " + hm(imin(state) / 60) + " de almoço)" : "") + ", o dia vira " + g.turnos.length + " turnos: " +
          g.turnos.map(function (x) { return x.rotulo.toLowerCase() + " " + falada(x.inicio) + "–" + falada(x.fim); }).join(", ") + ".";
        var a = g.turnos[0], b = g.turnos[1];
        if (b && b.inicio < a.fim) t += " Eles se cruzam das " + falada(b.inicio) + " às " + falada(a.fim) + ": é a hora da troca e do intervalo de refeição.";
      }
      return "<li>" + t + "</li>";
    });
    var pede = 0;
    DIAS.forEach(function (d) { pede += horasPedidas(state, d); });
    var trab = calc.pessoas.reduce(function (t, p) { return t + p.horas; }, 0);
    var capac = calc.pessoas.reduce(function (t, p) { return t + p.limite; }, 0);
    var nParc = state.equipe.filter(function (p) { return parcial(p, state.versao, state); }).length, nInt = state.equipe.length - nParc;
    var conta = "<p><b>A conta das horas.</b> O seu horário pede <b>" + horas(pede) + "</b> de trabalho por semana (horas abertas × pessoas ao mesmo tempo). " +
      "A equipe tem até <b>" + horas(capac) + "</b> (" + nInt + " × " + R.jornada + (nParc ? " + " + (nParc === 1 ? "1 meio período" : nParc + " meios períodos") : "") + ") e está escalada para <b>" + horas(trab) + "</b>. ";
    if (calc.falta > 0.01) {
      conta += (calc.sobra > 0.01 ? horas(calc.sobra) + " dessas horas caem em horários que já têm gente suficiente (quando os turnos se cruzam) e não cobrem outro horário. " : "") +
        "Por isso ficam <b>" + horas(calc.falta) + " sem cobertura</b>" + (pede > capac ? ", e só a diferença entre o que o horário pede e o que a equipe tem já dá " + horas(pede - capac) + "." : ".") +
        " O card de custos mostra quanto sai cada jeito de cobrir.</p>";
    } else conta += "Todo o horário está coberto.</p>";
    var ct = contaTurnos(state, state.versao);
    conta += "<p><b>A conta dos turnos.</b> Mais importante que as horas é o número de turnos: o seu horário pede <b>" + ct.total + " turnos por semana</b> (" +
      DIAS.filter(function (d) { return ct.porDia[d]; }).map(function (d) { return NOME_DIA_CURTO[d].toLowerCase() + " " + ct.porDia[d]; }).join(", ") +
      "), e cada pessoa faz no máximo 5, por causa das 2 folgas. Para cobrir tudo só com tempo integral são necessárias <b>" + ct.pessoas + " pessoas</b>; hoje a equipe tem " + nInt + (nParc ? " em tempo integral e " + nParc + " em meio período" : "") + "." +
      (calc.falta <= 0.01 && ct.pessoas > nInt ? " O meio período cobre os turnos que faltavam." : "") +
      (calc.falta > 0.01 && ct.pessoas > state.equipe.length ? " Faltam os turnos de " + (ct.pessoas - state.equipe.length) + (ct.pessoas - state.equipe.length === 1 ? " pessoa" : " pessoas") + ", mesmo que a soma das horas pareça dar. O card de custos mostra a saída mais barata, que pode ser um meio período só nos dias que faltam." : "") + "</p>";
    $("#explicaTxt").innerHTML = "<ul>" + li.join("") + "</ul>" + conta +
      "<p><b>Folgas.</b> Cada pessoa tem 2 folgas por semana e pelo menos 11 h de descanso entre um dia e outro. Quem folga no fim de semana alterna entre as semanas A e B, para ninguém trabalhar todo sábado e domingo." + (domTodos(state) && state.funcionamento.dom ? " Pela convenção coletiva, todos folgam no domingo a cada 2 semanas: metade da equipe na semana A, a outra metade na B." : "") + "</p>" + baseLegal();
  }

  function renderGradePessoa(calc) {
    var v = state.versao, sem = state.semana, R = versaoEf(state, v);
    var h = '<thead><tr><th class="p cap">Equipe</th>';
    h += thDias();
    h += '<th class="h cap">Horas</th></tr></thead><tbody>';
    state.equipe.forEach(function (p, i) {
      var pc = calc.pessoas[i];
      var tags = [];
      if (p.folgaFixa) tags.push("folga fixa " + NOME_DIA_CURTO[p.folgaFixa].toLowerCase());
      if (p.naoPode && p.naoPode.length) tags.push("não pode " + p.naoPode.map(function (d) { return NOME_DIA_CURTO[d].toLowerCase(); }).join(", "));
      h += '<tr><td class="p"><button type="button" class="who" data-pessoa="' + p.id + '" title="Editar ' + esc(pc.nome) + '"><span class="ini">' + esc(iniciais(pc.nome)) + "</span><span><b>" + esc(pc.nome) + "</b><small>" + esc(p.funcao || "sem função") + "</small>" +
        (tags.length ? '<span class="tags">' + esc(tags.join(" · ")) + "</span>" : "") + "</span></button></td>";
      DIAS.forEach(function (d) {
        var c = celula(state, v, sem, p.id, d), err = pc.erros[d] ? " erro" : "", hj = d === HOJE ? ' class="hoje"' : "";
        var attr = ' data-p="' + p.id + '" data-d="' + d + '"';
        if (c.tipo === "fechado") h += "<td" + hj + '><span class="cell fechado">fechado</span></td>';
        else if (c.tipo === "turno") {
          var mais = !!calc.aMais[p.id + "|" + d];
          h += "<td" + hj + '><button type="button" class="cell turno' + (mais ? " sobra" : "") + err + '"' + attr + ' title="' + esc((c.rotulo || "Turno") + " · " + horas(trab(c, state)) + " de trabalho" + (textoAlmoco(c, state) ? " · " + textoAlmoco(c, state) : "") + (mais ? ". " + TXT_A_MAIS : "")) + '"><b>' + falada(min(c.inicio)) + "–" + falada(min(c.fim)) + "</b><small>" + horas(trab(c, state)) + (c.rotulo ? " · " + esc(ROTULO_CURTO[c.rotulo.toLowerCase()] || c.rotulo.toLowerCase()) : "") + "</small>" + (textoAlmoco(c, state) ? '<small class="alm">' + textoAlmoco(c, state).replace("almoço ", "alm. ") + "</small>" : "") + (mais ? '<small class="amais">a mais</small>' : "") + "</button></td>";
        }
        else if (c.tipo === "folga") h += "<td" + hj + '><button type="button" class="cell folga' + err + '"' + attr + "><b>Folga</b></button></td>";
        else h += "<td" + hj + '><button type="button" class="cell livre' + err + '"' + attr + "><b>Reserva</b><small>sem turno</small></button></td>";
      });
      var pct = Math.min(100, Math.round(pc.horas / R.jornadaSemanal * 100));
      h += '<td class="h' + (pc.horas > R.jornadaSemanal + 1e-9 ? " over" : "") + '"><b>' + horas(pc.horas) + '</b><span class="hbar" title="' + horas(pc.horas) + " de " + horas(R.jornadaSemanal) + '"><i style="width:' + pct + '%"></i></span>' + (calc.ciclo && calc.ciclo[i].difere ? '<small class="media" title="Média das semanas A e B: ' + horas(calc.ciclo[i].A) + " na A e " + horas(calc.ciclo[i].B) + ' na B">média ' + horas(calc.ciclo[i].media) + "</small>" : "") + "</td></tr>";
    });
    h += "</tbody>" + tfootCobertura(calc);
    $("#grid").innerHTML = h;
  }

  function renderCustos(cus) {
    $("#cSal").value = state.custos.salario;
    $("#cEnc").value = state.custos.encargos;
    $("#cHe").value = state.custos.he;
    var nParc = state.equipe.filter(function (p) { return parcial(p, state.versao, state); }).length;
    var h = '<div class="op base"><b>Folha atual da equipe</b><span class="v">' + brl(cus.folha) + '/mês</span><p>' + state.equipe.length + " pessoas × salário × " + String(state.custos.encargos).replace(".", ",") + " de encargos" +
      (nParc ? " (" + (nParc === 1 ? "1 em meio período" : nParc + " em meio período") + ", com salário proporcional às horas)" : "") + ".</p></div>";
    var pl = state.plano;
    if (!cus.ops.length) h += '<div class="op best"><b>Nenhum custo extra<span class="tag">tudo coberto</span></b><span class="v">R$ 0</span><p>A equipe atual cobre todo o horário nesta versão.' + (cus.extraGrade ? " Atenção: há " + horas(cus.extraGrade) + " de hora extra na grade." : "") + "</p></div>";
    if (pl && pl.economia) h += '<div class="op economia"><b>Economia com o plano do painel<span class="tag">' + esc(pl.data) + '</span></b><span class="v">' + brl(pl.economia) + "/mês</span><p>" + esc(pl.txt) + " Cobrir o mesmo horário só com gente em tempo integral pediria " + pl.baseN + (pl.baseN === 1 ? " pessoa" : " pessoas") + " (" + brl(pl.base) + "/mês). São " + brl(pl.economia * 12) + " por ano.</p></div>";
    cus.ops.forEach(function (o) {
      h += '<div class="op' + (o.best ? " best" : "") + (o.viavel ? "" : " inv") + '"><b>' + esc(o.titulo) +
        (o.best ? '<span class="tag">mais barata</span>' : "") + (!o.viavel ? '<span class="tag">não resolve</span>' : "") +
        '</b><span class="v">' + (o.semFolha && !o.custo ? "R$ 0" : brl(o.custo)) + "/mês</span><p>" + esc(o.txt) + "</p>" +
        (o.economia ? '<p class="eco">Economia de <b>' + brl(o.economia.valor) + "/mês</b> (" + brl(o.economia.valor * 12) + "/ano) em relação a contratar só em tempo integral: " + o.economia.n + (o.economia.n === 1 ? " pessoa" : " pessoas") + ", " + brl(o.economia.base) + "/mês, para cobrir o mesmo horário.</p>" : "") +
        (o.acao ? '<button type="button" class="b ghost sm acao" data-acao="' + o.id + '">' + esc(o.acao) + "</button>" : "") + "</div>";
    });
    $("#opcoes").innerHTML = h;
    var R = versaoEf(state, state.versao), C = state.custos, enc = Number(C.encargos) || 1, sal = Number(C.salario) || 0, adic = (Number(C.he) || 50) / 100;
    var calc = [
      "<b>Custo de um funcionário:</b> salário de " + brl(sal) + " × " + String(enc).replace(".", ",") + " = " + brl(sal * enc) + " por mês. O multiplicador junta encargos, férias, 13º e FGTS.",
      "<b>Valor da hora:</b> " + brl(sal) + " ÷ " + (R.jornadaSemanal * 5) + " h por mês (" + R.jornada + " × 5 semanas) = " + brl2(cus.valorHora) + ".",
      "<b>Hora extra:</b> " + brl2(cus.valorHora) + " + " + Math.round(adic * 100) + "% = " + brl2(cus.valorHora * (1 + adic)) + " por hora, no máximo 2 h por pessoa por dia.",
      "<b>Horas sem cobertura por mês:</b> " + horas(cus.D) + " por semana × " + String(SEM_POR_MES).replace(".", ",") + " semanas = " + horas(cus.D * SEM_POR_MES) + "."
    ];
    if (cus.extraGrade > 0.01) calc.push("<b>Hora extra já na grade:</b> " + horas(cus.extraGrade) + " por semana, somada em todas as opções.");
    calc.push("<b>Contratar:</b> tempo integral para cada " + R.jornada + " que falta; o resto (até 30 h) vira contrato parcial com salário proporcional.");
    $("#custoCalc").innerHTML = calc.map(function (x) { return "<li>" + x + "</li>"; }).join("");
  }

  // Troca as citações "(CLT, art. 66)" do texto (já escapado) por links para a lei no Planalto.
  function citar(html) {
    Object.keys(LEIS).forEach(function (k) {
      var L = LEIS[k];
      html = html.split("(" + esc(L.ref) + ")").join('(<a class="lei" href="' + FONTE[L.fonte] + '" target="_blank" rel="noopener" title="' + esc(L.regra) + '">' + esc(L.ref) + "</a>)");
    });
    return html;
  }

  function baseLegal() {
    var c = state && state.convencao, ap = c ? c.regras.filter(function (r) { return c.aplicadas.indexOf(r.tipo) >= 0; }) : [];
    var cct = ap.length ? "<p><b>Convenção coletiva.</b> " + esc("Convenção " + c.nome + " aplicada: " + ap.map(textoRegraCct).join("; ") + ". No resto, vale a CLT." +
      (ap.some(function (r) { return r.tipo === "jornadaSemanal" || r.tipo === "jornadaDiaria"; }) ? " A jornada da convenção vale nas versões de 42 h e de 40 h sempre que é menor que a da lei; quando a lei pede menos, vale a lei." : "") +
      (ap.some(function (r) { return r.tipo === "domingoTodos"; }) ? " A folga no domingo a cada 2 semanas vale para homens e mulheres." : "")) + "</p>" : "";
    return cct + '<p><b>Base legal.</b> Cada alerta da escala cita a regra de onde vem:</p><ul class="leis">' +
      ["jornada", "he", "interjornada", "dsr", "intervalo", "domingo", "mulher", "revezamento"].map(function (k) {
        var L = LEIS[k];
        return '<li><a class="lei" href="' + FONTE[L.fonte] + '" target="_blank" rel="noopener">' + esc(L.ref) + "</a>: " + esc(L.regra) + "</li>";
      }).join("") +
      '</ul><p class="nota">Texto conferido na compilação do Planalto. A convenção coletiva da sua categoria pode ter regras próprias (piso, adicional maior, folga no domingo); na dúvida, confirme com seu contador. Veja também as <a href="' + FONTE.ec141 + '" target="_blank" rel="noopener">regras de transição da EC 141/2026</a>.</p>';
  }

  // "Segunda 11h–14h: falta 1 caixa"
  function textoPico(x) { return NOME_DIA[x.d] + " " + falada(x.ini) + "–" + falada(x.fim) + ": " + (x.def === 1 ? "falta 1 " : "faltam " + x.def + " ") + x.funcao; }
  function horasPico(c) { return c.picos.reduce(function (t, x) { return t + x.def * (x.fim - x.ini) / 60; }, 0); }

  // Horas de cada pessoa nas semanas A e B e a média por semana (A e B se alternam no rodízio).
  function horasCiclo(s, v) {
    var cs = SEMANAS.map(function (w) { return calcular(s, v, w); });
    return s.equipe.map(function (p, i) {
      var hs = cs.map(function (c) { return c.pessoas[i].horas; });
      return { id: p.id, A: hs[0], B: hs[1], media: (hs[0] + hs[1]) / 2, difere: Math.abs(hs[0] - hs[1]) > 0.01 };
    });
  }
  function integralCheio(p, v, s) { return !parcial(p, v, s) && !jornadaPropria(p, v, s); }

  // Dias em que o turno de quem é tempo integral sai mais curto que a jornada do dia (domingo de 6,5 h, sábado
  // de 4 h…): menor turno do dia e quantos turnos desse dia as integrais fazem nas semanas A e B, por pessoa.
  function diasCurtos(s, v) {
    var J = versaoEf(s, v).jornadaDiariaMax, out = [];
    DIAS.forEach(function (d) {
      if (!s.funcionamento[d]) return;
      var menor = Infinity, curto = false, n = 0, porPessoa = {};
      s.equipe.forEach(function (p) {
        if (!integralCheio(p, v, s)) return;
        SEMANAS.forEach(function (w) {
          var c = s.escalas[v][w] ? celula(s, v, w, p.id, d) : null;
          if (!c || c.tipo !== "turno") return;
          var t = trab(c, s); menor = Math.min(menor, t); n++;
          if (t < J - 0.01) { curto = true; porPessoa[p.id] = (porPessoa[p.id] || 0) + 1; }
        });
      });
      if (curto) out.push({ d: d, h: menor, n: n, porPessoa: porPessoa });
    });
    return out;
  }
  var listaE = function (a) { return a.length > 1 ? a.slice(0, -1).join(", ") + " e " + a[a.length - 1] : a.join(""); };
  // "o domingo (6,5 h)" / "o sábado (4 h) e o domingo (6,5 h)"
  function textoDiasCurtos(cur) {
    return listaE(cur.map(function (x) { return (x.d === "sab" || x.d === "dom" ? "o " : "a ") + NOME_DIA[x.d].toLowerCase() + " (" + horas(x.h) + ")"; }));
  }

  // Integrais com horas fora da maioria (a regra é horas iguais): nome, horas e o motivo. Compara a média das
  // semanas A e B: quem pega o dia curto numa semana e não na outra fica igual aos colegas no ciclo.
  function textosHorasDiferentes(s, calc, ciclo) {
    var v = s.versao, ints = [];
    ciclo = ciclo || horasCiclo(s, v);
    s.equipe.forEach(function (p, i) { if (integralCheio(p, v, s) && calc.pessoas[i]) ints.push({ p: p, h: Math.round(ciclo[i].media * 100) / 100, nome: calc.pessoas[i].nome }); });
    if (ints.length < 2) return [];
    var cont = {}, moda = null;
    ints.forEach(function (x) { cont[x.h] = (cont[x.h] || 0) + 1; if (moda === null || cont[x.h] > cont[moda]) moda = x.h; });
    // Empate no mais comum: não dá para dizer quem está fora do padrão.
    if (Object.keys(cont).filter(function (k) { return cont[k] === cont[moda]; }).length > 1) return [];
    var cur = diasCurtos(s, v), nCurtos = function (id) { return cur.reduce(function (t, x) { return t + (x.porPessoa[id] || 0); }, 0); };
    var curModa = ints.filter(function (x) { return Math.abs(x.h - moda) <= 0.01; }).map(function (x) { return nCurtos(x.p.id); });
    var mediaCurModa = curModa.reduce(function (a, b) { return a + b; }, 0) / curModa.length;
    var semDividir = !cur.length ? "" : cur.length === 1
      ? textoDiasCurtos(cur).replace(/ \(.*\)$/, "") + " tem turno mais curto (" + horas(cur[0].h) + ") e " + (cur[0].n % ints.length
        ? "são " + cur[0].n + " turnos nesse dia nas semanas A e B para " + ints.length + " pessoas: não dá para dividir igual"
        : "os dias que cada um não pode ou a folga fixa não deixam dividir esse turno igual nas semanas A e B")
      : "os turnos mais curtos de " + textoDiasCurtos(cur).replace(/\bo /g, "") + " não se dividem igual entre as " + ints.length + " pessoas nas semanas A e B";
    var reserva = function (id) { return SEMANAS.some(function (w) { return DIAS.some(function (d) { return s.funcionamento[d] && celula(s, v, w, id, d).tipo === "livre"; }); }); };
    var grupos = [];
    ints.filter(function (x) { return Math.abs(x.h - moda) > 0.01; }).forEach(function (x) {
      var bloq = (x.p.naoPode || []).filter(function (d) { return s.funcionamento[d]; }), nc = nCurtos(x.p.id);
      var motivo = bloq.length ? "não pode " + listaE(DIAS.filter(function (d) { return bloq.indexOf(d) >= 0; }).map(function (d) { return NOME_DIA[d].toLowerCase(); }))
        : x.h < moda && reserva(x.p.id) ? "sem turno possível nos outros dias (descanso de 11 h ou limite da semana)"
        : cur.length && x.h < moda && x.p.folgaFixa && nc > mediaCurModa ? "folga fixa " + prep(x.p.folgaFixa) + ", então pega mais vezes " + textoDiasCurtos(cur)
        : cur.length ? semDividir + (x.h > moda ? ", e quem pega menos esse turno soma mais horas" : ", e quem pega mais esse turno soma menos horas")
        : x.h > moda ? "turno mais longo ou dia a mais que os colegas"
        : "sem turno possível nos outros dias (descanso de 11 h ou limite da semana)";
      var g = grupos.filter(function (y) { return y.motivo === motivo; })[0];
      if (!g) grupos.push(g = { motivo: motivo, hs: [] });
      var sub = g.hs.filter(function (y) { return Math.abs(y.h - x.h) <= 0.01; })[0];
      if (sub) sub.nomes.push(x.nome); else g.hs.push({ h: x.h, nomes: [x.nome] });
    });
    return grupos.map(function (g) {
      return "Horas diferentes: " + g.hs.map(function (y) { return listaE(y.nomes) + " " + horas(y.h); }).join(", ") + " por semana na média, os demais " + horas(moda) + ". Motivo: " + g.motivo + ".";
    });
  }

  // Nota da grade: as horas mudam de uma semana para a outra, mas no ciclo A+B são iguais para todo o tempo integral.
  function textoNotaCiclo(s, v, ciclo) {
    var ints = s.equipe.map(function (p, i) { return { p: p, c: ciclo[i] }; }).filter(function (x) { return integralCheio(x.p, v, s); });
    if (ints.length < 2 || !ints.some(function (x) { return x.c.difere; })) return "";
    var ms = ints.map(function (x) { return x.c.A + x.c.B; });
    if (Math.max.apply(null, ms) - Math.min.apply(null, ms) > 0.01) return "";
    var cur = diasCurtos(s, v);
    if (!cur.length) return "";
    var um = cur.length === 1, x = cur[0], abre = um ? dur({ inicio: s.funcionamento[x.d].abre, fim: s.funcionamento[x.d].fecha }) : 0;
    var inicio = um && abre < versaoEf(s, v).jornadaDiariaMax + 0.01
      ? (x.d === "sab" || x.d === "dom" ? "No " : "Na ") + NOME_DIA[x.d].toLowerCase() + " a loja abre só " + horas(abre) + ", então quem trabalha nesse dia faz um turno mais curto (" + horas(x.h) + ")"
      : "O turno é mais curto em " + textoDiasCurtos(cur) + ", então quem trabalha " + (um ? "nesse dia" : "nesses dias") + " faz menos horas na semana";
    return inicio + ". As horas mudam de uma semana para a outra porque o rodízio troca quem pega esse turno; somando as semanas A e B, todo mundo do tempo integral fica com " +
      horas(ms[0]) + " (média de " + horas(ms[0] / 2) + " por semana).";
  }

  function renderAlertas(calc, cus) {
    var li = [];
    calc.erros.forEach(function (e) { li.push('<li class="erro">' + esc(e) + "</li>"); });
    if (!calc.erros.length) li.push('<li class="ok">Jornada, folgas e descanso de 11 h entre um dia e outro estão dentro da lei nesta semana.</li>');
    DIAS.forEach(function (d) {
      var dia = calc.dias[d];
      if (dia.aberto && dia.falta) li.push("<li>" + NOME_DIA[d] + ": " + esc(textoFaixa(dia.faixas)) + " (" + horas(dia.falta) + ").</li>");
    });
    calc.picos.forEach(function (x) {
      var k = normFuncao(x.funcao), tem = state.equipe.filter(function (p) { return normFuncao(p.funcao) === k; }).length;
      var pede = necessidade(state, x.d, x.ini).porFuncao[k] || 0, extra = "";
      // Faltam pessoas com a função na equipe (não é só a escala): contratar sem função não resolve.
      if (tem < pede) extra = " — " + (tem === 0 ? "ninguém da equipe é " : tem === 1 ? "só 1 pessoa da equipe é " : "só " + tem + " pessoas da equipe são ") + x.funcao + ": cadastre mais alguém com essa função ou contrate";
      li.push("<li>" + esc(textoPico(x) + " no horário de pico" + extra) + ".</li>");
    });
    calc.avisos.forEach(function (a) { li.push("<li>" + esc(a) + "</li>"); });
    conflitosPar(state, state.versao, state.semana).forEach(function (x) {
      li.push("<li>" + esc(x.a + " e " + x.b + " folgam no mesmo dia (" + NOME_DIA[x.d].toLowerCase() + ", semana " + state.semana + "), mas foram marcadas para não folgar juntas.") + "</li>");
    });
    if (state.intervalo === "dentro") li.push("<li>O almoço está dentro do turno: na prática cada pessoa trabalha 1 h a menos por dia que a jornada" + esc(lei("intervalo")) + ', e na hora do almoço o balcão fica com uma pessoa a menos sem aparecer nesta conta.<button type="button" class="b ghost sm" data-almoco>Ver a mudança</button></li>');
    // Domingo: no comércio, o descanso precisa cair no domingo ao menos 1 vez a cada 3 semanas.
    if (state.funcionamento.dom) {
      var mu = mulheresSemDomingo(state);
      if (mu.length) li.push('<li class="erro">' + esc(textoMulherDomingo(mu, state)) + "</li>");
      var semDomingo = trabalhaTodoDomingo(state).filter(function (n) { return mu.indexOf(n) < 0; });
      if (semDomingo.length) li.push("<li>" + esc(semDomingo.join(", ")) + (semDomingo.length === 1 ? " trabalha" : " trabalham") + " no domingo nas semanas A e B. No comércio, a folga precisa cair no domingo pelo menos 1 vez a cada 3 semanas" + esc(lei("domingo")) + ": ajuste numa das semanas.</li>");
    }
    // Só quando há gente a mais o dia inteiro (turnos que se cruzam não sobram: tirar alguém abre buraco).
    var sobraDia = DIAS.filter(function (d) {
      var dia = calc.dias[d];
      return dia.aberto && dia.blocos.length && (calc.trabalhandoNoDia[d] || 0) > pessoasNecessarias(state, d) && dia.blocos.every(function (b) { return b.n > b.need; });
    });
    if (sobraDia.length) li.push("<li>" + esc("Sobra gente: " + sobraDia.map(function (d) {
      return NOME_DIA[d].toLowerCase() + " tem " + calc.trabalhandoNoDia[d] + " pessoas para " + pessoasNecessarias(state, d) + " necessárias";
    }).join(", ") + ". A equipe comporta folga extra ou férias sem contratar. Os turnos a mais estão marcados na grade: dá para manter, deixar de reserva ou usar no banco de horas.") + "</li>");
    textosHorasDiferentes(state, calc, calc.ciclo || horasCiclo(state, state.versao)).forEach(function (t) { li.push("<li>" + esc(t) + "</li>"); });
    var ba = state.briefingAplicado;
    if (ba) {
      if (ba.falhou) li.push("<li>" + esc("As restrições do briefing não foram aplicadas automaticamente (dias que não pode, folgas, quem não folga junto). Confira cada pessoa em Equipe, no fim da página.") + "</li>");
      if (ba.aplicado && ba.aplicado.length) li.push("<li>" + esc("Do seu briefing aplicamos: " + ba.aplicado.join("; ") + ". Confira em Equipe.") + "</li>");
      if (ba.naoAplicado && ba.naoAplicado.length) li.push("<li>" + esc("Não consegui aplicar do briefing: " + ba.naoAplicado.join("; ") + ".") + "</li>");
      if (ba.convencao) li.push("<li>" + esc(ba.convencao.length ? "Da convenção aplicamos: " + ba.convencao.join("; ") + ". Confira em Negócio e equipe." : "A convenção coletiva não muda nada que o painel aplica sozinho: vale a CLT. Veja as outras regras em Negócio e equipe.") + "</li>");
      if (ba.convencaoFalhou) li.push("<li>" + esc("Não consegui ler a convenção coletiva do briefing. Anexe de novo em Negócio e equipe.") + "</li>");
    }
    $("#alertas").innerHTML = citar(li.join(""));
  }

  /* ------------------------------------------------------------------ */
  /* Configuração (horário e equipe)                                    */
  /* ------------------------------------------------------------------ */

  function chipsDias(marcados, chave) {
    return '<div class="dias-chk">' + DIAS.map(function (d) {
      return '<label title="' + NOME_DIA[d] + '"><input type="checkbox" data-' + chave + '="' + d + '"' + ((marcados || []).indexOf(d) >= 0 ? " checked" : "") + "><span>" + NOME_DIA_CURTO[d] + "</span></label>";
    }).join("") + "</div>";
  }

  function renderCfg() {
    $("#fNome").value = state.negocio.nome || "";
    $("#fTipo").value = state.negocio.tipo || "";
    var h = "<thead><tr><th>Dia</th><th>Abre?</th><th>Abre</th><th>Fecha</th><th>Pessoas ao mesmo tempo</th></tr></thead><tbody>";
    DIAS.forEach(function (d) {
      var f = state.funcionamento[d];
      h += "<tr><td><b>" + NOME_DIA[d] + '</b></td><td><label class="chk"><input type="checkbox" data-h="aberto" data-d="' + d + '"' + (f ? " checked" : "") + "> aberto</label></td>" +
        '<td><input type="time" step="60" data-h="abre" data-d="' + d + '" value="' + (f ? f.abre : "08:00") + '"' + (f ? "" : " disabled") + "></td>" +
        '<td><input type="time" step="60" data-h="fecha" data-d="' + d + '" value="' + (f ? f.fecha : "18:00") + '"' + (f ? "" : " disabled") + "></td>" +
        '<td><input type="number" min="1" max="50" data-h="pessoas" data-d="' + d + '" value="' + (f ? f.pessoas : 1) + '"' + (f ? "" : " disabled") + "></td></tr>";
    });
    $("#tblHorario").innerHTML = h + "</tbody>";
    $("#fIntervalo").value = String(imin(state));
    $("#fIntervalo").disabled = state.intervalo === "dentro";
    $("#fIntervalo").title = state.intervalo === "dentro" ? "Vale quando o almoço fica fora do turno (veja o aviso nos alertas)." : "";

    var e = "<thead><tr><th>Nome</th><th>Função</th><th>Salário (opcional)</th><th>Horas/semana</th><th>Horas/dia</th><th>Folga fixa</th><th>Não pode trabalhar</th><th></th></tr></thead><tbody>";
    state.equipe.forEach(function (p) {
      e += '<tr data-id="' + p.id + '"><td><input type="text" maxlength="40" data-e="nome" value="' + esc(p.nome) + '"></td>' +
        '<td><input type="text" maxlength="40" data-e="funcao" list="listaFuncoes" value="' + esc(p.funcao) + '"></td>' +
        '<td><input type="number" min="0" step="10" data-e="salario" placeholder="média" value="' + (p.salario || "") + '"></td>' +
        '<td><input type="number" min="0" max="60" step="1" data-e="horas" placeholder="integral" value="' + (p.horas || "") + '"></td>' +
        '<td><input type="number" min="0" max="8.4" step="0.1" data-e="horasDia" placeholder="empresa" value="' + (p.horasDia || "") + '"></td>' +
        '<td><select data-e="folgaFixa"><option value="">rodízio</option>' + DIAS.map(function (d) { return '<option value="' + d + '"' + (p.folgaFixa === d ? " selected" : "") + ">" + NOME_DIA[d] + "</option>"; }).join("") + "</select></td>" +
        '<td>' + chipsDias(p.naoPode, "np") + "</td>" +
        '<td><button type="button" class="x" data-del="' + p.id + '" title="Remover">×</button></td></tr>';
    });
    $("#tblEquipe").innerHTML = e + "</tbody>";
    renderFuncoesPicos();
    renderCct();
  }

  function funcaoEmUsoEm(s, f) {
    var k = normFuncao(f.nome);
    return (k && s.equipe.some(function (p) { return normFuncao(p.funcao) === k; })) || (s.picos || []).some(function (pc) { return pc.funcao === f.id; });
  }
  function funcaoEmUso(f) { return funcaoEmUsoEm(state, f); }

  function renderFuncoesPicos() {
    var fs = state.funcoes || [];
    $("#listaFuncoes").innerHTML = fs.map(function (f) { return '<option value="' + esc(f.nome) + '">'; }).join("");
    $("#tblFuncoes").innerHTML = "<tbody>" + fs.map(function (f) {
      var n = state.equipe.filter(function (p) { return f.nome && normFuncao(p.funcao) === normFuncao(f.nome); }).length, uso = funcaoEmUso(f);
      return '<tr><td><input type="text" maxlength="40" data-fn="' + esc(f.id) + '" value="' + esc(f.nome) + '" placeholder="nome da função"></td><td class="muted sm">' + n + (n === 1 ? " pessoa" : " pessoas") + "</td>" +
        '<td><button type="button" class="x' + (uso ? " x-off" : "") + '" data-fdel="' + esc(f.id) + '"' + (uso ? ' title="Em uso: troque a função das pessoas ou dos horários de pico antes"' : ' title="Remover"') + ">×</button></td></tr>";
    }).join("") + "</tbody>";
    var opc = function (sel) { return '<option value="">qualquer função</option>' + fs.filter(function (f) { return f.nome; }).map(function (f) { return '<option value="' + esc(f.id) + '"' + (f.id === sel ? " selected" : "") + ">" + esc(f.nome) + "</option>"; }).join(""); };
    var ps = state.picos || [];
    $("#tblPicos").innerHTML = (ps.length ? "<thead><tr><th>Dias</th><th>Das</th><th>Às</th><th>Função</th><th>Pessoas</th><th></th></tr></thead>" : "") + "<tbody>" + ps.map(function (pc) {
      return '<tr data-pico="' + esc(pc.id) + '"><td>' + chipsDias(pc.dias, "pd") + "</td>" +
        '<td><input type="time" step="60" data-pk="inicio" value="' + esc(pc.inicio) + '"></td>' +
        '<td><input type="time" step="60" data-pk="fim" value="' + esc(pc.fim) + '"><small class="muted sm noite" data-noite' + (min(pc.fim) > min(pc.inicio) ? " hidden" : "") + '>termina no dia seguinte</small></td>' +
        '<td><select data-pk="funcao">' + opc(pc.funcao) + "</select></td>" +
        '<td><input type="number" min="1" max="50" step="1" data-pk="pessoas" value="' + pc.pessoas + '"></td>' +
        '<td><button type="button" class="x" data-pdel="' + esc(pc.id) + '" title="Remover">×</button></td></tr>';
    }).join("") + "</tbody>";
  }

  /* ------------------------------------------------------------------ */
  /* Edição de uma célula                                               */
  /* ------------------------------------------------------------------ */

  var editando = null;

  function abrirCelula(id, d) {
    var p = state.equipe.filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    var c = celula(state, state.versao, state.semana, id, d);
    var R = versaoEf(state, state.versao);
    var f = state.funcionamento[d];
    editando = { id: id, d: d };
    $("#dlgTitulo").textContent = p.nome + " · " + NOME_DIA[d];
    document.querySelectorAll('#dlgForm input[name=tipo]').forEach(function (r) { r.checked = r.value === c.tipo; });
    var turnos = montarDias(state.funcionamento, regrasMotor(state, state.versao))[d].turnos || [];
    $("#dlgPresets").innerHTML = turnos.map(function (t) {
      return '<button type="button" data-ini="' + hhmm(t.inicio) + '" data-fim="' + hhmm(t.fim) + '" data-rot="' + esc(t.rotulo) + '">' + esc(t.rotulo) + " " + falada(t.inicio) + "–" + falada(t.fim) + "</button>";
    }).join("");
    var padrao = turnos[0] || { inicio: min(f.abre), fim: min(f.abre) + R.jornadaDiariaMax * 60 + (fora(state) ? imin(state) : 0) };
    $("#dlgIni").value = c.tipo === "turno" ? c.inicio : hhmm(padrao.inicio);
    $("#dlgFim").value = c.tipo === "turno" ? c.fim : hhmm(padrao.fim);
    $("#dlgIni").dataset.rot = c.rotulo || "";
    var calc = calcular(state, state.versao, state.semana);
    $("#dlgMais").hidden = !(c.tipo === "turno" && calc.aMais[id + "|" + d]);
    atualizaDlg();
    $("#dlg").showModal();
  }

  function atualizaDlg() {
    var tipo = (document.querySelector("#dlgForm input[name=tipo]:checked") || {}).value;
    $("#dlgTurno").style.display = tipo === "turno" ? "" : "none";
    var c = { inicio: $("#dlgIni").value, fim: $("#dlgFim").value };
    var R = versaoEf(state, state.versao);
    var d = trab(c, state), p = pausaMin(c, state);
    $("#dlgDur").textContent = horas(d) + (p ? " de trabalho + " + (p >= 60 ? hm(p / 60) : p + " min") + " de almoço" : "") + (d > R.jornadaDiariaMax + 2 + 1e-9 ? " · acima do limite de " + horas(R.jornadaDiariaMax + 2) + " por dia" : d > R.jornadaDiariaMax + 1e-9 ? " · " + horas(d - R.jornadaDiariaMax) + " de hora extra" : "") + (!fora(state) && d > 6 ? " · inclui 1 h de intervalo a combinar" : "");
  }

  function salvarCelula() {
    if (!editando) return;
    var snap = JSON.stringify(state), antes = metricas(state);
    var pe = state.equipe.filter(function (x) { return x.id === editando.id; })[0];
    var rot = (pe ? pe.nome : "Pessoa") + " · " + NOME_DIA[editando.d].toLowerCase();
    var tipo = (document.querySelector("#dlgForm input[name=tipo]:checked") || {}).value || "livre";
    var g = state.escalas[state.versao][state.semana];
    g[editando.id] = g[editando.id] || {};
    if (tipo === "turno") {
      var ini = $("#dlgIni").value, fim = $("#dlgFim").value;
      if (!ini || !fim || ini === fim) { toast("Informe a hora de entrada e de saída."); return false; }
      g[editando.id][editando.d] = { tipo: "turno", inicio: ini, fim: fim, rotulo: $("#dlgIni").dataset.rot || "" };
    } else g[editando.id][editando.d] = { tipo: tipo };
    editando = null;
    salvar(); render();
    verificarPiora(snap, antes, "Mudei " + rot);
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* Exportação                                                         */
  /* ------------------------------------------------------------------ */

  function textoCelula(c) {
    if (c.tipo === "turno") { var a = textoAlmoco(c, state); return c.inicio + " às " + c.fim + (a ? " (" + a + ")" : ""); }
    return { folga: "Folga", livre: "Reserva", fechado: "Fechado" }[c.tipo] || "";
  }

  function carregarXlsx() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    return new Promise(function (ok, erro) {
      var s = document.createElement("script");
      s.src = XLSX_URL; s.onload = function () { ok(window.XLSX); }; s.onerror = erro;
      document.head.appendChild(s);
    });
  }

  function baixarPlanilha() {
    toast("Gerando a planilha…");
    carregarXlsx().then(function (X) {
      var wb = X.utils.book_new();
      Object.keys(VERSOES).forEach(function (v) {
        SEMANAS.forEach(function (sem) {
          var calc = calcular(state, v, sem);
          var linhas = [["Escala 5x2 · " + (state.negocio.nome || "") + " · " + VERSOES[v].rotulo + " (" + VERSOES[v].quando + ") · semana " + sem], []];
          linhas.push(["Pessoa", "Função"].concat(DIAS.map(function (d) { return NOME_DIA[d]; })).concat(["Horas na semana"]));
          state.equipe.forEach(function (p, i) {
            linhas.push([calc.pessoas[i].nome, p.funcao || ""].concat(DIAS.map(function (d) { var c = celula(state, v, sem, p.id, d); return textoCelula(c) + (c.tipo === "turno" && calc.aMais[p.id + "|" + d] ? " (a mais)" : ""); })).concat([Math.round(calc.pessoas[i].horas * 10) / 10]));
          });
          linhas.push([]);
          linhas.push(["Horário", ""].concat(DIAS.map(function (d) { var f = state.funcionamento[d]; return f ? f.abre + " às " + f.fecha : "Fechado"; })));
          linhas.push(["Pessoas necessárias", ""].concat(DIAS.map(function (d) { var f = state.funcionamento[d]; return pessoasNecessarias(state, d); })));
          linhas.push(["Pessoas trabalhando", ""].concat(DIAS.map(function (d) { return calc.trabalhandoNoDia[d] || 0; })));
          linhas.push(["Horas descobertas", ""].concat(DIAS.map(function (d) { return calc.dias[d].aberto ? calc.dias[d].falta : 0; })).concat([calc.falta]));
          linhas.push(["Onde falta gente", ""].concat(DIAS.map(function (d) { return calc.dias[d].aberto && calc.dias[d].falta ? textoFaixa(calc.dias[d].faixas) : ""; })));
          var ws = X.utils.aoa_to_sheet(linhas);
          ws["!cols"] = [{ wch: 18 }, { wch: 14 }].concat(DIAS.map(function () { return { wch: 16 }; })).concat([{ wch: 16 }]);
          X.utils.book_append_sheet(wb, ws, VERSOES[v].rotulo.replace(" ", "") + " semana " + sem);
        });
      });

      var lc = [["Custos mensais estimados · " + (state.negocio.nome || "")], [],
        ["Salário médio", Number(state.custos.salario)], ["Custo total do funcionário (× salário)", Number(state.custos.encargos)], ["Adicional de hora extra (%)", Number(state.custos.he)], []];
      Object.keys(VERSOES).forEach(function (v) {
        var calc = calcular(state, v, "A"), cus = custos(state, v, calc);
        lc.push(["Versão " + VERSOES[v].rotulo + " (" + VERSOES[v].quando + "), semana A"]);
        lc.push(["Folha atual da equipe", Math.round(cus.folha)]);
        lc.push(["Horas descobertas por semana", calc.falta]);
        lc.push(["Valor da hora normal", Math.round(cus.valorHora * 100) / 100]);
        if (!cus.ops.length) lc.push(["Custo extra", 0, "tudo coberto"]);
        cus.ops.forEach(function (o) { lc.push([o.titulo + (o.best ? " (mais barata)" : "") + (o.viavel ? "" : " (não resolve)"), Math.round(o.custo), o.txt]); });
        lc.push([]);
      });
      lc.push(["Valores mensais com 4,33 semanas por mês. Exemplo de cálculo; confirme com o seu contador."]);
      var wc = X.utils.aoa_to_sheet(lc);
      wc["!cols"] = [{ wch: 44 }, { wch: 14 }, { wch: 90 }];
      X.utils.book_append_sheet(wb, wc, "Custos");

      X.writeFile(wb, "escala-5x2-" + slug(state.negocio.nome) + ".xlsx");
      toast("Planilha baixada.");
    }).catch(function () { toast("Não foi possível gerar a planilha agora. Tente de novo."); });
  }

  /* ------------------------------------------------------------------ */
  /* Eventos                                                            */
  /* ------------------------------------------------------------------ */

  function ligar() {
    $("#alertas").addEventListener("click", function (e) { if (e.target.closest("[data-almoco]")) abrirAlmoco(); });
    document.querySelectorAll("[data-v]").forEach(function (b) { b.addEventListener("click", function () { state.versao = b.dataset.v; salvar(); render(); }); });
    document.querySelectorAll("[data-s]").forEach(function (b) { b.addEventListener("click", function () { state.semana = b.dataset.s; salvar(); render(); }); });

    $("#grid").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-p][data-d]"); if (b) return abrirCelula(b.dataset.p, b.dataset.d);
      var w = e.target.closest("[data-pessoa]"); if (w) return abrirPessoa(w.dataset.pessoa);
      var dd = e.target.closest("[data-dia]"); if (dd) return abrirDia(dd.dataset.dia);
    });
    $("#dlgForm").addEventListener("change", atualizaDlg);
    $("#dlgForm").addEventListener("input", function (e) { if (e.target.type === "time") $("#dlgIni").dataset.rot = ""; atualizaDlg(); });
    $("#dlgPresets").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      $("#dlgIni").value = b.dataset.ini; $("#dlgFim").value = b.dataset.fim; $("#dlgIni").dataset.rot = b.dataset.rot;
      document.querySelector('#dlgForm input[value=turno]').checked = true;
      atualizaDlg();
    });
    $("#dlgForm").addEventListener("submit", function (e) {
      if (e.submitter && e.submitter.value === "ok" && salvarCelula() === false) e.preventDefault();
    });

    ["cSal", "cEnc", "cHe"].forEach(function (id) {
      $("#" + id).addEventListener("change", function () {
        var k = { cSal: "salario", cEnc: "encargos", cHe: "he" }[id];
        var val = Number($("#" + id).value);
        if (!(val > 0)) return render();
        state.custos[k] = val; salvar(); render();
      });
    });
    $("#opcoes").addEventListener("click", function (e) {
      var b = e.target.closest("[data-acao]"); if (!b) return;
      aplicarPlano();
    });

    $("#fNome").addEventListener("change", function () { state.negocio.nome = $("#fNome").value.trim(); salvar(); render(); });
    $("#fTipo").addEventListener("change", function () { state.negocio.tipo = $("#fTipo").value.trim(); salvar(); });
    $("#tblHorario").addEventListener("change", function (e) {
      var el = e.target, d = el.dataset.d; if (!d) return;
      if (el.dataset.h === "aberto") {
        var tr = el.closest("tr");
        state.funcionamento[d] = el.checked ? { abre: tr.querySelector('[data-h=abre]').value || "08:00", fecha: tr.querySelector('[data-h=fecha]').value || "18:00", pessoas: Number(tr.querySelector('[data-h=pessoas]').value) || 1 } : null;
        renderCfg();
      } else if (state.funcionamento[d]) {
        state.funcionamento[d][el.dataset.h] = el.dataset.h === "pessoas" ? Math.max(1, Number(el.value) || 1) : el.value;
      }
      marcarPendente(); salvar(); render();
    });
    $("#tblEquipe").addEventListener("change", function (e) {
      var tr = e.target.closest("tr[data-id]"); if (!tr) return;
      var p = state.equipe.filter(function (x) { return x.id === tr.dataset.id; })[0]; if (!p) return;
      if (e.target.dataset.np) {
        p.naoPode = Array.prototype.map.call(tr.querySelectorAll("[data-np]:checked"), function (x) { return x.dataset.np; });
        marcarPendente(); salvar(); render(); return;
      }
      var k = e.target.dataset.e;
      p[k] = k === "salario" ? (Number(e.target.value) || null) : k === "horas" ? (Number(e.target.value) > 0 ? Math.min(60, Math.round(Number(e.target.value))) : null) : k === "horasDia" ? horasDiaDe(e.target.value) : e.target.value.trim();
      if (k === "folgaFixa" || k === "horas" || k === "horasDia" || (k === "funcao" && (state.picos || []).length)) marcarPendente();
      if (k === "funcao") { normalizarFuncoesPicos(state); renderFuncoesPicos(); }
      salvar(); render();
    });
    // Funções: renomear (atualiza quem tem a função), adicionar e remover (só sem uso).
    $("#tblFuncoes").addEventListener("change", function (e) {
      var id = e.target.dataset.fn; if (!id) return;
      var f = state.funcoes.filter(function (x) { return x.id === id; })[0]; if (!f) return;
      var novo = e.target.value.trim().slice(0, 40), antigo = f.nome;
      if (!novo) { if (!funcaoEmUso(f)) state.funcoes = state.funcoes.filter(function (x) { return x !== f; }); salvar(); renderCfg(); return; }
      if (state.funcoes.some(function (x) { return x !== f && normFuncao(x.nome) === normFuncao(novo); })) { toast("Já existe uma função com esse nome."); renderFuncoesPicos(); return; }
      state.equipe.forEach(function (p) { if (antigo && normFuncao(p.funcao) === normFuncao(antigo)) p.funcao = novo; });
      f.nome = novo;
      // Atualiza só os nomes na tela (redesenhar a configuração tiraria o foco do próximo campo).
      Array.prototype.forEach.call(document.querySelectorAll('#tblEquipe input[data-e="funcao"]'), function (x) { if (antigo && normFuncao(x.value) === normFuncao(antigo)) x.value = novo; });
      Array.prototype.forEach.call(document.querySelectorAll("#tblPicos option"), function (o) { if (o.value === f.id) o.textContent = novo; });
      $("#listaFuncoes").innerHTML = state.funcoes.map(function (x) { return '<option value="' + esc(x.nome) + '">'; }).join("");
      salvar(); render();
    });
    $("#tblFuncoes").addEventListener("click", function (e) {
      var b = e.target.closest("[data-fdel]"); if (!b) return;
      var f = state.funcoes.filter(function (x) { return x.id === b.dataset.fdel; })[0]; if (!f) return;
      if (funcaoEmUso(f)) {
        var k = normFuncao(f.nome), quem = state.equipe.filter(function (p) { return k && normFuncao(p.funcao) === k; }).map(function (p) { return p.nome; });
        var picos = (state.picos || []).filter(function (pc) { return pc.funcao === f.id; }).length, partes = [];
        if (quem.length) partes.push(quem.length > 3 ? quem.length + " pessoas" : quem.join(", "));
        if (picos) partes.push(picos === 1 ? "1 horário de pico" : picos + " horários de pico");
        return toast("Não dá para remover \"" + f.nome + "\": em uso por " + partes.join(" e ") + ". Troque a função antes.");
      }
      state.funcoes = state.funcoes.filter(function (x) { return x !== f; });
      salvar(); renderCfg();
    });
    $("#btnAddFuncao").addEventListener("click", function () {
      state.funcoes.push({ id: uid(), nome: "" });
      renderFuncoesPicos();
      var ins = document.querySelectorAll("#tblFuncoes input[data-fn]"); if (ins.length) ins[ins.length - 1].focus();
    });
    // Horários de pico: cada mudança vale quando a escala é montada de novo.
    $("#tblPicos").addEventListener("change", function (e) {
      var tr = e.target.closest("tr[data-pico]"); if (!tr) return;
      var pc = state.picos.filter(function (x) { return x.id === tr.dataset.pico; })[0]; if (!pc) return;
      if (e.target.dataset.pd) pc.dias = Array.prototype.map.call(tr.querySelectorAll("[data-pd]:checked"), function (x) { return x.dataset.pd; });
      var k = e.target.dataset.pk;
      if (k === "inicio" || k === "fim") {
        var outro = k === "inicio" ? pc.fim : pc.inicio, val = e.target.value || pc[k];
        if (val === outro) { e.target.value = pc[k]; return toast("O pico precisa terminar depois de começar."); }
        pc[k] = val;
        var noite = tr.querySelector("[data-noite]"); if (noite) noite.hidden = min(pc.fim) > min(pc.inicio);
      }
      if (k === "funcao") pc.funcao = e.target.value;
      if (k === "pessoas") pc.pessoas = Math.max(1, Math.min(50, Math.round(Number(e.target.value) || 1)));
      marcarPendente(); salvar(); render();
    });
    $("#tblPicos").addEventListener("click", function (e) {
      var b = e.target.closest("[data-pdel]"); if (!b) return;
      state.picos = state.picos.filter(function (x) { return x.id !== b.dataset.pdel; });
      marcarPendente(); salvar(); renderCfg(); render();
    });
    $("#btnAddPico").addEventListener("click", function () {
      state.picos = state.picos || [];
      state.picos.push({ id: uid(), dias: [], inicio: "11:00", fim: "14:00", funcao: "", pessoas: 1 });
      renderFuncoesPicos();
    });
    $("#tblEquipe").addEventListener("click", function (e) {
      var b = e.target.closest("[data-del]"); if (!b) return;
      if (state.equipe.length <= 1) return toast("A escala precisa de pelo menos 1 pessoa.");
      state.equipe = state.equipe.filter(function (p) { return p.id !== b.dataset.del; });
      salvar(); renderCfg(); render();
    });
    $("#btnAddPessoa").addEventListener("click", function () {
      var p = { id: uid(), nome: "Pessoa " + (state.equipe.length + 1), funcao: "", salario: null, folgaFixa: "", naoPode: [] };
      state.equipe.push(p);
      marcarPendente(); salvar(); renderCfg(); render();
    });

    // Montar de novo apaga mudanças feitas à mão: pede um segundo clique para confirmar.
    function montarDeNovo(b, texto) {
      if (!b.dataset.conf) {
        b.dataset.conf = "1"; b.textContent = "Clique de novo para confirmar"; b.classList.add("danger");
        setTimeout(function () { delete b.dataset.conf; b.textContent = texto; b.classList.remove("danger"); }, 4000);
        return;
      }
      delete b.dataset.conf; b.textContent = texto; b.classList.remove("danger");
      state.pendente = false;
      gerarTudo(state); salvar(); render();
      $("#regenAviso").textContent = "Refaz as escalas de 42 h e 40 h. As mudanças feitas à mão na grade se perdem.";
      toast("Escalas de 42 h e 40 h montadas de novo.");
    }
    $("#btnRegen").addEventListener("click", function () { montarDeNovo(this, "Montar a escala de novo com estes dados"); if (!this.dataset.conf) window.scrollTo({ top: 0, behavior: "smooth" }); });
    $("#btnRegen2").addEventListener("click", function () { montarDeNovo(this, "Montar a escala de novo"); });
    // Convenção coletiva: lê (IA), mostra as regras e aplica as marcadas, com Desfazer.
    $("#cctConteudo").addEventListener("click", function (e) {
      var b = e.target.closest("[data-cct]"); if (!b) return;
      var acao = b.dataset.cct, err = function (m) { $("#cctErr").textContent = m; $("#cctErr").hidden = !m; }, snap;
      if (acao === "ler") {
        var f = $("#cctArq").files[0], tx = $("#cctTexto").value.trim();
        if (!f && !tx) return err("Escolha o PDF da convenção ou cole o texto.");
        if (erroArquivoCct(f)) return err(erroArquivoCct(f));
        err(""); b.disabled = true; $("#cctStatus").textContent = "Lendo a convenção… pode levar 1 minuto.";
        lerConvencaoIA(f || null, f ? "" : tx).then(function (c) { cctLida = c; renderCct(); })
          .catch(function (x) { b.disabled = false; $("#cctStatus").textContent = ""; err(x.message); });
      } else if (acao === "descartar") { cctLida = null; renderCct(); }
      else if (acao === "aplicar") {
        var tipos = Array.prototype.map.call(document.querySelectorAll("#cctConteudo [data-cct-tipo]:checked"), function (i) { return i.dataset.cctTipo; });
        snap = JSON.stringify(state);
        var feitas = aplicarConvencao(state, cctLida || state.convencao, tipos);
        cctLida = null;
        salvar(); renderCfg(); render();
        desfazerSnap = snap;
        dica("<b>Convenção aplicada.</b> " + esc(feitas.length ? feitas.join("; ") + "." : "Nenhuma regra marcada: vale a CLT.") + " Escalas de 42 h e 40 h montadas de novo.",
          '<button type="button" class="b ghost sm" data-dica="desfazer">Desfazer</button>');
      } else if (acao === "remover") {
        snap = JSON.stringify(state);
        state.regras = { domingoMulher: true }; // tira também jornada e domingo da convenção
        delete state.convencao;
        if (state.briefingAplicado) { delete state.briefingAplicado.convencao; delete state.briefingAplicado.convencaoFalhou; }
        gerarTudo(state); state.pendente = false;
        salvar(); renderCfg(); render();
        desfazerSnap = snap;
        dica("<b>Convenção removida.</b> Volta a valer a CLT: jornada da lei e folga da mulher no domingo a cada 2 semanas. Intervalo, hora extra e salário ficam como estão.",
          '<button type="button" class="b ghost sm" data-dica="desfazer">Desfazer</button>');
      }
    });
    // Intervalo de 1 h ou 2 h: remonta as escalas na hora, com Desfazer.
    $("#fIntervalo").addEventListener("change", function () {
      var novo = Number(this.value) === 120 ? 120 : 60;
      if (novo === imin(state)) return;
      var snap = JSON.stringify(state);
      state.intervaloMin = novo;
      gerarTudo(state); state.pendente = false;
      salvar(); render();
      desfazerSnap = snap;
      dica("<b>Intervalo de " + hm(novo / 60) + ".</b> Escalas de 42 h e 40 h montadas de novo: quem trabalha mais de 6 h por dia tem " + hm(novo / 60) + " de almoço, fora da jornada.",
        '<button type="button" class="b ghost sm" data-dica="desfazer">Desfazer</button>');
    });

    function pdf() { fecharMenu(); toast("Na janela de impressão, escolha “Salvar como PDF”."); setTimeout(function () { window.print(); }, 400); }
    $("#btnPdf").addEventListener("click", pdf);
    $("#btnXlsx").addEventListener("click", baixarPlanilha);

    // Menu lateral (gaveta no celular)
    function fecharMenu() { $("#side").classList.remove("open"); $("#backdrop").classList.remove("on"); }
    $("#menuBtn").addEventListener("click", function () { $("#side").classList.add("open"); $("#backdrop").classList.add("on"); });
    $("#sideClose").addEventListener("click", fecharMenu);
    $("#backdrop").addEventListener("click", fecharMenu);
    document.querySelectorAll(".side-nav a, .side-nav [data-v]").forEach(function (a) { a.addEventListener("click", fecharMenu); });
    $("#navCfg").addEventListener("click", function () { $("#cfg").open = true; });
    ligarPerfil();
    ligarEdicao();
  }

  function sair() {
    fetch(PAINEL.sair, { method: "POST", credentials: "same-origin" }).finally(function () { location.href = PAINEL.login; });
  }

  function copiarLink() {
    var url = linkPessoal();
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { toast("Link copiado. Guarde: ele abre a sua escala em qualquer aparelho."); }, function () { toast("Copie o endereço da barra do navegador."); });
    else toast("Copie o endereço da barra do navegador.");
  }

  /* ------------------------------------------------------------------ */
  /* Perfil e tema                                                      */
  /* ------------------------------------------------------------------ */

  function temaAtual() {
    try { var t = localStorage.getItem("j40h:tema"); return t === "light" || t === "dark" ? t : "system"; } catch (e) { return "system"; }
  }

  function aplicarTema(t) {
    if (t === "light" || t === "dark") document.documentElement.dataset.theme = t;
    else delete document.documentElement.dataset.theme;
    try { if (t === "system") localStorage.removeItem("j40h:tema"); else localStorage.setItem("j40h:tema", t); } catch (e) {}
    document.querySelectorAll("#temas [data-tema]").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.tema === t ? "true" : "false"); });
  }

  function ligarPerfil() {
    var menu = $("#perfilMenu"), btn = $("#perfilBtn");
    function abrir(sim) { menu.hidden = !sim; btn.setAttribute("aria-expanded", sim ? "true" : "false"); }
    btn.addEventListener("click", function (e) { e.stopPropagation(); abrir(menu.hidden); });
    document.addEventListener("click", function (e) { if (!menu.hidden && !e.target.closest(".perfil")) abrir(false); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !menu.hidden) { abrir(false); btn.focus(); } });
    $("#temas").addEventListener("click", function (e) { var b = e.target.closest("[data-tema]"); if (b) aplicarTema(b.dataset.tema); });
    aplicarTema(temaAtual());
    // PDF sempre no tema claro.
    var antes = null;
    window.addEventListener("beforeprint", function () { antes = document.documentElement.dataset.theme || null; document.documentElement.dataset.theme = "light"; });
    window.addEventListener("afterprint", function () { if (antes) document.documentElement.dataset.theme = antes; else delete document.documentElement.dataset.theme; });

    if (PAINEL) {
      $("#pmNome").textContent = PAINEL.usuario.nome || "Minha conta";
      $("#pmEmail").textContent = PAINEL.usuario.email;
      btn.textContent = iniciais(PAINEL.usuario.nome || PAINEL.usuario.email);
      $("#pmLink").hidden = true;
      $("#pmSair").hidden = false;
      $("#pmSair").addEventListener("click", sair);
      $("#btnLink").innerHTML = '<svg class="ic"><use href="#i-logout"/></svg>Sair da conta';
      $("#btnLink").addEventListener("click", sair);
    } else {
      $("#pmEmail").textContent = "Escala salva neste aparelho";
      $("#pmLink").addEventListener("click", function () { abrir(false); copiarLink(); });
      $("#btnLink").addEventListener("click", copiarLink);
    }
  }

  function atualizarPerfil() {
    if (PAINEL) return;
    $("#pmNome").textContent = state.negocio.nome || "Minha escala";
    $("#perfilBtn").textContent = iniciais(state.negocio.nome || "Jornada");
  }

  /* ------------------------------------------------------------------ */
  /* Editar pessoa e dia pela grade                                     */
  /* ------------------------------------------------------------------ */

  var pessoaEd = null, diaEd = null;

  function abrirPessoa(id) {
    var p = id ? state.equipe.filter(function (x) { return x.id === id; })[0] : null;
    pessoaEd = p ? p.id : null;
    $("#dlgPTitulo").textContent = p ? "Editar " + (p.nome || "pessoa") : "Adicionar pessoa";
    $("#pNome").value = p ? p.nome : "Pessoa " + (state.equipe.length + 1);
    $("#pFuncao").value = p ? p.funcao : "";
    $("#pSal").value = p && p.salario ? p.salario : "";
    $("#pHoras").value = p && p.horas ? p.horas : "";
    $("#pHorasDia").value = p && p.horasDia ? p.horasDia : "";
    $("#pFixa").innerHTML = '<option value="">rodízio</option>' + DIAS.map(function (d) { return '<option value="' + d + '"' + (p && p.folgaFixa === d ? " selected" : "") + ">" + NOME_DIA[d] + "</option>"; }).join("");
    $("#pNaoPode").innerHTML = chipsDias(p ? p.naoPode : [], "pnp").replace(/^<div class="dias-chk">|<\/div>$/g, "");
    $("#pSexo").value = p && p.sexo ? p.sexo : "";
    var colegas = state.equipe.filter(function (x) { return !p || x.id !== p.id; }), juntos = p ? p.naoFolgaCom || [] : [];
    $("#pJuntosBox").hidden = !colegas.length;
    $("#pJuntos").innerHTML = colegas.map(function (x) {
      return '<label><input type="checkbox" data-pj="' + esc(x.id) + '"' + (juntos.indexOf(x.id) >= 0 ? " checked" : "") + "><span>" + esc(x.nome || "pessoa") + "</span></label>";
    }).join("");
    $("#pRemover").hidden = !p;
    $("#pRemover").classList.remove("confirma"); $("#pRemover").textContent = "Remover da equipe";
    $("#dlgP").showModal();
  }

  function salvarPessoa() {
    var nome = $("#pNome").value.trim();
    if (!nome) { toast("Escreva o nome da pessoa."); $("#pNome").focus(); return false; }
    var snap = JSON.stringify(state), antes = metricas(state);
    var naoPode = Array.prototype.map.call(document.querySelectorAll("#pNaoPode [data-pnp]:checked"), function (x) { return x.dataset.pnp; });
    var fixa = $("#pFixa").value;
    var juntos = Array.prototype.map.call(document.querySelectorAll("#pJuntos [data-pj]:checked"), function (x) { return x.dataset.pj; });
    var p = pessoaEd ? state.equipe.filter(function (x) { return x.id === pessoaEd; })[0] : null;
    if (!p) {
      p = { id: uid(), nome: nome, funcao: "", salario: null, folgaFixa: "", naoPode: [] };
      state.equipe.push(p);
      marcarPendente();
    } else if (p.folgaFixa !== fixa || p.naoPode.join() !== naoPode.join()) marcarPendente();
    p.nome = nome;
    var funcAntes = p.funcao;
    p.funcao = $("#pFuncao").value.trim();
    if (normFuncao(funcAntes) !== normFuncao(p.funcao) && (state.picos || []).length) marcarPendente();
    normalizarFuncoesPicos(state);
    p.salario = Number($("#pSal").value) || null;
    var hs = Number($("#pHoras").value) > 0 ? Math.min(60, Math.round(Number($("#pHoras").value))) : null;
    if (hs !== (p.horas || null)) { p.horas = hs; marcarPendente(); }
    var hd = horasDiaDe($("#pHorasDia").value);
    if (hd !== (p.horasDia || null)) { p.horasDia = hd; marcarPendente(); }
    p.folgaFixa = fixa;
    p.naoPode = naoPode;
    var sexo = $("#pSexo").value;
    if ((p.sexo || "") !== sexo) { p.sexo = sexo; marcarPendente(); }
    var antesJ = (p.naoFolgaCom || []).slice().sort().join();
    p.naoFolgaCom = juntos;
    state.equipe.forEach(function (q) {
      if (q === p) return;
      var l = (q.naoFolgaCom || []).filter(function (id) { return id !== p.id; });
      if (juntos.indexOf(q.id) >= 0) l.push(p.id);
      q.naoFolgaCom = l;
    });
    if (juntos.slice().sort().join() !== antesJ) marcarPendente();
    salvar(); renderCfg(); render();
    verificarPiora(snap, antes, "Editei " + nome);
  }

  function abrirDia(d) {
    diaEd = d;
    var f = state.funcionamento[d];
    $("#dlgDTitulo").textContent = "Horário de " + NOME_DIA[d].toLowerCase();
    $("#dAberto").checked = !!f;
    $("#dAbre").value = f ? f.abre : "08:00";
    $("#dFecha").value = f ? f.fecha : "18:00";
    $("#dPessoas").value = f ? f.pessoas : 1;
    $("#dCampos").style.display = f ? "" : "none";
    $("#dlgD").showModal();
  }

  function salvarDia() {
    var snap = JSON.stringify(state), m0 = metricas(state);
    var antes = JSON.stringify(state.funcionamento[diaEd] || null);
    if (!$("#dAberto").checked) state.funcionamento[diaEd] = null;
    else {
      if (!$("#dAbre").value || !$("#dFecha").value) { toast("Preencha a hora de abrir e de fechar."); return false; }
      state.funcionamento[diaEd] = { abre: $("#dAbre").value, fecha: $("#dFecha").value, pessoas: Math.max(1, Math.min(50, Number($("#dPessoas").value) || 1)) };
    }
    if (JSON.stringify(state.funcionamento[diaEd]) !== antes) marcarPendente();
    salvar(); renderCfg(); render();
    verificarPiora(snap, m0, "Mudei o horário de " + NOME_DIA[diaEd].toLowerCase());
  }

  /* ------------------------------------------------------------------ */
  /* Métricas, desfazer e Ajuste com IA                                 */
  /* ------------------------------------------------------------------ */

  // Um clique: coloca na escala a saída mais barata de contratar (tempo integral + meio período nos
  // horários que faltam), remonta e mostra o antes e depois em horas e em reais, com Desfazer.
  // A saída "Contratar" (custos) aplicada numa cópia de s: entra a gente a contratar e a escala é montada de novo.
  function comPlano(s, op) {
    var antes = metricas(s), P = op.plano, R = versaoEf(s, s.versao), novo = clone(s);
    for (var i = 0; i < P.n; i++) novo.equipe.push({ id: uid(), nome: "Contratação " + (i + 1), funcao: "a contratar", salario: null, horas: null, folgaFixa: "", naoPode: [] });
    if (P.h) novo.equipe.push({ id: uid(), nome: "Meio período", funcao: "a contratar", salario: null, horas: P.h, folgaFixa: "", naoPode: [] });
    gerarTudo(novo); novo.pendente = false;
    var depois = metricas(novo);
    var txt = (P.n ? P.n + (P.n === 1 ? " pessoa" : " pessoas") + " em tempo integral" + (P.h ? " e " : "") : "") + (P.h ? "1 em meio período de " + P.h + " h por semana" : "") +
      ", na versão de " + R.rotulo + ": folha de " + brl(antes.folha) + " para " + brl(depois.folha) + " por mês.";
    novo.plano = op.economia ? { data: new Date().toLocaleDateString("pt-BR"), versao: s.versao, txt: txt, economia: Math.round(op.economia.valor), base: Math.round(op.economia.base), baseN: op.economia.n } : null;
    return novo;
  }

  function opContratar(s) {
    var op = metricas(s).cus.ops.filter(function (o) { return o.id === "contratar"; })[0];
    return op && op.plano ? op : null;
  }

  function aplicarPlano() {
    var antes = metricas(state), op = opContratar(state);
    if (!op) return;
    var snap = JSON.stringify(state);
    state = comPlano(state, op);
    var depois = metricas(state);
    salvar(); renderCfg(); render();
    desfazerSnap = snap;
    dica("<b>Saída aplicada.</b> Horas sem cobertura: " + horas(antes.falta) + " → <b>" + horas(depois.falta) + "</b> por semana. Folha: " + brl(antes.folha) + " → <b>" + brl(depois.folha) + "/mês</b> (+" + brl(depois.folha - antes.folha) + ")." +
      (op.economia ? " Economia de <b>" + brl(op.economia.valor) + "/mês</b> em relação a contratar só em tempo integral." : "") +
      (depois.falta > 0.01 ? " Ainda faltam " + horas(depois.falta) + ": veja os alertas." : "") +
      " Troque os nomes quando contratar.",
      '<button type="button" class="b ghost sm" data-dica="desfazer">Desfazer</button>');
    try { $("#iaDica").scrollIntoView({ behavior: "smooth", block: "center" }); } catch (e) {}
  }

  // Quem trabalha no domingo nas semanas A e B (nunca folga no domingo no rodízio).
  function trabalhaTodoDomingo(s, v) {
    if (!s.funcionamento.dom) return [];
    v = v || s.versao;
    return s.equipe.filter(function (p) {
      return SEMANAS.every(function (w) { return celula(s, v, w, p.id, "dom").tipo === "turno"; });
    }).map(function (p) { return p.nome; });
  }

  // Mulheres (ou todos, com a convenção de domingo a cada 2 semanas) com turno no domingo nas semanas A e B
  // (a folga precisa cair no domingo a cada 2 semanas).
  function mulheresSemDomingo(s, v) {
    if (!s.funcionamento.dom || !(domMulher(s) || domTodos(s))) return [];
    v = v || s.versao;
    return s.equipe.filter(function (p) {
      return domQuinzenal(s, p) && SEMANAS.every(function (w) { return celula(s, v, w, p.id, "dom").tipo === "turno"; });
    }).map(function (p) { return p.nome; });
  }

  // Dias abertos em que duas pessoas marcadas para não folgar juntas estão de folga (cada par e dia uma vez).
  function conflitosPar(s, v, w) {
    var out = [];
    s.equipe.forEach(function (p, i) {
      (p.naoFolgaCom || []).forEach(function (id) {
        var j = -1;
        s.equipe.forEach(function (q, k) { if (q.id === id) j = k; });
        if (j <= i) return;
        DIAS.forEach(function (d) {
          if (s.funcionamento[d] && celula(s, v, w, p.id, d).tipo === "folga" && celula(s, v, w, id, d).tipo === "folga") out.push({ a: p.nome, b: s.equipe[j].nome, d: d });
        });
      });
    });
    return out;
  }

  function metricas(s) {
    var c = calcular(s, s.versao, s.semana), k = custos(s, s.versao, c);
    var best = k.ops.filter(function (o) { return o.best; })[0];
    var pares = SEMANAS.reduce(function (t, w) { return t + conflitosPar(s, s.versao, w).length; }, 0);
    return { falta: c.falta, erros: c.erros.length, domingo: trabalhaTodoDomingo(s).length, pares: pares, picos: horasPico(c), custo: best ? best.custo : 0, folha: k.folha, calc: c, cus: k };
  }

  function problemas(a, b) {
    var p = [];
    if (b.falta > a.falta + 0.01) p.push("mais " + horas(b.falta - a.falta) + " sem cobertura por semana");
    if (b.erros > a.erros) p.push((b.erros - a.erros) + (b.erros - a.erros === 1 ? " ponto novo fora da lei" : " pontos novos fora da lei"));
    if (b.domingo > a.domingo) p.push((b.domingo - a.domingo) + (b.domingo - a.domingo === 1 ? " pessoa a mais" : " pessoas a mais") + " sem nenhuma folga no domingo nas semanas A e B (Lei 10.101/2000, art. 6º)");
    if (b.pares > a.pares) p.push("mais " + (b.pares - a.pares) + (b.pares - a.pares === 1 ? " folga" : " folgas") + " no mesmo dia de quem não pode folgar junto");
    if ((b.picos || 0) > (a.picos || 0) + 0.01) p.push("mais " + horas(b.picos - (a.picos || 0)) + " de pico sem a função pedida");
    if (b.custo > a.custo + 1) p.push("custo extra sobe " + brl(b.custo - a.custo) + "/mês");
    return p;
  }

  var desfazerSnap = null;
  function desfazer() {
    if (!desfazerSnap) return;
    ia.turnos.forEach(function (t) { if (t.estado === "aplicada" && t.snap === desfazerSnap) t.estado = "desfeita"; });
    state = normalizar(JSON.parse(desfazerSnap)); desfazerSnap = null;
    salvar(); renderCfg(); render();
    $("#iaDica").hidden = true;
    toast("Mudança desfeita.");
  }

  function dica(html, botoes) {
    $("#iaDica").innerHTML = '<div class="txt">' + html + '</div><div class="bts">' + botoes + '<button type="button" class="x" data-dica="fechar" title="Fechar">×</button></div>';
    $("#iaDica").hidden = false;
  }

  // Depois de uma edição à mão: se piorou cobertura, lei ou custo, avisa e oferece desfazer ou pedir à IA.
  function verificarPiora(snap, antes, rotulo) {
    var p = problemas(antes, metricas(state));
    if (!p.length) { $("#iaDica").hidden = true; return false; }
    desfazerSnap = snap;
    var pedido = rotulo + ". Isso causou: " + p.join("; ") + ". Mantendo essa mudança, como resolvo esses problemas?";
    dica("<b>Atenção:</b> essa mudança deixou " + esc(p.join(", ")) + ".",
      '<button type="button" class="b ghost sm" data-dica="desfazer">Desfazer</button>' +
      (PAINEL && PAINEL.ia ? '<button type="button" class="b ia sm" data-dica="ia" data-pedido="' + esc(pedido) + '"><svg class="ic"><use href="#i-spark"/></svg>Pedir sugestão à IA</button>' : ""));
    return true;
  }

  function contextoIA(s) {
    s = s || state;
    var R = versaoEf(s, s.versao), m = metricas(s), c = m.calc, ciclo = horasCiclo(s, s.versao);
    return {
      versao: s.versao, semana: s.semana,
      regras: { jornadaSemanal: R.jornadaSemanal, jornadaDiariaMax: R.jornadaDiariaMax, almocoForaDaJornada: fora(s), intervaloMin: imin(s), folgaNoDomingoACada2SemanasParaTodos: domTodos(s) },
      negocio: s.negocio,
      funcionamento: DIAS.reduce(function (o, d) { var f = s.funcionamento[d]; o[d] = f ? { aberto: true, abre: f.abre, fecha: f.fecha, pessoas: Number(f.pessoas) || 1 } : { aberto: false, abre: "", fecha: "", pessoas: 0 }; return o; }, {}),
      funcoes: (s.funcoes || []).map(function (f) { return f.nome; }),
      picos: picosMotor(s),
      equipe: s.equipe.map(function (p) { return { id: p.id, nome: p.nome, funcao: p.funcao, salario: p.salario || 0, horas: parcial(p, s.versao, s) || jornadaPropria(p, s.versao, s) ? Number(p.horas) || 0 : 0, horasDia: Number(p.horasDia) || 0, folgaFixa: p.folgaFixa || "", naoPode: p.naoPode || [], sexo: p.sexo || "", naoFolgaCom: p.naoFolgaCom || [] }; }),
      custos: s.custos,
      grade: s.equipe.map(function (p, i) {
        return { pessoaId: p.id, nome: p.nome, horasSemana: c.pessoas[i].horas, horasMediaAeB: Math.round(ciclo[i].media * 100) / 100, dias: DIAS.reduce(function (o, d) {
          var x = celula(s, s.versao, s.semana, p.id, d);
          o[d] = x.tipo === "turno" ? x.inicio + "-" + x.fim + (textoAlmoco(x, s) ? " (" + textoAlmoco(x, s) + ")" : "") : x.tipo === "livre" ? "reserva" : x.tipo; return o;
        }, {}) };
      }),
      metricas: {
        horasSemCobertura: c.falta,
        ondeFalta: DIAS.filter(function (d) { return c.dias[d].aberto && c.dias[d].falta; }).map(function (d) { return NOME_DIA[d] + ": " + textoFaixa(c.dias[d].faixas); }),
        pontosForaDaLei: c.erros, avisos: c.avisos, trabalhamDomingoNasSemanasAeB: trabalhaTodoDomingo(s),
        mulheresSemDomingoNasSemanasAeB: mulheresSemDomingo(s),
        paresFolgandoJuntos: conflitosPar(s, s.versao, s.semana).map(function (x) { return x.a + " e " + x.b + " (" + NOME_DIA[x.d].toLowerCase() + ")"; }),
        folhaMes: Math.round(m.folha),
        opcoesDeCusto: m.cus.ops.map(function (o) { return { titulo: o.titulo, custoMes: Math.round(o.custo), resolve: o.viavel, maisBarata: !!o.best, detalhe: o.txt }; })
      }
    };
  }

  // Para a conferência da IA: a grade montada nas semanas A e B, com o que falta e os pontos fora da lei de cada uma.
  function semanasIA(s) {
    var ciclo = horasCiclo(s, s.versao);
    return SEMANAS.reduce(function (o, w) {
      var c = calcular(s, s.versao, w);
      o[w] = {
        grade: s.equipe.map(function (p, i) {
          return { pessoaId: p.id, nome: p.nome, horasSemana: c.pessoas[i].horas, horasMediaAeB: Math.round(ciclo[i].media * 100) / 100, dias: DIAS.reduce(function (q, d) {
            var x = celula(s, s.versao, w, p.id, d);
            q[d] = x.tipo === "turno" ? x.inicio + "-" + x.fim + (textoAlmoco(x, s) ? " (" + textoAlmoco(x, s) + ")" : "") : x.tipo === "livre" ? "reserva" : x.tipo; return q;
          }, {}) };
        }),
        horasSemCobertura: c.falta,
        ondeFalta: DIAS.filter(function (d) { return c.dias[d].aberto && c.dias[d].falta; }).map(function (d) { return NOME_DIA[d] + ": " + textoFaixa(c.dias[d].faixas); }),
        pontosForaDaLei: c.erros,
        paresFolgandoJuntos: conflitosPar(s, s.versao, w).map(function (x) { return x.a + " e " + x.b + " (" + NOME_DIA[x.d].toLowerCase() + ")"; }),
        picosDescobertos: c.picos.map(textoPico)
      };
      return o;
    }, { trabalhamDomingoNasSemanasAeB: trabalhaTodoDomingo(s), mulheresSemDomingoNasSemanasAeB: mulheresSemDomingo(s) });
  }

  var HORA_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

  // Aplica a proposta numa cópia do estado (prévia). Nada é gravado até o cliente aceitar.
  function aplicarProposta(prop, base) {
    base = base || state;
    var s = JSON.parse(JSON.stringify(base));
    var antesEstr = JSON.stringify([s.funcionamento, s.equipe, s.intervaloMin, s.picos]);
    if (prop.intervaloMin === 60 || prop.intervaloMin === 120) s.intervaloMin = prop.intervaloMin;
    DIAS.forEach(function (d) {
      var f = prop.funcionamento && prop.funcionamento[d]; if (!f) return;
      s.funcionamento[d] = f.aberto && HORA_RE.test(f.abre) && HORA_RE.test(f.fecha) && f.abre !== f.fecha
        ? { abre: f.abre, fecha: f.fecha, pessoas: Math.max(1, Math.min(50, Math.round(Number(f.pessoas) || 1))) } : null;
    });
    if (Array.isArray(prop.equipe) && prop.equipe.length) {
      var usados = {};
      s.equipe = prop.equipe.slice(0, 60).map(function (p) {
        var antigo = base.equipe.filter(function (x) { return x.id === p.id && !usados[x.id]; })[0];
        if (antigo) usados[antigo.id] = 1;
        return {
          id: antigo ? antigo.id : uid(), nome: String(p.nome || "").trim().slice(0, 40) || "Pessoa", funcao: String(p.funcao || "").trim().slice(0, 40),
          salario: Number(p.salario) > 0 ? Number(p.salario) : null, horas: Number(p.horas) > 0 ? Math.min(60, Math.round(Number(p.horas))) : null,
          // horasDia ausente na proposta = fica como estava; 0 = jornada da empresa.
          horasDia: p.horasDia == null ? (antigo ? antigo.horasDia || null : null) : horasDiaDe(p.horasDia),
          folgaFixa: DIAS.indexOf(p.folgaFixa) >= 0 ? p.folgaFixa : "",
          naoPode: (p.naoPode || []).filter(function (d) { return DIAS.indexOf(d) >= 0; }),
          // sexo e par: ausentes na proposta = ficam como estavam.
          sexo: p.sexo === "F" || p.sexo === "M" || p.sexo === "" ? p.sexo : (antigo && antigo.sexo) || "",
          naoFolgaCom: Array.isArray(p.naoFolgaCom) ? p.naoFolgaCom.map(String) : ((antigo && antigo.naoFolgaCom) || []).slice()
        };
      });
      // Par que existia e saiu da lista de qualquer um dos dois lados: sai dos dois (senão a simetria o traria de volta).
      base.equipe.forEach(function (a) {
        (a.naoFolgaCom || []).forEach(function (bId) {
          var na = s.equipe.filter(function (x) { return x.id === a.id; })[0], nb = s.equipe.filter(function (x) { return x.id === bId; })[0];
          if (!na || !nb) return;
          if (na.naoFolgaCom.indexOf(bId) < 0 || nb.naoFolgaCom.indexOf(a.id) < 0) {
            na.naoFolgaCom = na.naoFolgaCom.filter(function (id) { return id !== bId; });
            nb.naoFolgaCom = nb.naoFolgaCom.filter(function (id) { return id !== a.id; });
          }
        });
      });
      simetrizarPares(s.equipe);
    }
    if (prop.custos) ["salario", "encargos", "he"].forEach(function (k) { var v = Number(prop.custos[k]); if (v > 0) s.custos[k] = v; });
    // Funções e picos vêm pelo nome da função; nome novo entra no catálogo. Ausentes = ficam como estavam.
    normalizarFuncoesPicos(s);
    // "Caixas" ou "Caíxa" achando "caixa": compara sem acento e sem o plural.
    var parecida = function (nome) { return normFuncao(nome).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/(es|s)$/, ""); };
    var idFuncao = function (nome) {
      nome = String(nome || "").trim().slice(0, 40); if (!nome) return "";
      var f = s.funcoes.filter(function (x) { return normFuncao(x.nome) === normFuncao(nome); })[0] ||
        s.funcoes.filter(function (x) { return parecida(x.nome) === parecida(nome); })[0];
      if (!f) { f = { id: uid(), nome: nome }; s.funcoes.push(f); }
      return f.id;
    };
    var pedidas = Array.isArray(prop.funcoes) ? prop.funcoes.map(idFuncao) : null;
    if (Array.isArray(prop.picos)) {
      var velhos = (s.picos || []).slice();
      s.picos = prop.picos.slice(0, 40).map(function (pc) {
        return { dias: pc.dias, inicio: pc.inicio, fim: pc.fim, funcao: idFuncao(pc.funcao), pessoas: pc.pessoas };
      });
      normalizarFuncoesPicos(s);
      // Pico que voltou igual mantém o id (senão toda proposta pareceria mudar os picos).
      var chave = function (pc) { return JSON.stringify([pc.dias, pc.inicio, pc.fim, pc.funcao, pc.pessoas]); };
      s.picos.forEach(function (pc) {
        for (var j = 0; j < velhos.length; j++) if (velhos[j] && chave(velhos[j]) === chave(pc)) { pc.id = velhos[j].id; velhos[j] = null; return; }
      });
    }
    // Depois de trocar os picos: sai do catálogo o que a IA não listou e ninguém (pessoa ou pico) usa.
    if (pedidas) s.funcoes = s.funcoes.filter(function (f) { return pedidas.indexOf(f.id) >= 0 || funcaoEmUsoEm(s, f); });
    if (prop.remontar) { gerarTudo(s); s.pendente = false; }
    else if (JSON.stringify([s.funcionamento, s.equipe, s.intervaloMin, s.picos]) !== antesEstr) s.pendente = true;
    (prop.celulas || []).forEach(function (c) {
      if (DIAS.indexOf(c.dia) < 0 || !s.equipe.some(function (p) { return p.id === c.pessoaId; })) return;
      var g = s.escalas[s.versao][SEMANAS.indexOf(c.semana) >= 0 ? c.semana : s.semana]; g[c.pessoaId] = g[c.pessoaId] || {};
      if (c.tipo === "turno" && HORA_RE.test(c.inicio) && HORA_RE.test(c.fim) && c.inicio !== c.fim) g[c.pessoaId][c.dia] = { tipo: "turno", inicio: c.inicio, fim: c.fim, rotulo: "" };
      else if (c.tipo === "folga" || c.tipo === "livre") g[c.pessoaId][c.dia] = { tipo: c.tipo };
    });
    return s;
  }

  // Dados do briefing que parecem lidos errado: o dono confirma no card e a resposta vai para a IA,
  // que devolve a proposta corrigida (com antes e depois) para aplicar.
  function duvidas(s) {
    var ok = s.duvidasOk || {}, n = s.equipe.length, lista = [];
    var abertos = DIAS.filter(function (d) { return s.funcionamento[d]; });
    var maxP = abertos.reduce(function (m, d) { return Math.max(m, Number(s.funcionamento[d].pessoas) || 1); }, 0);
    if (n >= 2 && maxP >= n) {
      var dias = abertos.filter(function (d) { return (Number(s.funcionamento[d].pessoas) || 1) >= n; });
      lista.push({
        k: "pessoas:" + maxP + ":" + n,
        txt: "Você pediu <b>" + maxP + " pessoas trabalhando ao mesmo tempo</b> (" + dias.map(function (d) { return NOME_DIA_CURTO[d].toLowerCase(); }).join(", ") + ") e a equipe tem " + n + ". Com 2 folgas por semana para cada um, isso nunca fecha: é por isso que sobram horas sem cobertura. " + maxP + " é o total da equipe ou quantas precisam estar na loja juntas?",
        ex: "Ex.: são " + n + " no total. Normalmente ficam " + Math.max(1, Math.round(n / 2)) + " ao mesmo tempo, e no domingo 2.",
        pre: "Correção do número de pessoas ao mesmo tempo. O painel perguntou: \"Você pediu " + maxP + " pessoas trabalhando ao mesmo tempo e a equipe tem " + n + ". É o total da equipe ou quantas precisam estar juntas?\" Minha resposta: ",
        chips: []
      });
    }
    var maxPico = abertos.reduce(function (m, d) { return Math.max(m, pessoasNecessarias(s, d)); }, 0);
    if (n >= 2 && maxPico > maxP && maxPico >= n) {
      var diasP = abertos.filter(function (d) { return pessoasNecessarias(s, d) >= n; });
      lista.push({
        k: "pico:" + maxPico + ":" + n,
        txt: "Um horário de pico pede <b>" + maxPico + " pessoas trabalhando ao mesmo tempo</b> (" + diasP.map(function (d) { return NOME_DIA_CURTO[d].toLowerCase(); }).join(", ") + ") e a equipe tem " + n + ". Com folgas e almoço, isso não fecha. São mesmo " + maxPico + " pessoas juntas nesse horário?",
        ex: "Ex.: no pico ficam " + Math.max(1, n - 2) + " pessoas juntas.",
        pre: "Correção do horário de pico. O painel perguntou: \"Um horário de pico pede " + maxPico + " pessoas ao mesmo tempo e a equipe tem " + n + ". São mesmo " + maxPico + " juntas?\" Minha resposta: ",
        chips: []
      });
    }
    var juntos = s.equipe.filter(function (p) { return !p.funcao && /\S\s+\S/.test(p.nome); });
    if (n >= 2 && juntos.length >= Math.ceil(n / 2)) {
      lista.push({
        k: "funcao:" + juntos.length,
        txt: "A função parece ter vindo junto do nome (ex.: <b>" + esc(juntos[0].nome) + "</b>). Separando, a escala mostra quem cobre cada setor.",
        ex: "Ex.: separe nome e função de todos. Caixa e açougue precisam de alguém o dia todo.",
        pre: "",
        chips: ["Separe o nome e a função de cada pessoa da equipe, sem mudar mais nada"]
      });
    }
    return lista.filter(function (x) { return !ok[x.k]; });
  }

  function renderDuvidas() {
    var box = $("#duvidas");
    var l = PAINEL && PAINEL.ia ? duvidas(state) : [];
    if (!l.length) { box.hidden = true; box.innerHTML = ""; return; }
    var d = l[0];
    if (box.dataset.k === d.k && !box.hidden) return; // não apaga o que o dono está digitando
    box.dataset.k = d.k;
    box.innerHTML = '<h3><svg class="ic"><use href="#i-spark"/></svg>Confirme um ponto com a IA</h3>' +
      "<p>" + d.txt + "</p>" +
      (d.chips.length ? '<div class="ia-chips">' + d.chips.map(function (c) { return '<button type="button" data-duv-chip="' + esc(c) + '">' + esc(c) + "</button>"; }).join("") + "</div>" : "") +
      '<textarea id="duvTxt" rows="2" maxlength="600" placeholder="' + esc(d.ex) + '"></textarea>' +
      '<div class="bts">' + (l.length > 1 ? '<span class="cont">1 de ' + l.length + " pontos</span>" : "") +
      '<button type="button" class="b ghost sm" data-duv="ok">Está certo assim</button>' +
      '<button type="button" class="b sm" data-duv="enviar"><svg class="ic"><use href="#i-spark"/></svg>Corrigir com a IA</button></div>';
    box.hidden = false;
  }

  function responderDuvida(texto) {
    var d = duvidas(state)[0]; if (!d) return;
    texto = String(texto || "").trim();
    if (!texto) { toast("Escreva a resposta para a IA."); $("#duvTxt").focus(); return; }
    abrirIA(d.pre + texto);
    enviarIA();
  }

  // Ajuste com IA em formato de conversa: cada pedido vira um turno com as etapas que a IA percorre
  // (ler a escala, montar a proposta, conferir a grade montada, comparar) e o cartão da proposta.
  // A conversa fica na memória enquanto a página está aberta.
  var ia = { turnos: [], ocupado: false, saldo: null, perguntas: null, seq: 0, relogio: null };

  function abrirIA(pedido) {
    if (pedido) $("#iaPedido").value = pedido;
    renderFio();
    carregarSaldo();
    if (!$("#dlgIA").open) $("#dlgIA").showModal();
    autoAltura();
    setTimeout(function () { $("#iaPedido").focus(); rolarFim(); }, 50);
  }

  function sugestoesIA() {
    var m = metricas(state), sug = [];
    if (m.falta > 0.01) sug.push("Cobrir os horários descobertos sem contratar ninguém");
    if (m.erros) sug.push("Corrigir os pontos fora da lei");
    sug.push("Reduzir o custo da escala");
    if (state.equipe[0]) sug.push((state.equipe[0].nome || "Ana") + " não pode trabalhar aos sábados");
    sug.push("Equilibrar quem folga no fim de semana");
    // Perguntas (grátis): a IA explica sem mudar nada.
    if (m.falta > 0.01) sug.push("Por que faltam " + horas(m.falta) + " sem cobertura?");
    sug.push("Quem trabalha no sábado?");
    sug.push("Posso dar folga para todos no domingo?");
    return sug;
  }

  function tempo(ms) { var s = Math.max(1, Math.round(ms / 1000)); return s < 60 ? s + "s" : Math.floor(s / 60) + "min " + (s % 60) + "s"; }

  function passo(t, k, tit, det, st) {
    var p = t.passos.filter(function (x) { return x.k === k; })[0];
    if (!p) { p = { k: k, t0: Date.now() }; t.passos.push(p); }
    else if (p.st === "fila") p.t0 = Date.now(); // o tempo conta de quando a etapa começa, não de quando entrou na fila
    p.tit = tit; p.det = det; p.st = st;
    if (st !== "rodando" && !p.ms) p.ms = Date.now() - p.t0;
    return p;
  }

  function htmlPassos(t) {
    var rodando = t.estado === "rodando";
    var feitos = t.passos.filter(function (p) { return p.st !== "fila"; }).length;
    var tit = rodando
      ? '<span class="spin" style="width:13px;height:13px;border-width:2px"></span>Trabalhando · <span data-rel="' + t.t0 + '">' + tempo(Date.now() - t.t0) + "</span>"
      : '<svg class="ic" style="width:14px;height:14px"><use href="#i-check"/></svg>' + feitos + (feitos === 1 ? " etapa" : " etapas") + " · " + tempo(t.ms || 0);
    var lis = t.passos.map(function (p) {
      var ic = p.st === "ok" ? '<svg class="ic"><use href="#i-check"/></svg>' : p.st === "erro" ? '<svg class="ic"><use href="#i-x"/></svg>' : "";
      var tt = p.st === "rodando" ? '<span class="t" data-rel="' + p.t0 + '">' + tempo(Date.now() - p.t0) + "</span>" : p.ms > 900 ? '<span class="t">' + tempo(p.ms) + "</span>" : "<span></span>";
      return '<li class="passo ' + p.st + '"><span class="st">' + ic + "</span><div><b>" + esc(p.tit) + "</b>" + (p.det ? "<small>" + esc(p.det) + "</small>" : "") + "</div>" + tt + "</li>";
    }).join("");
    return '<details class="passos" data-turno="' + t.id + '"' + (t.aberto ? " open" : "") + "><summary>" + tit + "</summary><ol>" + lis + "</ol></details>";
  }

  function htmlCartao(t) {
    var r = t.resultado, a = t.antes, b = t.depois, h = "";
    if ((r.mudancas || []).length) h += '<p class="rot">O que muda</p><ul class="ia-mud">' + r.mudancas.map(function (x) { return "<li>" + citar(esc(x)) + "</li>"; }).join("") + "</ul>";
    var linha = function (rot, va, vb, fmt, menorMelhor) {
      var cls = Math.abs(vb - va) < 0.01 ? "" : (vb < va) === menorMelhor ? "melhor" : "pior";
      return "<tr><td>" + rot + "</td><td>" + fmt(va) + '</td><td class="' + cls + '">' + fmt(vb) + "</td></tr>";
    };
    h += '<p class="rot">Antes e depois</p><table class="ia-comp"><thead><tr><th></th><th>Hoje</th><th>Com a proposta</th></tr></thead><tbody>' +
      linha("Horas sem cobertura/semana", a.falta, b.falta, horas, true) +
      linha("Pontos fora da lei", a.erros, b.erros, String, true) +
      linha("Custo extra para cobrir (mês)", a.custo, b.custo, brl, true) +
      linha("Folha da equipe (mês)", a.folha, b.folha, brl, true) + "</tbody></table>";
    var avisos = (r.avisos || []).concat(t.problemas.length ? ["A proposta deixa " + t.problemas.join(", ") + "."] : []);
    if (avisos.length) h += '<div class="ia-avisos"><b>Atenção</b><ul>' + avisos.map(function (x) { return "<li>" + citar(esc(x)) + "</li>"; }).join("") + "</ul></div>";
    if (t.previa.pendente) h += '<p class="muted sm">A grade atual fica como está; depois de aplicar, use “Montar a escala de novo” para redistribuir os turnos.</p>';
    var pe = "";
    if (t.estado === "pendente") {
      pe = '<div class="prop-acts">' + (ia.ocupado ? "" : '<button class="b ghost sm" type="button" data-ia="descartar" data-t="' + t.id + '">Descartar</button>' +
        (t.piorou ? '<button class="b ghost sm" type="button" data-ia="melhorar" data-t="' + t.id + '"><svg class="ic"><use href="#i-spark"/></svg>Pedir alternativa melhor</button>' : "") +
        '<button class="b sm" type="button" data-ia="aplicar" data-t="' + t.id + '"><svg class="ic"><use href="#i-check"/></svg>Aplicar na escala</button>') + "</div>";
    } else if (t.estado === "aplicada") {
      pe = '<div class="prop-est aplicada"><svg class="ic"><use href="#i-check"/></svg>Aplicada na escala' +
        (desfazerSnap && desfazerSnap === t.snap ? '<button class="b ghost sm" type="button" data-ia="desfazer" data-t="' + t.id + '">Desfazer</button>' : "") + "</div>";
    } else {
      pe = '<div class="prop-est fora">' + ({ descartada: "Descartada", fora: "Substituída pelo pedido seguinte", desfeita: "Aplicada e depois desfeita" }[t.estado] || "") + "</div>";
    }
    return '<div class="prop"><div class="prop-c">' + h + "</div>" + pe + "</div>";
  }

  // Texto livre da IA: parágrafos por linha em branco ou quebra, e linhas com "- " viram lista.
  function paragrafos(txt) {
    var h = "", lista = [];
    var fecha = function () { if (lista.length) { h += '<ul>' + lista.map(function (x) { return "<li>" + x + "</li>"; }).join("") + "</ul>"; lista = []; } };
    String(txt).split(/\n+/).forEach(function (l) {
      l = l.trim(); if (!l) return;
      var item = /^[-•*]\s+/.test(l);
      var html = citar(esc(l.replace(/^[-•*]\s+/, ""))).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
      if (item) lista.push(html); else { fecha(); h += "<p>" + html + "</p>"; }
    });
    fecha();
    return h;
  }

  function htmlMeta(t) {
    var p = [];
    if (t.estado === "resposta") {
      if (t.pergunta && t.pergunta.gratis) {
        var livres = ia.perguntas ? Math.max(0, ia.perguntas.limite - ia.perguntas.usadas) : null;
        p.push('<svg class="ic"><use href="#i-zap"/></svg><span class="gratis">Pergunta grátis</span>' + (livres !== null ? " · restam " + livres + " hoje" : ""));
      } else if (t.gasto === 1) p.push('<svg class="ic"><use href="#i-zap"/></svg>Usou 1 pedido: as perguntas grátis de hoje acabaram');
      if (t.anotou) p.push("· A IA guardou o que você contou sobre o negócio");
      return p.length ? '<div class="msg-meta">' + p.join(" ") + "</div>" : "";
    }
    if (t.gasto === 1) p.push('<svg class="ic"><use href="#i-zap"/></svg>Usou 1 pedido');
    else if (t.gasto === 0) p.push('<svg class="ic"><use href="#i-zap"/></svg><span class="gratis">Sem custo</span>');
    if (t.anotou) p.push("· A IA guardou o que você contou sobre o negócio para os próximos pedidos");
    return p.length ? '<div class="msg-meta">' + p.join(" ") + "</div>" : "";
  }

  function htmlTurno(t) {
    var h = '<div class="msg-eu">' + esc(t.mostrar) + "</div>";
    h += '<div class="msg-ia"><span class="chat-av"><svg class="ic"><use href="#i-spark"/></svg></span><div class="msg-ia-c">' + htmlPassos(t);
    if (t.estado === "resposta") {
      h += '<div class="msg-resp">' + paragrafos(t.resultado.resposta || t.resultado.resumo || "") + "</div>";
      if (t.resultado.sugestao && !ia.ocupado) h += '<div class="msg-sug"><span>Quer que eu monte essa mudança?</span><button class="b ghost sm" type="button" data-ia="sugestao" data-t="' + t.id + '"><svg class="ic"><use href="#i-spark"/></svg>' + esc(t.resultado.sugestao) + "</button></div>";
      h += htmlMeta(t);
    } else if (t.estado === "erro") {
      h += '<p class="msg-txt">' + esc(t.erro) + "</p>" + (ia.ocupado ? "" : '<div><button class="b ghost sm" type="button" data-ia="repetir" data-t="' + t.id + '">Tentar de novo</button></div>');
    } else if (t.resultado) {
      h += '<p class="msg-txt">' + citar(esc(t.resultado.resumo || "")) + "</p>";
      if (t.estado !== "naoEntendeu") h += htmlCartao(t);
      h += htmlMeta(t);
    }
    return h + "</div></div>";
  }

  function renderFio() {
    var fio = $("#iaFio");
    if (!ia.turnos.length) {
      fio.innerHTML = '<div class="chat-vazio"><span class="chat-av"><svg class="ic"><use href="#i-spark"/></svg></span><h4>O que você quer mudar na escala?</h4>' +
        "<p>Escreva do seu jeito. A IA monta uma proposta, confere a escala que ficou montada e mostra o que muda no custo e na cobertura. Nada muda sem você aprovar.</p>" +
        '<div class="ia-chips">' + sugestoesIA().map(function (x) { return '<button type="button" data-sug="' + esc(x) + '">' + esc(x) + "</button>"; }).join("") + "</div></div>";
    } else fio.innerHTML = ia.turnos.map(htmlTurno).join("");
    $("#iaNova").hidden = !ia.turnos.length || ia.ocupado;
    $("#iaEnviar").disabled = ia.ocupado;
  }
  function rolarFim() { var f = $("#iaFio"); f.scrollTop = f.scrollHeight; }
  function atualizar() { renderFio(); rolarFim(); }
  function autoAltura() { var el = $("#iaPedido"); el.style.height = "auto"; el.style.height = Math.min(160, el.scrollHeight) + "px"; }

  // Saldo de pedidos à IA (só no painel com conta). O servidor é quem manda: aqui só se mostra,
  // no topo, no menu do perfil e embaixo da caixa de texto do chat.
  var iaRecarga = "";
  function mostrarSaldo(n, recarga, perguntas) {
    if (typeof recarga === "string") iaRecarga = recarga;
    if (perguntas && typeof perguntas.limite === "number") {
      ia.perguntas = perguntas;
      var livres = Math.max(0, perguntas.limite - perguntas.usadas);
      $("#iaRegra").textContent = "Mudança usa 1 pedido · " + (livres ? livres + (livres === 1 ? " pergunta grátis" : " perguntas grátis") + " hoje" : "perguntas grátis de hoje acabaram");
    }
    if (typeof n !== "number") return;
    var q = Math.max(0, n), nivel = q === 0 ? "zero" : q <= 2 ? "baixo" : "";
    ia.saldo = q;
    var chip = $("#credChip");
    chip.hidden = false; chip.className = "cred-chip " + nivel; $("#credChipN").textContent = q;
    chip.title = q + (q === 1 ? " pedido restante" : " pedidos restantes") + " para o ajuste com IA";
    var el = $("#iaSaldo");
    el.className = "cred " + nivel;
    $("#iaSaldoTxt").innerHTML = q + (q === 1 ? " pedido restante" : " pedidos restantes") +
      (q <= 3 && iaRecarga ? '<a href="' + esc(iaRecarga) + '" target="_blank" rel="noopener">Recarregar</a>' : "");
    $("#pmCred").hidden = false; $("#pmCredN").textContent = q;
    var rec = $("#pmCredRec"); rec.hidden = !iaRecarga; if (iaRecarga) rec.href = iaRecarga;
    var barra = $("#pmCredBarra"); barra.style.width = Math.min(100, q / Math.max(10, q) * 100) + "%"; barra.className = nivel ? "baixo" : "";
  }
  function carregarSaldo() {
    fetch(PAINEL.ia + "/saldo", { credentials: "same-origin" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j) mostrarSaldo(j.saldo, j.recarga, j.perguntas); })
      .catch(function () {});
  }

  function semCredito(j) {
    mostrarSaldo(j.saldo, j.recarga, j.perguntas);
    var a = document.querySelector('#dlgSemCredito [data-sc="recarregar"]');
    a.hidden = !iaRecarga;
    if (iaRecarga) a.href = iaRecarga;
    $("#dlgSemCredito").showModal();
  }

  function chamarIA(corpo) {
    return fetch(PAINEL.ia, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, status: r.status, j: j }; }); });
  }

  function resumoEscala() {
    var abertos = DIAS.filter(function (d) { return state.funcionamento[d]; }).length;
    return state.equipe.length + (state.equipe.length === 1 ? " pessoa" : " pessoas") + " · " + abertos + " dias abertos · jornada de " + versaoEf(state, state.versao).jornadaSemanal + " h";
  }

  // 1ª chamada: a proposta. Se ela muda a grade, 2ª chamada: a IA confere a escala que o painel montou de
  // verdade (semanas A e B) e corrige o que não ficou como o dono pediu. O texto mostrado é o da conferência.
  // origem: o turno cuja proposta a IA deve melhorar (botão "Pedir alternativa melhor").
  function enviarIA(origem) {
    if (ia.ocupado) return;
    var pedido = origem ? origem.pedido : $("#iaPedido").value.trim();
    if (!pedido) { toast("Escreva o que você quer mudar."); $("#iaPedido").focus(); return; }
    var anterior = origem ? { proposta: origem.resultado.proposta, avisosDaIA: origem.resultado.avisos, problemasMedidos: origem.problemas,
      metricasComAProposta: { horasSemCobertura: origem.depois.falta, pontosForaDaLei: origem.depois.calc.erros, custoExtraMes: Math.round(origem.depois.custo), folhaMes: Math.round(origem.depois.folha) } } : undefined;
    var substituidos = ia.turnos.filter(function (x) { return x.estado === "pendente"; });
    substituidos.forEach(function (x) { x.estado = "fora"; });
    var t = { id: ++ia.seq, pedido: pedido, mostrar: origem ? "Quero uma alternativa que resolva os avisos da proposta anterior." : pedido,
      estado: "rodando", passos: [], t0: Date.now(), aberto: true, saldoAntes: ia.saldo };
    ia.turnos.push(t);
    if (!origem) { $("#iaPedido").value = ""; autoAltura(); }
    passo(t, "ler", "Lendo a sua escala", resumoEscala(), "ok");
    passo(t, "proposta", origem ? "Montando uma alternativa" : "Analisando o seu pedido", "Lê a escala, a equipe, a memória do negócio e as regras da CLT", "rodando");
    passo(t, "conferir", "Conferir a escala montada", "", "fila");
    passo(t, "medir", "Comparar antes e depois", "", "fila");
    ia.ocupado = true; atualizar();
    ia.relogio = setInterval(function () {
      document.querySelectorAll("#iaFio [data-rel]").forEach(function (el) { el.textContent = tempo(Date.now() - Number(el.dataset.rel)); });
    }, 1000);
    chamarIA({ pedido: pedido, contexto: contextoIA(), anterior: anterior, historico: origem ? origem.historico : undefined })
      .then(function (x) {
        if (x.status === 401) { location.href = PAINEL.login; return; }
        if (x.status === 402 && x.j.semCredito) {
          // Nada foi cobrado: o turno sai da conversa e o texto volta para a caixa, para mandar depois da recarga.
          ia.turnos = ia.turnos.filter(function (z) { return z !== t; });
          if (!origem) { $("#iaPedido").value = pedido; autoAltura(); }
          fim(t, "semCredito");
          return semCredito(x.j);
        }
        if (!x.ok || !x.j.resultado) { passo(t, "proposta", "A IA não respondeu", "", "erro"); t.erro = x.j.erro || "A IA não respondeu. Tente de novo."; return fim(t, "erro"); }
        var r1 = x.j.resultado, p1 = r1.proposta || {};
        t.historico = x.j.historico; t.anotou = !!x.j.anotou; t.rodada = x.j.rodada;
        mostrarSaldo(x.j.saldo, undefined, x.j.perguntas);
        // Pergunta: a IA só responde, sem proposta para conferir nem aplicar.
        if (r1.tipo === "resposta" && r1.entendeu !== false) {
          passo(t, "proposta", "Pergunta respondida", "Sem mudar nada na escala", "ok");
          t.passos = t.passos.filter(function (p) { return p.k === "ler" || p.k === "proposta"; });
          t.resultado = r1; t.pergunta = x.j.pergunta || { gratis: false };
          // Uma pergunta não substitui a proposta que estava esperando: ela volta a poder ser aplicada.
          substituidos.forEach(function (z) { if (z.estado === "fora") z.estado = "pendente"; });
          return fim(t, "resposta");
        }
        var nm = (r1.mudancas || []).length;
        passo(t, "proposta", origem ? "Alternativa montada" : "Proposta montada", r1.entendeu === false ? "Não ficou claro o que mudar" : nm + (nm === 1 ? " mudança" : " mudanças"), "ok");
        if (r1.entendeu === false || (!p1.remontar && !(p1.celulas || []).length && !aplicarProposta(p1).pendente)) {
          t.passos = t.passos.filter(function (p) { return p.k !== "conferir"; });
          return concluir(t, r1);
        }
        var previa1 = aplicarProposta(p1);
        passo(t, "conferir", "Conferindo a escala montada", "Monta a grade das semanas A e B e confere se ficou como você pediu", "rodando");
        atualizar();
        return chamarIA({ pedido: pedido, contexto: contextoIA(), historico: t.historico, rodada: t.rodada, conferir: {
          suaPropostaAnterior: { resumo: r1.resumo, mudancas: r1.mudancas, avisos: r1.avisos },
          equipeDepois: previa1.equipe.map(function (p) { return { id: p.id, nome: p.nome, horas: parcial(p, previa1.versao, previa1) ? Number(p.horas) : 0, folgaFixa: p.folgaFixa || "", naoPode: p.naoPode || [] }; }),
          semanas: semanasIA(previa1)
        } }).then(function (y) {
          if (y.status === 401) { location.href = PAINEL.login; return; }
          mostrarSaldo(y.j && y.j.saldo, undefined, y.j && y.j.perguntas);
          if (!y.ok || !y.j.resultado || y.j.resultado.entendeu === false) {
            passo(t, "conferir", "Não deu para conferir", "Confira a grade antes de aplicar", "erro");
            r1.avisos = (r1.avisos || []).concat(["Não deu para conferir a escala montada com a proposta. Confira a grade antes de aplicar."]);
            return concluir(t, r1);
          }
          var r2 = y.j.resultado, extra = ((r2.proposta || {}).celulas || []);
          passo(t, "conferir", "Escala conferida", extra.length ? "Corrigiu " + extra.length + (extra.length === 1 ? " ponto da grade" : " pontos da grade") : "Tudo como você pediu, nada a corrigir", "ok");
          // A proposta final reproduz a prévia conferida: a 1ª (com remontar) e depois as células da conferência.
          concluir(t, { entendeu: true, resumo: r2.resumo, mudancas: (r2.mudancas || []).length ? r2.mudancas : r1.mudancas, avisos: r2.avisos || [],
            proposta: Object.assign({}, p1, { celulas: (p1.celulas || []).concat(extra) }), conferida: true });
        });
      })
      .catch(function () {
        t.passos.forEach(function (p) { if (p.st === "rodando") { p.st = "erro"; p.ms = Date.now() - p.t0; } });
        t.erro = "Sem conexão com a IA. Tente de novo."; fim(t, "erro");
      });
  }

  function concluir(t, r) {
    t.resultado = r;
    if (r.entendeu !== false) {
      t.previa = aplicarProposta(r.proposta || {});
      t.antes = metricas(state); t.depois = metricas(t.previa);
      t.problemas = problemas(t.antes, t.depois);
      t.piorou = t.problemas.length > 0 || (r.avisos || []).length > 0;
      var dc = t.depois.custo - t.antes.custo, df = t.depois.falta - t.antes.falta;
      passo(t, "medir", "Comparado antes e depois",
        (Math.abs(df) < 0.01 ? "Cobertura igual" : df < 0 ? "Cobre " + horas(-df) + " a mais" : "Descobre " + horas(df)) + " · " +
        (Math.abs(dc) < 1 ? "custo igual" : dc < 0 ? brl(-dc) + "/mês a menos" : brl(dc) + "/mês a mais"), "ok");
    } else t.passos = t.passos.filter(function (p) { return p.k !== "medir"; });
    fim(t, r.entendeu === false ? "naoEntendeu" : "pendente");
  }

  function fim(t, estado) {
    t.passos = t.passos.filter(function (p) { return p.st !== "fila"; });
    t.estado = estado; t.ms = Date.now() - t.t0; t.aberto = false;
    if (typeof t.saldoAntes === "number" && typeof ia.saldo === "number" && estado !== "semCredito" && estado !== "erro") t.gasto = Math.max(0, t.saldoAntes - ia.saldo);
    clearInterval(ia.relogio); ia.ocupado = false;
    atualizar();
    if (estado !== "semCredito") $("#iaPedido").focus();
  }

  // Depois de aplicar a proposta: a tela rola até a grade, as pessoas e dias que mudaram acendem um a um
  // e os indicadores do topo pulsam, para o dono ver onde a escala mudou.
  function animarMudancas(antes, depois) {
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var v = depois.versao, sem = depois.semana;
    var ga = (antes.escalas[v] || {})[sem] || {}, gb = (depois.escalas[v] || {})[sem] || {};
    var mudou = [];
    depois.equipe.forEach(function (p) {
      DIAS.forEach(function (d) {
        if (JSON.stringify((ga[p.id] || {})[d] || null) !== JSON.stringify((gb[p.id] || {})[d] || null)) mudou.push([p.id, d]);
      });
    });
    var grade = $("#grid");
    if (grade) grade.closest(".grid-box").scrollIntoView({ behavior: "smooth", block: "center" });
    document.querySelectorAll("#kpis .kpi").forEach(function (k, i) {
      k.classList.remove("kpi-pulsa"); void k.offsetWidth;
      k.style.animationDelay = i * 80 + "ms"; k.classList.add("kpi-pulsa");
    });
    var els = [];
    mudou.forEach(function (m) { document.querySelectorAll('#grid [data-p="' + m[0] + '"][data-d="' + m[1] + '"]').forEach(function (el) { els.push(el); }); });
    // Ordem de leitura da grade: de cima para baixo, da esquerda para a direita.
    els.sort(function (a, b) { var ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return ra.top - rb.top || ra.left - rb.left; });
    els.slice(0, 80).forEach(function (el, i) {
      el.classList.remove("mudou"); void el.offsetWidth;
      el.style.animationDelay = 250 + Math.min(i * 45, 1800) + "ms";
      el.classList.add("mudou");
      el.addEventListener("animationend", function () { el.classList.remove("mudou"); el.style.animationDelay = ""; }, { once: true });
    });
    if (mudou.length) toast(mudou.length + (mudou.length === 1 ? " dia mudou na escala" : " dias mudaram na escala") + " (destacados na grade)");
  }

  function turnoDe(el) { var id = Number(el.dataset.t); return ia.turnos.filter(function (x) { return x.id === id; })[0]; }

  function ligarIA() {
    if (!PAINEL || !PAINEL.ia) return;
    $("#btnIA").hidden = false;
    $("#btnIA").addEventListener("click", function () { abrirIA(""); });
    $("#credChip").addEventListener("click", function () { abrirIA(""); });
    $("#iaFechar").addEventListener("click", function () { $("#dlgIA").close(); });
    $("#iaNova").addEventListener("click", function () { if (ia.ocupado) return; ia.turnos = []; renderFio(); $("#iaPedido").focus(); });
    $("#iaEnviar").addEventListener("click", function () { enviarIA(); });
    $("#iaPedido").addEventListener("input", autoAltura);
    $("#iaPedido").addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); enviarIA(); } });
    window.addEventListener("focus", function () { if ($("#dlgIA").open) carregarSaldo(); });
    $("#dlgSemCredito").addEventListener("click", function (e) { if (e.target.closest('[data-sc="recarregar"]')) $("#dlgSemCredito").close(); });
    $("#iaFio").addEventListener("toggle", function (e) { var d = e.target.closest && e.target.closest("[data-turno]"); if (d) { var t = turnoDe({ dataset: { t: d.dataset.turno } }); if (t) t.aberto = d.open; } }, true);
    $("#iaFio").addEventListener("click", function (e) {
      var s = e.target.closest("[data-sug]"); if (s) { $("#iaPedido").value = s.dataset.sug; autoAltura(); $("#iaPedido").focus(); return; }
      var b = e.target.closest("[data-ia]"); if (!b || ia.ocupado) return;
      var t = turnoDe(b), acao = b.dataset.ia; if (!t) return;
      if (acao === "melhorar") enviarIA(t);
      else if (acao === "sugestao") { $("#iaPedido").value = t.resultado.sugestao; autoAltura(); enviarIA(); }
      else if (acao === "repetir") { $("#iaPedido").value = t.pedido; ia.turnos = ia.turnos.filter(function (x) { return x !== t; }); enviarIA(); }
      else if (acao === "descartar") { t.estado = "descartada"; renderFio(); }
      else if (acao === "desfazer") { desfazer(); renderFio(); }
      else if (acao === "aplicar") {
        desfazerSnap = JSON.stringify(state);
        t.snap = desfazerSnap; t.estado = "aplicada";
        var antes = state;
        state = t.previa;
        salvar(); renderCfg(); render();
        renderFio();
        $("#dlgIA").close();
        animarMudancas(antes, state);
        // Memória do caso: a IA fica sabendo, nos próximos pedidos, que esta proposta foi aplicada.
        if (t.historico) fetch(PAINEL.ia + "/aplicado", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: t.historico }) }).catch(function () {});
        dica("<b>Proposta da IA aplicada.</b> " + esc(t.resultado.resumo || ""), '<button type="button" class="b ghost sm" data-dica="desfazer">Desfazer</button>');
      }
    });
    carregarSaldo();
  }

  function ligarEdicao() {
    $("#duvidas").addEventListener("click", function (e) {
      var c = e.target.closest("[data-duv-chip]"); if (c) return responderDuvida(c.dataset.duvChip);
      var b = e.target.closest("[data-duv]"); if (!b) return;
      if (b.dataset.duv === "enviar") responderDuvida($("#duvTxt").value);
      else {
        var d = duvidas(state)[0]; if (!d) return;
        state.duvidasOk = state.duvidasOk || {}; state.duvidasOk[d.k] = true;
        salvar(); renderDuvidas();
      }
    });
    $("#iaDica").addEventListener("click", function (e) {
      var b = e.target.closest("[data-dica]"); if (!b) return;
      if (b.dataset.dica === "desfazer") desfazer();
      else if (b.dataset.dica === "fechar") $("#iaDica").hidden = true;
      else if (b.dataset.dica === "ia") abrirIA(b.dataset.pedido);
    });
    $("#equipeStrip").addEventListener("click", function (e) {
      if (e.target.closest("#btnAddPessoa2")) return abrirPessoa(null);
      var w = e.target.closest("[data-pessoa]"); if (w) abrirPessoa(w.dataset.pessoa);
    });
    $("#vistas").addEventListener("click", function (e) {
      var b = e.target.closest("[data-vista]"); if (!b) return;
      vista = b.dataset.vista;
      try { localStorage.setItem("j40h:vista", vista); } catch (er) {}
      render();
    });
    ligarIA();
    ligarArrastar();
    $("#dlgPForm").addEventListener("submit", function (e) {
      if (e.submitter && e.submitter.value === "ok" && salvarPessoa() === false) e.preventDefault();
    });
    $("#pRemover").addEventListener("click", function () {
      var b = this;
      if (state.equipe.length <= 1) return toast("A escala precisa de pelo menos 1 pessoa.");
      if (!b.classList.contains("confirma")) { b.classList.add("confirma"); b.textContent = "Confirmar remoção"; return; }
      state.equipe = state.equipe.filter(function (p) { return p.id !== pessoaEd; });
      state.equipe.forEach(function (p) { p.naoFolgaCom = (p.naoFolgaCom || []).filter(function (id) { return id !== pessoaEd; }); });
      $("#dlgP").close();
      marcarPendente(); salvar(); renderCfg(); render();
      toast("Pessoa removida da equipe.");
    });
    $("#dAberto").addEventListener("change", function () { $("#dCampos").style.display = this.checked ? "" : "none"; });
    $("#dlgDForm").addEventListener("submit", function (e) {
      if (e.submitter && e.submitter.value === "ok" && salvarDia() === false) e.preventDefault();
    });
  }

  /* ------------------------------------------------------------------ */
  /* Arrastar pessoas pelo quadro por turno                             */
  /* ------------------------------------------------------------------ */

  // Horário para quem cai num turno: o mais comum da linha naquele dia; senão o turno do motor que
  // cai nesse grupo; senão um turno do tamanho da jornada encostado na abertura ou no fechamento.
  // p (opcional): quem tem jornada própria recebe um turno do tamanho dela, não o da linha.
  function turnoDoGrupo(g, d, faixa, p, st) {
    var S = st || state;
    var prop = p && jornadaPropria(p, S.versao, S);
    if (faixa && !prop) { var t = faixa.split("-"); return { inicio: t[0], fim: t[1] }; }
    var f = S.funcionamento[d], R = versaoEf(S, S.versao), J = presencaDe(Math.round(R.jornadaDiariaMax * 60), fora(S), imin(S));
    var dia = montarDias(S.funcionamento, regrasMotor(S, S.versao))[d];
    if (prop) {
      // Jornada própria: só turnos do tamanho dela; o do grupo, senão o mais perto (fechamento = o último).
      var meus = turnosDaPessoa(S, S.versao, p, d).map(function (t) { return { inicio: hhmm(t.inicio), fim: hhmm(t.fim), rotulo: t.rotulo }; });
      var doGrupo = meus.filter(function (t) { return grupoDe({ tipo: "turno", inicio: t.inicio, fim: t.fim }, f) === g; })[0];
      return doGrupo || (g === "fechamento" ? meus[meus.length - 1] : meus[0]);
    }
    var lista = (dia && dia.turnos) || [];
    var achou = lista.filter(function (t) { return grupoDe({ tipo: "turno", inicio: hhmm(t.inicio), fim: hhmm(t.fim) }, f) === g; })[0];
    if (achou) return { inicio: hhmm(achou.inicio), fim: hhmm(achou.fim), rotulo: achou.rotulo };
    var a = min(f.abre), b = min(f.fecha); if (b <= a) b += 1440;
    var aberto = b - a, len = Math.min(J, aberto);
    if (g === "dia" && aberto <= J + 120) return { inicio: f.abre, fim: f.fecha };
    if (g === "fechamento") return { inicio: hhmm(b - len), fim: f.fecha };
    if (g === "meio") { var m = a + Math.round((aberto - len) / 2 / 30) * 30; return { inicio: hhmm(m), fim: hhmm(m + len) }; }
    return { inicio: f.abre, fim: hhmm(a + len) };
  }

  // Solta a pessoa id (que estava no dia "de") no grupo g do dia "para". Em outro dia, as duas
  // células da pessoa trocam de lugar: ela leva o turno para o dia novo e o dia antigo fica com o
  // que ela tinha no dia novo (assim o número de folgas não muda).
  function moverPessoa(id, de, g, para, faixa) {
    if (!state.funcionamento[para]) return;
    var grade = state.escalas[state.versao][state.semana];
    grade[id] = grade[id] || {};
    var atual = celula(state, state.versao, state.semana, id, para);
    if (grupoDe(atual, state.funcionamento[para]) === g) {
      if (de !== para) toast("Essa pessoa já está nesse turno " + prep(para) + ".");
      return;
    }
    var snap = JSON.stringify(state), antes = metricas(state);
    var pe = state.equipe.filter(function (x) { return x.id === id; })[0], nome = pe ? pe.nome : "Pessoa";
    var nova;
    if (g === "folga" || g === "livre") nova = { tipo: g };
    else { var t = turnoDoGrupo(g, para, faixa, pe); nova = { tipo: "turno", inicio: t.inicio, fim: t.fim, rotulo: t.rotulo || "" }; }
    if (de !== para) {
      // O dia antigo recebe o que a pessoa fazia no dia novo, no turno equivalente do dia antigo.
      var gAtual = grupoDe(atual, state.funcionamento[para]);
      if (atual.tipo !== "turno") grade[id][de] = { tipo: atual.tipo };
      else {
        var td = document.querySelector('#grid td[data-ag="' + gAtual + '"][data-ad="' + de + '"]');
        var t2 = turnoDoGrupo(gAtual, de, td ? td.dataset.faixa : "", pe);
        grade[id][de] = { tipo: "turno", inicio: t2.inicio, fim: t2.fim, rotulo: t2.rotulo || "" };
      }
    }
    grade[id][para] = nova;
    salvar(); render();
    var nomeDe = function (c) { return c.tipo === "turno" ? "das " + falada(min(c.inicio)) + " às " + falada(min(c.fim)) : c.tipo === "folga" ? "de folga" : "de reserva"; };
    var rot = nome + " " + prep(para) + " " + nomeDe(nova) + (de !== para ? " e " + prep(de) + " " + nomeDe(grade[id][de]) : "");
    if (!verificarPiora(snap, antes, "Movi " + rot)) {
      desfazerSnap = snap;
      dica("Movi " + esc(rot) + ".", '<button type="button" class="b ghost sm" data-dica="desfazer">Desfazer</button>');
    }
  }

  function ligarArrastar() {
    var grid = $("#grid"), box = grid.closest(".grid-scroll") || grid.parentNode;
    var ar = null, ignorarClique = false;
    function alvo(x, y) {
      var el = document.elementFromPoint(x, y), td = el && el.closest && el.closest("#grid td[data-ag]");
      return td && grid.contains(td) ? td : null;
    }
    function marcar(td) {
      if (ar.alvo === td) return;
      if (ar.alvo) ar.alvo.classList.remove("alvo");
      ar.alvo = td; if (td) td.classList.add("alvo");
    }
    function comecar() {
      ar.on = true;
      var r = ar.el.getBoundingClientRect();
      ar.fant = ar.el.cloneNode(true);
      ar.fant.classList.add("fantasma");
      ar.fant.style.width = r.width + "px";
      ar.dx = ar.x0 - r.left; ar.dy = ar.y0 - r.top;
      document.body.appendChild(ar.fant);
      ar.el.classList.add("saindo");
      grid.classList.add("arrastando");
      try { ar.el.setPointerCapture(ar.id); } catch (e) {}
    }
    function mover(x, y) {
      ar.fant.style.transform = "translate(" + (x - ar.dx) + "px," + (y - ar.dy) + "px)";
      marcar(alvo(x, y));
      var b = box.getBoundingClientRect();
      if (x < b.left + 40) box.scrollLeft -= 12; else if (x > b.right - 40) box.scrollLeft += 12;
    }
    function fim(soltar, x, y) {
      if (!ar) return;
      clearTimeout(ar.timer);
      var a = ar; ar = null;
      if (!a.on) return;
      ignorarClique = true; setTimeout(function () { ignorarClique = false; }, 0);
      a.fant.remove(); a.el.classList.remove("saindo"); grid.classList.remove("arrastando");
      if (a.alvo) a.alvo.classList.remove("alvo");
      var td = soltar ? alvo(x, y) : null;
      if (td) moverPessoa(a.p, a.d, td.dataset.ag, td.dataset.ad, td.dataset.faixa || "");
    }
    grid.addEventListener("pointerdown", function (e) {
      if (vista !== "turno" || e.button > 0) return;
      var el = e.target.closest(".pc[data-p]"); if (!el) return;
      ar = { el: el, p: el.dataset.p, d: el.dataset.d, id: e.pointerId, x0: e.clientX, y0: e.clientY, toque: e.pointerType !== "mouse", on: false, alvo: null };
      // No toque, segurar 0,3 s começa a arrastar; mexer antes disso é rolagem da tabela.
      if (ar.toque) ar.timer = setTimeout(function () { if (ar && !ar.on) { comecar(); mover(ar.x0, ar.y0); if (navigator.vibrate) navigator.vibrate(15); } }, 300);
    });
    document.addEventListener("pointermove", function (e) {
      if (!ar || e.pointerId !== ar.id) return;
      if (!ar.on) {
        var longe = Math.abs(e.clientX - ar.x0) + Math.abs(e.clientY - ar.y0) > 6;
        if (!longe) return;
        if (ar.toque) { clearTimeout(ar.timer); ar = null; return; }
        comecar();
      }
      e.preventDefault();
      mover(e.clientX, e.clientY);
    });
    document.addEventListener("pointerup", function (e) { if (ar && e.pointerId === ar.id) fim(true, e.clientX, e.clientY); });
    document.addEventListener("pointercancel", function (e) { if (ar && e.pointerId === ar.id) fim(false); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && ar) fim(false); });
    // Com o dedo já arrastando, a página não rola.
    document.addEventListener("touchmove", function (e) { if (ar && ar.on) e.preventDefault(); }, { passive: false });
    grid.addEventListener("contextmenu", function (e) { if (e.target.closest(".pc")) e.preventDefault(); });
    grid.addEventListener("click", function (e) { if (ignorarClique) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  }

  function marcarPendente() {
    state.pendente = true;
    $("#regenAviso").textContent = "Você mudou horário ou equipe. A grade atual foi mantida; clique para montar de novo com os dados novos (as mudanças feitas à mão na grade se perdem).";
  }

  /* ------------------------------------------------------------------ */

  // Escalas montadas antes de 23/10/2026 têm o almoço dentro do turno. No próximo acesso o dono vê a
  // mudança com os números da escala dele e decide: aplicar (monta de novo) ou manter como está.
  function abrirAlmoco() {
    var v = state.versao, R = versaoEf(state, v);
    var hoje = JSON.parse(JSON.stringify(state)); hoje.intervalo = "fora"; // mesma grade, almoço descontado
    var novo = JSON.parse(JSON.stringify(state)); novo.intervalo = "fora"; gerarTudo(novo); novo.pendente = false;
    var a = metricas(hoje), b = metricas(novo);
    var media = function (m, s) {
      var ps = m.calc.pessoas.filter(function (x, i) { return !parcial(s.equipe[i], v, s); });
      return ps.length ? ps.reduce(function (t, x) { return t + x.horas; }, 0) / ps.length : 0;
    };
    var J = R.jornadaDiariaMax, linha = function (rot, va, vb, fmt, menorMelhor) {
      var cls = typeof va !== "number" || Math.abs(vb - va) < 0.01 ? "" : (vb < va) === menorMelhor ? " melhor" : " pior";
      return "<tr><td>" + rot + "</td><td>" + fmt(va) + '</td><td class="' + cls.trim() + '">' + fmt(vb) + "</td></tr>";
    };
    $("#almCorpo").innerHTML =
      "<p>Pela lei, o almoço não conta como hora trabalhada" + esc(lei("intervalo")) + ". Na sua escala, o turno de " + hm(J) + " tem a 1 h de almoço dentro dele. Na prática, cada pessoa trabalha " + hm(J - 1) + " por dia, e na hora do almoço o balcão fica com uma pessoa a menos sem aparecer na conta.</p>" +
      "<p>O jeito certo é o turno ter <b>" + hm(J) + " de trabalho + 1 h de almoço</b> (" + hm(J + 1) + " na loja). Assim cada pessoa rende a jornada inteira que você já paga, e o painel marca a hora do almoço de cada uma, sem esvaziar o balcão.</p>" +
      '<table class="ia-comp"><thead><tr><th></th><th>Como está</th><th>Com a mudança</th></tr></thead><tbody>' +
      linha("Turno na loja", hm(J) + " com almoço dentro", hm(J + 1) + " (" + hm(J) + " + 1 h de almoço)", String, true) +
      linha("Trabalho por pessoa na semana (média)", media(a, hoje), media(b, novo), horas, false) +
      linha("Horas sem cobertura/semana, contando o almoço", a.falta, b.falta, horas, true) +
      linha("Pontos fora da lei", a.erros, b.erros, String, true) +
      linha("Folha da equipe (mês)", a.folha, b.folha, brl, true) + "</tbody></table>" +
      '<p class="muted sm">Números da versão de ' + R.rotulo + ", semana " + state.semana + ". Aplicar monta a escala de novo com os mesmos dados (equipe, horário, folgas fixas); mudanças feitas à mão na grade se perdem, e você pode desfazer logo depois. Manter deixa tudo como está e o lembrete fica nos alertas.</p>";
    var dlg = $("#dlgAlm");
    dlg.onclose = function () {
      var snap = JSON.stringify(state);
      if (dlg.returnValue === "aplicar") {
        state.intervalo = "fora"; gerarTudo(state); state.pendente = false;
        salvar(); renderCfg(); render();
        desfazerSnap = snap;
        dica("<b>Almoço fora da jornada aplicado.</b> Cada turno agora tem " + hm(J) + " de trabalho + 1 h de almoço, marcada na grade.", '<button type="button" class="b ghost sm" data-dica="desfazer">Desfazer</button>');
      } else if (state.intervalo !== "dentro") { state.intervalo = "dentro"; salvar(); render(); }
    };
    dlg.returnValue = "";
    dlg.showModal();
  }

  // Revisão a cada entrada no painel: pontos fora da lei (todas as grades) e horas sem cobertura, explicados,
  // com o ajuste proposto e o antes/depois. Aplicar (com Desfazer) ou Pular, que só vale até fechar o navegador.
  var REV_KEY = "j40h:revisao-pulada";

  function textoMulherDomingo(mu, s) {
    return mu.join(", ") + (mu.length === 1 ? " trabalha" : " trabalham") + " no domingo nas semanas A e B; " +
      (domTodos(s) ? "pela convenção coletiva, a folga precisa cair no domingo pelo menos 1 vez a cada 2 semanas." : "a folga da mulher precisa cair no domingo pelo menos 1 vez a cada 2 semanas" + lei("mulher") + ".");
  }

  function problemasLei(s, v) {
    var l = [];
    SEMANAS.forEach(function (w) { calcular(s, v, w).erros.forEach(function (e) { l.push({ w: w, txt: e }); }); });
    var mu = mulheresSemDomingo(s, v);
    var dom = trabalhaTodoDomingo(s, v).filter(function (n) { return mu.indexOf(n) < 0; });
    if (mu.length) l.push({ w: "", txt: textoMulherDomingo(mu, s) });
    if (dom.length) l.push({ w: "", txt: dom.join(", ") + (dom.length === 1 ? " trabalha" : " trabalham") + " no domingo nas semanas A e B; no comércio, a folga precisa cair no domingo pelo menos 1 vez a cada 3 semanas" + lei("domingo") + "." });
    return l;
  }

  // Monta de novo só as grades com problema, com os mesmos dados; fica com a nova só se ela tiver menos problemas.
  function corrigirLei(s) {
    var novo = clone(s), refeitas = [];
    Object.keys(VERSOES).forEach(function (v) {
      var antes = problemasLei(novo, v);
      if (!antes.length) return;
      var ruins = trabalhaTodoDomingo(novo, v).length ? SEMANAS : SEMANAS.filter(function (w) { return antes.some(function (x) { return x.w === w; }); });
      var guarda = clone(novo.escalas[v]);
      ruins.forEach(function (w) { novo.escalas[v][w] = gerar(novo, v, w); });
      repararVirada(novo, v);
      if (problemasLei(novo, v).length < antes.length) ruins.forEach(function (w) { refeitas.push(VERSOES[v].rotulo + ", semana " + w); });
      else novo.escalas[v] = guarda;
    });
    return refeitas.length ? { s: novo, refeitas: refeitas } : null;
  }

  function piorSemana(s, v) {
    return SEMANAS.map(function (w) { return calcular(s, v, w); }).sort(function (a, b) { return b.falta - a.falta; })[0];
  }

  function totalProblemas(s) {
    return Object.keys(VERSOES).reduce(function (t, v) { return t + problemasLei(s, v).length; }, 0);
  }

  function abrirRevisao() {
    var v = state.versao, R = versaoEf(state, v);
    var lei_ = Object.keys(VERSOES).reduce(function (l, x) { return l.concat(problemasLei(state, x).map(function (p) { return VERSOES[x].rotulo + (p.w ? ", semana " + p.w : "") + ": " + p.txt; })); }, []);
    var corr = lei_.length ? corrigirLei(state) : null;
    var pior = piorSemana(state, v), op = pior.falta > 0.01 ? opContratar(state) : null;
    if (!lei_.length && !op) return;
    try { if (sessionStorage.getItem(REV_KEY)) return; } catch (e) {}

    var h = "<p>Conferimos a sua escala de novo, como fazemos a cada vez que você entra.</p>";
    if (lei_.length) {
      h += '<p class="rev-tit"><b>' + lei_.length + (lei_.length === 1 ? " ponto fora da lei" : " pontos fora da lei") + "</b></p><ul class=\"rev-lista\">" +
        lei_.slice(0, 6).map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + (lei_.length > 6 ? "<li>e mais " + (lei_.length - 6) + ".</li>" : "") + "</ul>";
      h += corr
        ? "<p>Costuma acontecer depois de mudar a grade à mão. <b>O ajuste</b> monta de novo só " + (corr.refeitas.length === 1 ? "a semana com problema" : "as semanas com problema") + " (" + corr.refeitas.join("; ") + "), com a mesma equipe, horário e folgas fixas. As outras semanas ficam como estão.</p>"
        : "<p>Montar a escala de novo não resolve esses pontos com os dados atuais. Ajuste a grade à mão ou use o Ajuste com IA.</p>";
    }
    if (pior.falta > 0.01) {
      var pede = 0;
      DIAS.forEach(function (d) { pede += horasPedidas(state, d); });
      var capac = pior.pessoas.reduce(function (t, p) { return t + p.limite; }, 0);
      var dias = DIAS.filter(function (d) { return pior.dias[d].aberto && pior.dias[d].falta; });
      h += '<p class="rev-tit"><b>' + horas(pior.falta) + " por semana sem cobertura</b> (" + R.rotulo + ")</p><ul class=\"rev-lista\">" +
        dias.slice(0, 4).map(function (d) { return "<li>" + NOME_DIA[d] + ": " + esc(textoFaixa(pior.dias[d].faixas)) + ".</li>"; }).join("") + (dias.length > 4 ? "<li>e mais " + (dias.length - 4) + (dias.length - 4 === 1 ? " dia" : " dias") + ".</li>" : "") + "</ul>" +
        "<p>" + (pede > capac + 0.01
          ? "O horário pede cerca de " + horas(pede) + " de trabalho por semana e a equipe, com 2 folgas por pessoa, dá até " + horas(capac) + ". Nenhuma arrumação da grade fecha essa conta: falta gente, ou dá para pedir menos pessoas ao mesmo tempo nos horários de pouco movimento."
          : "As horas da equipe dariam, mas faltam turnos em dias específicos: cada pessoa faz no máximo 5 por semana.") + "</p>";
      if (op) h += '<label class="chk rev-plano"><input type="checkbox" id="revPlano"' + (lei_.length ? "" : " checked disabled") + "> <span><b>" + (lei_.length ? "Incluir a contratação sugerida" : "Ajuste") + ":</b> " + esc(op.txt) + " Custo: " + brl(op.custo) + "/mês. A escala é montada de novo com essa gente (troque os nomes quando contratar).</span></label>";
    }
    h += '<div id="revComp"></div><p class="muted sm">Pular deixa tudo como está; a revisão volta na próxima vez que você entrar. Depois de aplicar, dá para desfazer.</p>';
    $("#revCorpo").innerHTML = citar(h);

    var proposta = function () {
      var comContr = op && $("#revPlano") && $("#revPlano").checked;
      return comContr ? comPlano(state, op) : corr ? corr.s : null;
    };
    var comparar = function () {
      var novo = proposta(), a = metricas(state), b = novo ? metricas(novo) : null;
      $("#revOk").disabled = !novo;
      if (!novo) { $("#revComp").innerHTML = ""; return; }
      var linha = function (rot, va, vb, fmt) {
        var cls = Math.abs(vb - va) < 0.01 ? "" : vb < va ? "melhor" : "pior";
        return "<tr><td>" + rot + "</td><td>" + fmt(va) + '</td><td class="' + cls + '">' + fmt(vb) + "</td></tr>";
      };
      $("#revComp").innerHTML = '<table class="ia-comp"><thead><tr><th></th><th>Como está</th><th>Com o ajuste</th></tr></thead><tbody>' +
        linha("Pontos fora da lei (42 h e 40 h)", totalProblemas(state), totalProblemas(novo), String) +
        linha("Horas sem cobertura/semana (" + R.rotulo + ", pior semana)", piorSemana(state, v).falta, piorSemana(novo, v).falta, horas) +
        "<tr><td>Folha da equipe (mês)</td><td>" + brl(a.folha) + "</td><td" + (b.folha > a.folha + 1 ? ' class="pior"' : "") + ">" + brl(b.folha) + "</td></tr></tbody></table>";
    };
    comparar();
    if ($("#revPlano")) $("#revPlano").addEventListener("change", comparar);

    var dlg = $("#dlgRev");
    dlg.onclose = function () {
      if (dlg.returnValue !== "aplicar") { try { sessionStorage.setItem(REV_KEY, "1"); } catch (e) {} return; }
      var novo = proposta(); if (!novo) return;
      var antesP = totalProblemas(state), antesF = piorSemana(state, v).falta, snap = JSON.stringify(state);
      state = novo;
      salvar(); renderCfg(); render();
      desfazerSnap = snap;
      var depoisP = totalProblemas(state), depoisF = piorSemana(state, v).falta;
      dica("<b>Ajuste aplicado.</b> Pontos fora da lei: " + antesP + " → <b>" + depoisP + "</b>. Horas sem cobertura (" + R.rotulo + "): " + horas(antesF) + " → <b>" + horas(depoisF) + "</b> por semana.",
        '<button type="button" class="b ghost sm" data-dica="desfazer">Desfazer</button>');
    };
    dlg.returnValue = "";
    dlg.showModal();
  }

  // briefing: escala montada agora pelo briefing inicial (já salva na conta): sem revisão nem toast de exemplo.
  function iniciar(s, novo, briefing) {
    state = s;
    ligar();
    renderCfg();
    render();
    if (!state.intervalo) setTimeout(abrirAlmoco, 300);
    else if (PAINEL && !novo && !briefing) setTimeout(abrirRevisao, 300);
    if (novo || !PAINEL) salvar();
    else $("#tSalvo").textContent = "salvo na sua conta";
    if (novo) { $("#cfg").open = true; toast("Exemplo carregado. Troque pelos dados do seu negócio no fim da página."); }
    if (briefing) { $("#cfg").open = true; toast("Escala montada a partir do seu briefing. Revise a configuração no fim da página."); }
  }

  /* ------------------------------------------------------------------ */
  /* Briefing inicial (painel, conta ainda sem escala)                  */
  /* ------------------------------------------------------------------ */

  // "1.621", "R$ 1.621,50", "1621" → número (mesma regra de dinheiro_ em apps-script/Code.gs).
  function dinheiro(v) {
    var t = String(v == null ? "" : v).replace(/[^\d.,]/g, "");
    if (t.indexOf(",") >= 0) t = t.replace(/\./g, "").replace(",", ".");
    else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
    return Number(t) || 0;
  }

  // Linhas da equipe do briefing ("Ana · atendente · não pode domingo"): nome e função; linha vazia não conta.
  function linhasEquipe(texto) {
    return String(texto || "").split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean).slice(0, 40).map(function (l, i) {
      var partes = l.split(/\s*[·•|;]\s*|\s+[-–—]\s+|\s*,\s*/).filter(Boolean);
      return { nome: String(partes[0] || "Pessoa " + (i + 1)).slice(0, 40), funcao: String(partes[1] || "").slice(0, 40) };
    });
  }

  // Porte de estadoDoBriefing_ (apps-script/Code.gs): mesmos campos de site/obrigado.html.
  function estadoDoBriefing(p) {
    var funcionamento = {};
    DIAS.forEach(function (d) {
      funcionamento[d] = p["aberto_" + d] === "sim" && p["abre_" + d] && p["fecha_" + d]
        ? { abre: String(p["abre_" + d]), fecha: String(p["fecha_" + d]), pessoas: Math.max(1, Math.round(Number(p["pessoas_" + d]) || 1)) }
        : null;
    });
    // "Ana · atendente · não pode domingo": nome e função; a restrição fica no caso (memória da IA).
    var sexos = p.sexos || [];
    var equipe = linhasEquipe(p.equipe).map(function (x, i) {
      var q = { id: "p" + i, nome: x.nome, funcao: x.funcao };
      if (sexos[i] === "F" || sexos[i] === "M") q.sexo = sexos[i];
      return q;
    });
    var sal = dinheiro(p.salario_medio);
    return {
      negocio: { nome: String(p.negocio || "").slice(0, 80), tipo: String(p.tipo || "").slice(0, 60) },
      funcionamento: funcionamento,
      equipe: equipe.length ? equipe : [{ id: "p0", nome: "Pessoa 1", funcao: "" }],
      custos: { salario: sal >= 100 ? sal : 1800, encargos: 1.7, he: 50 },
      versao: "42", semana: "A"
    };
  }

  // Restrições que a IA leu do briefing: só os campos de restrição, por id (nome, função e sexo ficam como o dono marcou).
  function aplicarBriefingIA(s, ia) {
    var ok = !!(ia && Array.isArray(ia.equipe)), naoAp = ok && Array.isArray(ia.naoAplicado) ? ia.naoAplicado.slice(0, 30) : [];
    var marca = function () { return JSON.stringify(s.equipe.map(function (p) { return [p.naoPode || [], p.folgaFixa || "", p.naoFolgaCom || [], p.horas || null, p.horasDia || null]; })); };
    var antes = marca();
    if (ok) {
      var porId = {}, idDe = {};
      ia.equipe.forEach(function (q) { if (q && q.id) porId[q.id] = q; });
      s.equipe.forEach(function (p) { var k = String(p.nome).trim().toLowerCase(); idDe[k] = idDe[k] === undefined ? p.id : null; idDe[p.id.toLowerCase()] = p.id; });
      s.equipe.forEach(function (p) {
        var q = porId[p.id]; if (!q) return;
        p.naoPode = Array.isArray(q.naoPode) ? q.naoPode.slice() : [];
        p.folgaFixa = DIAS.indexOf(q.folgaFixa) >= 0 ? q.folgaFixa : "";
        // A IA às vezes devolve o nome no lugar do id: nome único vira o id; o que não achar vai para "não aplicado".
        p.naoFolgaCom = (Array.isArray(q.naoFolgaCom) ? q.naoFolgaCom : []).map(function (x) {
          var id = idDe[String(x).trim().toLowerCase()];
          if (!id) naoAp.push(p.nome + " não folga com " + x + ": não achei essa pessoa na equipe");
          return id;
        }).filter(Boolean);
        p.horas = Number(q.horas) > 0 ? q.horas : null;
        p.horasDia = Number(q.horasDia) > 0 ? q.horasDia : null;
      });
    }
    var aplicado = ok && Array.isArray(ia.aplicado) ? ia.aplicado.slice(0, 30) : [];
    // Resposta "válida" que não mudou nada nem explicou nada: trata como falha (o dono escreveu a equipe e não viu efeito).
    if (ok && marca() === antes && !aplicado.length && !naoAp.length) ok = false;
    s.briefingAplicado = { aplicado: ok ? aplicado : [], naoAplicado: naoAp, falhou: !ok };
    s.escalas = null;
    normalizar(s);
  }

  function abrirBriefing() {
    var dlg = $("#dlgOb"), form = $("#obForm"), passo = 1, TOTAL = 4, enviando = false;
    var opts = "";
    for (var m = 0; m < 1440; m += 30) opts += '<option value="' + hhmm(m) + '">' + hhmm(m) + "</option>";
    $("#obDias").innerHTML = DIAS.map(function (d) {
      return '<div class="ob-dia" data-dia="' + d + '"><label class="chk"><input type="checkbox" name="aberto_' + d + '"' + (d === "dom" ? "" : " checked") + "> " + esc(NOME_DIA[d].slice(0, 3)) + "</label>" +
        '<select name="abre_' + d + '" aria-label="Abre ' + esc(NOME_DIA[d]) + '">' + opts + "</select>" +
        '<select name="fecha_' + d + '" aria-label="Fecha ' + esc(NOME_DIA[d]) + '">' + opts + "</select>" +
        '<input type="number" name="pessoas_' + d + '" min="1" max="99" value="2" inputmode="numeric" aria-label="Pessoas ' + esc(NOME_DIA[d]) + '"></div>';
    }).join("");
    Array.prototype.forEach.call(document.querySelectorAll("#obDias .ob-dia"), function (row) {
      var d = row.dataset.dia, chk = row.querySelector("input[type=checkbox]");
      row.querySelector('[name="abre_' + d + '"]').value = "07:00";
      row.querySelector('[name="fecha_' + d + '"]').value = d === "sab" ? "14:00" : "19:00";
      var upd = function () { Array.prototype.forEach.call(row.querySelectorAll("select,input[type=number]"), function (e) { e.disabled = !chk.checked; }); row.classList.toggle("fechado", !chk.checked); };
      chk.addEventListener("change", upd); upd();
    });
    if (PAINEL.usuario && PAINEL.usuario.nome) form.nome.value = PAINEL.usuario.nome;
    // Sexo de cada pessoa (escolha do dono, nunca deduzido pelo nome): mantém o que já foi marcado por nome.
    var sexoDe = {};
    var lerSexos = function () { return linhasEquipe(form.equipe.value).map(function (x, i) { var r = form.querySelector('[name="sexo_' + i + '"]:checked'); return r ? r.value : ""; }); };
    var desenharSexos = function () {
      Array.prototype.forEach.call(form.querySelectorAll("#obSexosLista .ob-sexo"), function (row) {
        var r = row.querySelector("input:checked"); if (r) sexoDe[row.dataset.chave] = r.value;
      });
      // Chave = nome + quantas vezes ele já apareceu (duas "Ana" guardam cada uma o seu).
      var vistos = {};
      var ls = linhasEquipe(form.equipe.value).map(function (x) { vistos[x.nome] = (vistos[x.nome] || 0) + 1; x.chave = x.nome + "#" + vistos[x.nome]; return x; });
      $("#obSexos").hidden = !ls.length;
      $("#obSexosLista").innerHTML = ls.map(function (x, i) {
        var v = sexoDe[x.chave] || "";
        return '<div class="ob-sexo" data-chave="' + esc(x.chave) + '"><b>' + esc(x.nome) + "</b>" +
          ["F", "M"].map(function (s) { return '<label><input type="radio" name="sexo_' + i + '" value="' + s + '"' + (v === s ? " checked" : "") + "> " + (s === "F" ? "Mulher" : "Homem") + "</label>"; }).join("") + "</div>";
      }).join("");
    };
    if (!PAINEL.ia) form.convencao.closest("label").hidden = true;
    form.equipe.addEventListener("input", desenharSexos);
    desenharSexos();

    var erro = function (msg, campo) {
      $("#obErr").textContent = msg; $("#obErr").hidden = !msg;
      if (campo) { campo.classList.add("ob-bad"); campo.focus(); campo.addEventListener("input", function () { campo.classList.remove("ob-bad"); }, { once: true }); }
    };
    var mostrar = function (n) {
      passo = n; erro("");
      Array.prototype.forEach.call(form.querySelectorAll(".ob-sec"), function (f) { f.hidden = Number(f.dataset.passo) !== n; });
      $("#obBarra").style.width = (n / TOTAL * 100) + "%";
      $("#obPasso").textContent = "Passo " + n + " de " + TOTAL;
      $("#obVoltar").hidden = n === 1;
      $("#obOk").textContent = n === TOTAL ? "Montar minha escala" : "Continuar";
      dlg.scrollTop = 0;
    };
    var valido = function (n) {
      if (n === 1 && !form.negocio.value.trim()) { erro("Escreva o nome do negócio.", form.negocio); return false; }
      if (n === 2 && !form.querySelector("#obDias input[type=checkbox]:checked")) { erro("Marque pelo menos um dia aberto."); return false; }
      if (n === 3 && !form.equipe.value.trim()) { erro("Escreva a equipe, uma pessoa por linha.", form.equipe); return false; }
      if (n === 4 && erroArquivoCct(form.convencao.files[0])) { erro(erroArquivoCct(form.convencao.files[0]), form.convencao); return false; }
      if (n === 3) {
        var falta = lerSexos().map(function (x, i) { return x ? -1 : i; }).filter(function (i) { return i >= 0; });
        Array.prototype.forEach.call(form.querySelectorAll("#obSexosLista .ob-sexo"), function (row, i) { row.classList.toggle("ob-bad", falta.indexOf(i) >= 0); });
        if (falta.length) { erro("Marque o sexo de cada pessoa da equipe."); return false; }
      }
      return true;
    };

    $("#obVoltar").onclick = function () { if (passo > 1) mostrar(passo - 1); };
    $("#obExemplo").onclick = function () {
      if (enviando) return;
      dlg.close("exemplo");
      iniciar(estadoExemplo(), true);
    };
    // Esc não fecha: precisa escolher (montar pelo briefing ou começar com o exemplo).
    dlg.addEventListener("cancel", function (e) { e.preventDefault(); });
    form.onsubmit = function (e) {
      e.preventDefault();
      if (enviando || !valido(passo)) return;
      if (passo < TOTAL) { mostrar(passo + 1); return; }
      for (var i = 1; i < TOTAL; i++) if (!valido(i)) { mostrar(i); valido(i); return; }
      var p = {};
      ["nome", "whatsapp", "negocio", "tipo", "cidade", "equipe", "pico", "salario_medio", "preferencia", "observacoes"].forEach(function (k) { p[k] = String(form[k].value || "").trim(); });
      p.sexos = lerSexos();
      DIAS.forEach(function (d) {
        p["aberto_" + d] = form["aberto_" + d].checked ? "sim" : "não";
        p["abre_" + d] = form["abre_" + d].value; p["fecha_" + d] = form["fecha_" + d].value; p["pessoas_" + d] = form["pessoas_" + d].value;
      });
      var s = normalizar(estadoDoBriefing(p));
      var briefing = { nome: p.nome, whatsapp: p.whatsapp, cidade: p.cidade, tipo: p.tipo, equipe: p.equipe, pico: p.pico, preferencia: p.preferencia, observacoes: p.observacoes };
      enviando = true; $("#obOk").disabled = true; $("#obOk").textContent = "Montando…"; erro("");
      var falhou = function (msg) { enviando = false; $("#obOk").disabled = false; $("#obOk").textContent = "Montar minha escala"; erro(msg); };
      // A IA lê as restrições escritas (texto livre) e devolve a equipe com os campos preenchidos; se falhar, a escala
      // sai sem elas e o aviso pede para conferir a equipe.
      (PAINEL.ia
        ? fetch(PAINEL.ia + "/briefing", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ estado: { negocio: s.negocio, funcionamento: s.funcionamento, equipe: s.equipe, custos: s.custos }, briefing: briefing }) })
          .then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
        : Promise.resolve(null))
        .then(function (ia) { aplicarBriefingIA(s, ia); return lerConvencaoDoBriefing(); })
        .then(salvarBriefing);
      // Convenção anexada (opcional): a IA lê e as regras entram na escala; se falhar, o briefing segue e o aviso pede para anexar de novo.
      function lerConvencaoDoBriefing() {
        var arq = form.convencao.files[0];
        if (!arq || !PAINEL.ia) return;
        $("#obOk").textContent = "Lendo a convenção…";
        return lerConvencaoIA(arq).then(function (c) {
          var feitas = aplicarConvencao(s, c, TIPOS_CCT);
          s.briefingAplicado.convencao = feitas;
        }).catch(function () { s.briefingAplicado.convencaoFalhou = true; });
      }
      function salvarBriefing() {
      fetch(PAINEL.api, { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ estado: s, briefing: briefing }) })
        .then(function (r) {
          if (r.status === 401) { location.href = PAINEL.login; return; }
          if (!r.ok) { falhou("Não foi possível salvar. Tente de novo."); return; }
          enviando = false;
          dlg.close("briefing");
          iniciar(s, false, true);
        })
        .catch(function () { falhou("Sem conexão. Confira a internet e tente de novo."); });
      }
    };
    mostrar(1);
    dlg.showModal();
  }

  if (PAINEL) {
    fetch(PAINEL.api, { credentials: "same-origin" })
      .then(function (r) {
        if (r.status === 401) { location.href = PAINEL.login; throw new Error("sessão"); }
        return r.json();
      })
      .then(function (d) { if (d.estado) iniciar(normalizar(d.estado), false); else abrirBriefing(); })
      .catch(function (e) { if (e.message !== "sessão") toast("Não foi possível abrir sua escala. Recarregue a página."); });
  } else {
    state = carregar();
    iniciar(state || estadoExemplo(), !state);
  }

  // Usado pelo teste automatizado.
  window.__j40h = { get state() { return state; }, calcular: calcular, gerarTudo: gerarTudo, custos: custos, linkPessoal: linkPessoal, contextoIA: contextoIA, semanasIA: semanasIA, aplicarProposta: aplicarProposta, metricas: metricas, problemas: problemas, duvidas: duvidas, pessoasNecessarias: pessoasNecessarias, normalizar: normalizar, necessidade: necessidade, jornadaPropria: jornadaPropria, turnoDoGrupo: turnoDoGrupo, conflitosPar: conflitosPar, mulheresSemDomingo: mulheresSemDomingo, problemasLei: problemasLei, render: function () { render(); } };
})();
