// Teste do dashboard da escala (site/app/): monta a escala a partir de um link #d=…,
// edita uma célula, confere recálculo, custos, planilha e layout de impressão.
//
// Uso: node tests/app.e2e.mjs            (serve site/ numa porta local)
//      PW=/caminho/para/playwright-core SHOTS=/pasta node tests/app.e2e.mjs
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW || "playwright-core");
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "site");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" };
const SHOTS = process.env.SHOTS || "";

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p.endsWith("/")) p += "index.html";
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end("404"); }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
}).listen(0);
const BASE = "http://127.0.0.1:" + server.address().port;

let falhas = 0;
const ok = (cond, msg) => { console.log((cond ? "  ok   " : "  FALHA ") + msg); if (!cond) falhas++; };

// Negócio fictício (dados de cliente não entram no repositório).
const f = {};
for (const d of ["seg", "ter", "qua"]) f[d] = { abre: "05:30", fecha: "19:00", pessoas: 2 };
for (const d of ["qui", "sex", "sab"]) f[d] = { abre: "05:30", fecha: "19:00", pessoas: 3 };
f.dom = { abre: "05:30", fecha: "12:00", pessoas: 3 };
const estado = {
  negocio: { nome: "Padaria Exemplo", tipo: "Padaria" },
  funcionamento: f,
  equipe: [["Ana", "atendente"], ["Bia", "atendente"], ["Caio", "atendente"], ["Duda", "caixa"], ["Edu", "caixa"]]
    .map(([nome, funcao], i) => ({ id: "p" + i, nome, funcao })),
  custos: { salario: 1960, encargos: 1.7, he: 50 },
  versao: "42", semana: "A"
};
const hash = Buffer.from(JSON.stringify(estado)).toString("base64url");

const browser = await chromium.launch({ channel: process.env.PW ? undefined : "chrome" });
try {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true });
  // Estes passos usam a visão por pessoa (uma linha por pessoa); a visão por turno tem a seção 9b.
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem("vistaOk")) { localStorage.setItem("j40h:vista", "pessoa"); sessionStorage.setItem("vistaOk", "1"); } } catch (e) {} });
  const page = await ctx.newPage();
  const erros = [];
  page.on("pageerror", e => erros.push(e.message));

  console.log("1. abre pelo link pessoal");
  await page.goto(BASE + "/app/#d=" + hash);
  await page.waitForSelector("#grid button.cell");
  ok(await page.textContent("#tNegocio") === "Padaria Exemplo", "nome do negócio no topo");
  ok(await page.locator("#grid tbody tr").count() === 5, "5 pessoas na grade");
  const s = await page.evaluate(() => window.__j40h.state);
  ok(s.escalas["42"].A && s.escalas["40"].B, "escalas 42h/40h × semana A/B geradas");
  for (const v of ["42", "40"]) for (const sem of ["A", "B"]) {
    const erros = await page.evaluate(([v, sem]) => window.__j40h.calcular(window.__j40h.state, v, sem).erros, [v, sem]);
    ok(!erros.length, `escala ${v}h semana ${sem} sai dentro da lei` + (erros.length ? ": " + erros.join(" | ") : ""));
  }
  const kpi = await page.textContent("#kpis");
  ok(/Horas sem cobertura/.test(kpi) && /h/.test(kpi), "KPIs renderizados");
  ok(await page.locator(".op.best").count() === 1, "uma saída marcada como mais barata");
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "app-42.png"), fullPage: true });

  console.log("2. edita uma célula (turno → folga) e recalcula");
  const antes = await page.evaluate(() => window.__j40h.calcular(window.__j40h.state, "42", "A").falta);
  const cel = page.locator("#grid button.cell.turno").first();
  await cel.click();
  await page.locator('#dlgForm input[value=folga]').check();
  await page.click("#dlgOk");
  const depois = await page.evaluate(() => window.__j40h.calcular(window.__j40h.state, "42", "A").falta);
  ok(depois > antes, `horas descobertas sobem ao tirar um turno (${antes} → ${depois})`);

  console.log("3. turno ilegal vira alerta");
  await page.locator("#grid button.cell.turno").first().click();
  await page.fill("#dlgIni", "05:30");
  await page.fill("#dlgFim", "18:30");
  await page.click("#dlgOk");
  ok(/passa do máximo/.test(await page.textContent("#alertas")), "turno de 13 h gera alerta de limite diário");
  ok(await page.locator("#grid .cell.erro").count() >= 1, "célula com erro destacada");

  console.log("4. persiste ao recarregar o mesmo link");
  await page.reload();
  await page.waitForSelector("#grid button.cell");
  ok(/passa do máximo/.test(await page.textContent("#alertas")), "edição mantida após recarregar");

  console.log("5. troca para 40h e semana B");
  await page.click('[data-v="40"]');
  await page.click('[data-s="B"]');
  ok(/40 h · semana B/.test(await page.textContent("#tSemana")), "título da grade em 40h semana B");
  ok(await page.getAttribute(".side-nav [data-v=\"40\"]", "aria-selected") === "true", "item 40 h ativo na sidebar");
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "app-40b.png"), fullPage: true });

  console.log("5b. custos por simulação (padaria de 5 pessoas, 33 turnos)");
  {
    const p5 = await (await browser.newContext()).newPage();
    await p5.goto(BASE + "/app/#d=" + hash); await p5.waitForSelector("#grid [data-p]");
    const ops = await p5.textContent("#opcoes");
    ok(/Pagar hora extra[\s\S]*não resolve/.test(ops), "hora extra não resolve buraco de 5 h seguidas");
    ok(/meio período de \d+ h/.test(ops) && /turnos em dias específicos/.test(ops), "contratar sugere integral + meio período e explica por quê");
    ok(/33 turnos por semana/.test(await p5.textContent("#explicaTxt")) && /7 pessoas/.test(await p5.textContent("#explicaTxt")), "conta: 33 turnos pedem 7 pessoas");
    ok(/Economia de R\$ [\d.]+\/mês/.test(ops) && /economiza R\$/.test(await p5.textContent("#kpis")), "mostra a economia frente a contratar só em tempo integral");

    console.log("5c. aplicar a saída mais barata com 1 clique");
    const folha0 = await p5.evaluate(() => window.__j40h.metricas(window.__j40h.state).folha);
    await p5.click('[data-acao="contratar"]');
    const r = await p5.evaluate(() => { const J = window.__j40h, s = J.state, m = J.metricas(s); return { falta: m.falta, erros: m.erros, folha: m.folha, parc: s.equipe.filter(p => p.horas).length, plano: s.plano, A: J.calcular(s, "42", "A").falta, B: J.calcular(s, "42", "B").falta }; });
    ok(r.falta <= 0.01 && r.A <= 0.01 && r.B <= 0.01 && !r.erros, "42 h nas semanas A e B cobertas, sem ponto fora da lei (falta " + r.A + "/" + r.B + ")");
    ok(r.parc === 1 && Math.abs(r.folha - folha0 - 4601) < 2, "1 meio período com salário proporcional: folha sobe R$ " + Math.round(r.folha - folha0));
    ok(/Saída aplicada/.test(await p5.textContent("#iaDica")) && r.plano && r.plano.economia > 0, "aviso com antes e depois e economia guardada no plano");
    ok(/Economia com o plano do painel/.test(await p5.textContent("#opcoes")), "card de economia depois de aplicar");
    await p5.click('#iaDica [data-dica="desfazer"]');
    ok(await p5.evaluate(() => window.__j40h.state.equipe.length) === 5, "Desfazer volta para a equipe de 5");
    await p5.close();
  }

  console.log("6. simular contratação");
  const n0 = await page.locator("#grid tbody tr").count();
  const acao = page.locator('[data-acao="contratar"]');
  if (await acao.count()) {
    await acao.click();
    ok(await page.locator("#grid tbody tr").count() > n0, "pessoas novas entram na grade");
  } else ok(true, "sem horas descobertas: nada a simular");

  console.log("7. planilha");
  const dl = page.waitForEvent("download", { timeout: 20000 });
  await page.click("#btnXlsx");
  const arq = await dl;
  ok(/escala-5x2-padaria-exemplo\.xlsx$/.test(arq.suggestedFilename()), "baixa " + arq.suggestedFilename());

  console.log("8. layout de impressão (PDF)");
  await page.emulateMedia({ media: "print" });
  ok(!(await page.isVisible(".top")) && !(await page.isVisible(".side")) && await page.isVisible(".print-head"), "impressão esconde topo e sidebar e mostra o cabeçalho");
  if (SHOTS) await page.pdf({ path: path.join(SHOTS, "app.pdf"), format: "A4", landscape: true, printBackground: true });
  await page.emulateMedia({ media: "screen" });

  console.log("9. edita pessoa e dia pela grade");
  await page.click("[data-pessoa]");
  await page.fill("#pNome", "Joana Teste");
  await page.check('#pNaoPode [data-pnp="seg"]', { force: true });
  await page.click('#dlgPForm button[value="ok"]');
  ok(/Joana Teste/.test(await page.textContent("#grid tbody tr:first-child td.p")), "nome editado aparece na grade");
  ok(await page.isVisible("#pend"), "restrição nova mostra o aviso para montar de novo");
  await page.click("#btnRegen2"); await page.click("#btnRegen2");
  ok(!(await page.isVisible("#pend")), "montar de novo some com o aviso");
  const segJoana = await page.evaluate(() => { const s = window.__j40h.state, id = s.equipe[0].id; return ["A", "B"].map(sem => s.escalas[s.versao][sem][id].seg.tipo); });
  ok(segJoana.every(t => t === "folga"), "dia que não pode trabalhar vira folga nas semanas A e B");
  const n1 = await page.locator("#grid tbody tr").count();
  await page.click("#btnAddPessoa2");
  await page.fill("#pNome", "Pessoa Nova");
  await page.click('#dlgPForm button[value="ok"]');
  ok(await page.locator("#grid tbody tr").count() === n1 + 1, "adicionar pessoa pela grade");
  await page.click('[data-dia="dom"]');
  await page.uncheck("#dAberto");
  await page.click('#dlgDForm button[value="ok"]');
  ok(await page.locator("#grid .cell.fechado").count() === n1 + 1, "fechar domingo pelo cabeçalho do dia");
  await page.click("#perfilBtn");
  await page.click('[data-tema="dark"]');
  ok(await page.evaluate(() => document.documentElement.dataset.theme === "dark" && localStorage.getItem("j40h:tema") === "dark"), "tema escuro pelo menu de perfil");
  await page.click('[data-tema="system"]');
  ok(await page.evaluate(() => !document.documentElement.dataset.theme), "volta a seguir o sistema");

  console.log("9b. visão por turno");
  await page.click('#vistas [data-vista="turno"]');
  await page.waitForSelector("#grid.por-turno .pc");
  const nomesTurno = await page.$$eval("#grid.por-turno tbody td.p b", els => els.map(e => e.textContent));
  ok(nomesTurno.includes("Abertura") && nomesTurno.includes("Folga"), "linhas por turno: " + nomesTurno.join(", "));
  const est = await page.evaluate(() => window.__j40h.state);
  const trabalhamSeg = est.equipe.filter(p => (est.escalas[est.versao][est.semana][p.id] || {}).seg?.tipo === "turno").length;
  ok(await page.locator('#grid.por-turno tbody tr:not(.g-folga):not(.g-livre) .pc[data-d="seg"]').count() === trabalhamSeg, "cada pessoa que trabalha na segunda aparece num turno");
  await page.locator('#grid.por-turno .g-folga .pc').first().click();
  ok(await page.isVisible("#dlg"), "clicar na pessoa abre a edição do dia dela");
  await page.keyboard.press("Escape");
  ok(/A conta das horas/.test(await page.textContent("#explicaTxt")), "explicação de como a escala foi montada");
  ok(/Valor da hora/.test(await page.textContent("#custoCalc")), "explicação do cálculo dos custos");
  const contaT = await page.textContent("#explicaTxt");
  ok(/A conta dos turnos/.test(contaT) && /turnos por semana/.test(contaT), "explicação da conta dos turnos");
  ok(await page.evaluate(() => localStorage.getItem("j40h:vista")) === "turno", "visão escolhida fica guardada");
  ok(await page.locator('#explicaTxt a.lei[href*="planalto.gov.br"]').count() >= 5, "base legal com link para a lei");
  ok(/CLT, art\. 66/.test(await page.textContent("#explicaTxt")), "explicação cita o artigo do descanso de 11 h");

  console.log("9c. arrastar pessoas no quadro");
  const arrasta = async (de, para) => {
    // A grade é alta (cartões com almoço): centraliza a tela entre origem e destino para os dois caberem.
    await page.evaluate(([de, para]) => {
      const a = document.querySelector(de).getBoundingClientRect(), b = document.querySelector(para).getBoundingClientRect();
      const meio = (Math.min(a.top, b.top) + Math.max(a.bottom, b.bottom)) / 2;
      window.scrollTo({ top: window.scrollY + meio - innerHeight / 2 + 30, behavior: "instant" });
    }, [de, para]);
    const a = await page.locator(de).first().boundingBox(), b = await page.locator(para).first().boundingBox();
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2 + 10, { steps: 3 });
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
    await page.mouse.up();
  };
  const celEst = (id, d) => page.evaluate(([id, d]) => { const s = window.__j40h.state; return (s.escalas[s.versao][s.semana][id] || {})[d] || { tipo: "livre" }; }, [id, d]);
  const folgado = page.locator('#grid.por-turno .g-folga .pc[data-d="ter"]').first();
  const idF = await folgado.getAttribute("data-p");
  await arrasta(`#grid.por-turno .g-folga .pc[data-p="${idF}"][data-d="ter"]`, '#grid.por-turno tr.g-abertura td[data-ad="ter"]');
  const c1 = await celEst(idF, "ter");
  ok(c1.tipo === "turno", "arrastar da folga para a abertura põe a pessoa no turno (" + JSON.stringify(c1) + ")");
  ok(!(await page.isVisible("#dlg")), "arrastar não abre a edição");
  ok(await page.isVisible("#iaDica") && /Desfazer/.test(await page.textContent("#iaDica")), "mostra o que mudou com opção de desfazer");
  await page.click('#iaDica [data-dica="desfazer"]');
  ok((await celEst(idF, "ter")).tipo === "folga", "desfazer volta a folga");
  const trab = page.locator('#grid.por-turno tr.g-abertura .pc[data-d="seg"]').first();
  const idT = await trab.getAttribute("data-p");
  let dAlvo = null;
  for (const d of ["ter", "qua", "qui", "sex", "sab"]) if ((await celEst(idT, d)).tipo === "turno") { dAlvo = d; break; }
  await arrasta(`#grid.por-turno tr.g-abertura .pc[data-p="${idT}"][data-d="seg"]`, `#grid.por-turno tr.g-folga td[data-ad="${dAlvo}"]`);
  const seg2 = await celEst(idT, "seg"), alvo2 = await celEst(idT, dAlvo);
  ok(alvo2.tipo === "folga" && seg2.tipo === "turno", `arrastar para a folga de outro dia troca os dois dias (seg ${seg2.tipo}, ${dAlvo} ${alvo2.tipo})`);
  const folgasDepois = await page.evaluate(id => { const s = window.__j40h.state; return Object.values(s.escalas[s.versao][s.semana][id]).filter(c => c.tipo !== "turno").length; }, idT);
  ok(folgasDepois >= 2, "a troca entre dias mantém as folgas da semana");
  await page.click('#vistas [data-vista="pessoa"]');

  console.log("10. celular");
  const m = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await m.goto(BASE + "/app/#d=" + hash);
  await m.waitForSelector("#grid [data-p]");
  const largura = await m.evaluate(() => document.documentElement.scrollWidth);
  ok(largura <= 390, "sem rolagem horizontal da página no celular (" + largura + "px)");
  if (SHOTS) await m.screenshot({ path: path.join(SHOTS, "app-mobile.png"), fullPage: true });

  console.log("11. sem link: abre exemplo");
  const p2 = await (await browser.newContext()).newPage();
  await p2.goto(BASE + "/app/");
  await p2.waitForSelector("#grid [data-p]");
  ok(await p2.evaluate(() => document.querySelector("#cfg").open), "exemplo abre com a configuração aberta");

  console.log("12. virada do rodízio (domingo da B → segunda da A)");
  const virada = await p2.evaluate(() => {
    const J = window.__j40h, D = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"];
    const T = { tipo: "turno", inicio: "08:00", fim: "17:00" }, F = { tipo: "folga" };
    // Mercado fictício: 9 pessoas, 4 ao mesmo tempo, 7 dias (o motor sem o reparo deixava alguém 8 dias seguidos).
    const f = {};
    D.forEach(d => { f[d] = { abre: d === "qui" || d === "sex" || d === "dom" ? "07:00" : "07:30", fecha: d === "dom" ? "12:00" : d === "sex" ? "19:00" : "20:00", pessoas: 4 }; });
    const s = { negocio: { nome: "Mercado Exemplo", tipo: "Mercado" }, funcionamento: f, custos: { salario: 1621, encargos: 1.7, he: 50 }, versao: "42", semana: "A", intervalo: "fora",
      equipe: Array.from({ length: 9 }, (_, i) => ({ id: "p" + i, nome: "Pessoa " + (i + 1), funcao: "" })) };
    J.gerarTudo(s);
    const erros = s2 => ["40", "42"].flatMap(v => ["A", "B"].flatMap(w => J.calcular(s2, v, w).erros));
    const montada = erros(s);
    // Grade à mão: folga seg/ter na A e sáb/dom na B. Da quarta da A ao domingo da B são 10 dias seguidos.
    const g = { A: { p0: {} }, B: { p0: {} } };
    D.forEach(d => { g.A.p0[d] = d === "seg" || d === "ter" ? F : T; g.B.p0[d] = d === "sab" || d === "dom" ? F : T; });
    const m = { negocio: s.negocio, funcionamento: f, custos: s.custos, versao: "42", semana: "B", intervalo: "fora",
      equipe: [{ id: "p0", nome: "Ana", funcao: "" }], escalas: { 42: g, 40: g } };
    return { montada, manual: J.calcular(m, "42", "B").erros.concat(J.calcular(m, "42", "A").erros) };
  });
  ok(!virada.montada.some(e => /dias seguidos|semana [AB]/.test(e)), "escala montada sem mais de 6 dias seguidos na virada" + (virada.montada.length ? ": " + virada.montada[0] : ""));
  ok(virada.manual.some(e => /Ana trabalha 10 dias seguidos, de quarta da semana A a sexta da semana B/.test(e)), "alerta de dias seguidos na virada A → B");

  console.log("13. regressão da montagem (contas sem os campos novos)");
  const montagens = await p2.evaluate(est => {
    const J = window.__j40h, D = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"], out = {};
    const base = { custos: { salario: 1800, encargos: 1.7, he: 50 }, versao: "42", semana: "A", intervalo: "fora" };
    const mercado = {}; D.forEach(d => { mercado[d] = { abre: d === "qui" || d === "sex" || d === "dom" ? "07:00" : "07:30", fecha: d === "dom" ? "12:00" : d === "sex" ? "19:00" : "20:00", pessoas: 4 }; });
    const padaria = {}; D.forEach(d => { padaria[d] = d === "dom" ? { abre: "07:00", fecha: "13:00", pessoas: 2 } : { abre: "06:00", fecha: "19:00", pessoas: 2 }; });
    const casos = {
      topo: Object.assign({}, base, JSON.parse(JSON.stringify(est))),
      mercado: Object.assign({}, base, { negocio: { nome: "Mercado Exemplo", tipo: "Mercado" }, funcionamento: mercado, equipe: Array.from({ length: 9 }, (_, i) => ({ id: "p" + i, nome: "Pessoa " + (i + 1), funcao: "" })) }),
      padaria: Object.assign({}, base, { negocio: { nome: "Padaria Exemplo", tipo: "Padaria" }, funcionamento: padaria, equipe: ["Ana", "Bia", "Caio", "Duda", "Edu"].map((n, i) => ({ id: "p" + i, nome: n, funcao: "atendente" })) }),
    };
    for (const k in casos) { J.gerarTudo(casos[k]); out[k] = JSON.stringify(casos[k].escalas); }
    return out;
  }, estado);
  const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "app-base.json");
  if (process.env.GRAVAR) { fs.writeFileSync(FIX, JSON.stringify(montagens, null, 1)); console.log("  fixture gravada"); }
  else {
    const base = JSON.parse(fs.readFileSync(FIX, "utf8"));
    const dif = Object.keys(base).filter(k => base[k] !== montagens[k]);
    ok(!dif.length, "mesma escala de antes" + (dif.length ? ": " + dif.join(", ") : ""));
  }

  console.log("14. par que não folga junto e domingo da mulher");
  const D7 = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"];
  const sete = {}; D7.forEach(d => { sete[d] = { abre: "06:00", fecha: "19:00", pessoas: 2 }; });
  const baseP = { negocio: { nome: "Padaria Exemplo", tipo: "Padaria" }, funcionamento: sete, custos: { salario: 1800, encargos: 1.7, he: 50 }, versao: "42", semana: "A", intervalo: "fora" };
  const r14 = await p2.evaluate(([b, D]) => {
    const J = window.__j40h, c = o => JSON.parse(JSON.stringify(o)), out = {};
    const n = J.normalizar(Object.assign(c(b), { equipe: [{ id: "p0", nome: "Ana", naoFolgaCom: ["p1", "zz", "p0"] }, { id: "p1", nome: "Bia" }, { id: "p2", nome: "Caio", sexo: "X" }] }));
    out.norm = n.equipe.map(p => [p.naoFolgaCom, p.sexo]);
    const par = Object.assign(c(b), { equipe: ["Ana", "Bia", "Caio", "Duda", "Edu"].map((x, i) => ({ id: "p" + i, nome: x, funcao: "atendente", naoFolgaCom: i === 0 ? ["p1"] : i === 1 ? ["p0"] : [] })) });
    J.gerarTudo(par);
    out.par = ["42", "40"].flatMap(v => ["A", "B"].flatMap(w => J.conflitosPar(par, v, w)));
    const dup = Object.assign(c(b), { equipe: ["Ana", "Ana", "Caio", "Duda", "Edu"].map((x, i) => ({ id: "p" + i, nome: x, funcao: "", naoFolgaCom: i === 0 ? ["p2"] : i === 2 ? ["p0"] : [] })) });
    J.gerarTudo(dup);
    out.dup = ["42", "40"].flatMap(v => ["A", "B"].flatMap(w => J.conflitosPar(dup, v, w)));
    const merc = {}; D.forEach(d => { merc[d] = { abre: "07:00", fecha: d === "dom" ? "12:00" : "20:00", pessoas: 4 }; });
    const mu = Object.assign(c(b), { funcionamento: merc, equipe: Array.from({ length: 9 }, (_, i) => ({ id: "p" + i, nome: "Pessoa " + (i + 1), funcao: "", sexo: i < 4 ? "F" : "" })) });
    J.gerarTudo(mu);
    out.mulher = ["42", "40"].flatMap(v => J.mulheresSemDomingo(mu, v));
    // Grade à mão: Ana (mulher) trabalha os dois domingos; Caio (homem) também.
    const T = { tipo: "turno", inicio: "06:00", fim: "15:00" }, F = { tipo: "folga" }, g = {};
    ["A", "B"].forEach(w => { g[w] = {}; ["p0", "p2"].forEach(id => { g[w][id] = {}; D.forEach(d => { g[w][id][d] = d === "seg" || d === "ter" ? F : T; }); }); });
    const dom = Object.assign(c(b), { equipe: [{ id: "p0", nome: "Ana", funcao: "", sexo: "F" }, { id: "p2", nome: "Caio", funcao: "" }], escalas: { 42: g, 40: c(g) } });
    out.lei = J.problemasLei(dom, "42").map(x => x.txt);
    out.domingo = J.metricas(dom).domingo;
    return out;
  }, [baseP, D7]);
  ok(JSON.stringify(r14.norm) === JSON.stringify([[["p1"], ""], [["p0"], ""], [[], ""]]), "normalizar simetriza o par, tira id inexistente e sexo inválido: " + JSON.stringify(r14.norm));
  ok(!r14.par.length, "escala montada sem o par folgando junto" + (r14.par.length ? ": " + JSON.stringify(r14.par) : ""));
  ok(!r14.dup.length, "nomes repetidos: par respeitado" + (r14.dup.length ? ": " + JSON.stringify(r14.dup) : ""));
  ok(!r14.mulher.length, "4 mulheres no mercado: todas folgam domingo em A ou B" + (r14.mulher.length ? ": " + r14.mulher.join(", ") : ""));
  ok(r14.lei.some(t => /Ana/.test(t) && /CLT, art\. 386/.test(t)) && r14.lei.some(t => /Caio/.test(t) && /10\.101/.test(t) && !/Ana/.test(t)), "alerta da mulher cita o art. 386 e o geral fica só com o homem");
  ok(r14.domingo === 2, "métrica de domingo continua contando todos");
  // Pela tela: grade à mão com Ana e Bia de folga na quinta da A; Bia em meio período.
  {
    const T = { tipo: "turno", inicio: "06:00", fim: "15:00" }, F = { tipo: "folga" }, g = { A: {}, B: {} };
    ["p0", "p1"].forEach(id => ["A", "B"].forEach(w => { g[w][id] = {}; D7.forEach(d => { g[w][id][d] = (w === "A" ? ["qui", "dom"] : ["seg", "ter"]).includes(d) ? (id === "p0" && w === "A" && d === "dom" ? T : F) : T; }); }));
    g.A.p0.sab = F;
    const est = Object.assign({}, baseP, { equipe: [{ id: "p0", nome: "Ana", funcao: "", naoFolgaCom: ["p1"] }, { id: "p1", nome: "Bia", funcao: "", horas: 20, naoFolgaCom: ["p0"] }], escalas: { 42: g, 40: JSON.parse(JSON.stringify(g)) } });
    const p3 = await (await browser.newContext()).newPage();
    const e3 = []; p3.on("pageerror", e => e3.push(e.message));
    await p3.goto(BASE + "/app/#d=" + Buffer.from(JSON.stringify(est)).toString("base64url"));
    await p3.waitForSelector("#grid [data-p], #grid button.cell");
    const txt = await p3.textContent("#alertas");
    ok(/Ana e Bia folgam no mesmo dia \(quinta, semana A\), mas foram marcadas para não folgar juntas\./.test(txt), "alerta do par na tela");
    ok(await p3.evaluate(() => window.__j40h.metricas(window.__j40h.state).pares) === 3, "métrica conta as 3 folgas juntas (qui da A; seg e ter da B)");
    ok(!e3.length, "par com meio período sem erro de JavaScript" + (e3.length ? ": " + e3.join(" | ") : ""));
    await p3.close();
  }

  console.log("15. cadastro: sexo e não folgar junto");
  {
    const p4 = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
    await p4.addInitScript(() => { try { localStorage.setItem("j40h:vista", "pessoa"); } catch (e) {} });
    const e4 = []; p4.on("pageerror", e => e4.push(e.message));
    await p4.goto(BASE + "/app/#d=" + hash);
    await p4.waitForSelector("#grid button.cell");
    await p4.click('#grid [data-pessoa="p0"]');
    await p4.selectOption("#pSexo", "F");
    await p4.check('#pJuntos [data-pj="p1"]', { force: true });
    await p4.click('#dlgPForm button[value="ok"]');
    const st = await p4.evaluate(() => { const s = window.__j40h.state; return { a: s.equipe[0], b: s.equipe[1], pend: !!s.pendente }; });
    ok(st.a.sexo === "F" && JSON.stringify(st.a.naoFolgaCom) === '["p1"]' && JSON.stringify(st.b.naoFolgaCom) === '["p0"]', "salvar grava sexo e o par dos dois lados");
    ok(st.pend, "mudança de sexo/par pede para montar de novo");
    await p4.click('#grid [data-pessoa="p1"]');
    ok(await p4.isChecked('#pJuntos [data-pj="p0"]'), "ficha da Bia mostra a Ana marcada");
    await p4.click("#pRemover"); await p4.click("#pRemover");
    const rest = await p4.evaluate(() => window.__j40h.state.equipe[0].naoFolgaCom);
    ok(Array.isArray(rest) && !rest.length, "remover a Bia tira ela do par da Ana");
    ok(!e4.length, "cadastro sem erro de JavaScript" + (e4.length ? ": " + e4.join(" | ") : ""));
    await p4.close();
  }

  console.log("16. proposta da IA com sexo e par");
  {
    const r16 = await p2.evaluate(b => {
      const J = window.__j40h, base = Object.assign(JSON.parse(JSON.stringify(b)), { equipe: [
        { id: "p0", nome: "Ana", funcao: "", sexo: "F", naoFolgaCom: [] }, { id: "p1", nome: "Bia", funcao: "" }, { id: "p2", nome: "Caio", funcao: "", sexo: "M" }] });
      J.gerarTudo(base);
      const eq = base.equipe.map(p => ({ id: p.id, nome: p.nome, funcao: "", salario: 0, horas: 0, folgaFixa: "", naoPode: [] }));
      const com = J.aplicarProposta({ equipe: eq.map((p, i) => Object.assign({}, p, i === 0 ? { sexo: "F", naoFolgaCom: ["p1"] } : { sexo: "", naoFolgaCom: [] })), remontar: true, celulas: [] }, base);
      const sem = J.aplicarProposta({ equipe: eq, remontar: true, celulas: [] }, base);
      const sm = J.semanasIA(com);
      return { com: com.equipe.map(p => [p.sexo, p.naoFolgaCom]), sem: sem.equipe.map(p => [p.sexo, p.naoFolgaCom || []]),
        conf: ["A", "B"].every(w => Array.isArray(sm[w].paresFolgandoJuntos)) && Array.isArray(sm.mulheresSemDomingoNasSemanasAeB) };
    }, baseP);
    ok(JSON.stringify(r16.com) === JSON.stringify([["F", ["p1"]], ["", ["p0"]], ["", []]]), "proposta grava sexo e o par dos dois lados: " + JSON.stringify(r16.com));
    ok(r16.conf, "conferência da IA recebe pares e mulheres sem domingo por semana");
    ok(JSON.stringify(r16.sem) === JSON.stringify([["F", []], ["", []], ["M", []]]), "proposta sem os campos mantém os valores antigos: " + JSON.stringify(r16.sem));
  }

  console.log("17. revisão final");
  {
    const r17 = await p2.evaluate(b => {
      const J = window.__j40h, base = Object.assign(JSON.parse(JSON.stringify(b)), { equipe: [
        { id: "p0", nome: "Ana", funcao: "", naoFolgaCom: ["p1"] }, { id: "p1", nome: "Bia", funcao: "", naoFolgaCom: ["p0"] }, { id: "p2", nome: "Caio", funcao: "" }] });
      J.gerarTudo(base);
      const eq = base.equipe.map(p => ({ id: p.id, nome: p.nome, funcao: "", salario: 0, horas: 0, folgaFixa: "", naoPode: [], sexo: "", naoFolgaCom: p.id === "p1" ? ["p0"] : [] }));
      return J.aplicarProposta({ equipe: eq, remontar: true, celulas: [] }, base).equipe.map(p => p.naoFolgaCom);
    }, baseP);
    const r17b = await p2.evaluate(([b, D]) => {
      const J = window.__j40h, merc = {};
      D.forEach(d => { merc[d] = { abre: "07:00", fecha: d === "dom" ? "13:00" : "20:00", pessoas: 3 }; });
      const s = Object.assign(JSON.parse(JSON.stringify(b)), { funcionamento: merc, equipe: Array.from({ length: 5 }, (_, i) => ({ id: "p" + i, nome: "Pessoa " + (i + 1), funcao: "" }))
        .concat([{ id: "p9", nome: "Bia", funcao: "", sexo: "F", horas: 24 }]) });
      J.gerarTudo(s);
      return { sem: ["42", "40"].flatMap(v => J.mulheresSemDomingo(s, v)), dom: ["A", "B"].map(w => (s.escalas["42"][w].p9 || {}).dom) };
    }, [baseP, D7]);
    ok(!r17b.sem.length, "mulher em meio período folga no domingo em A ou B: " + JSON.stringify(r17b.dom));
    ok(JSON.stringify(r17) === "[[],[],[]]", "IA tirar o par de um lado só desfaz o par: " + JSON.stringify(r17));
  }

  console.log("18. intervalo de 2 h");
  const durMin = c => { const m = h => parseInt(h) * 60 + +h.slice(3); let a = m(c.inicio), b = m(c.fim); if (b <= a) b += 1440; return b - a; };
  {
    const r18 = await p2.evaluate(b => {
      const J = window.__j40h, c = o => JSON.parse(JSON.stringify(o));
      const norm = [undefined, 120, 90].map(x => J.normalizar(Object.assign(c(b), { intervaloMin: x, equipe: [{ id: "p0", nome: "Ana" }] })).intervaloMin);
      const eq = ["Ana", "Bia", "Caio", "Duda", "Edu"].map((n, i) => ({ id: "p" + i, nome: n, funcao: "" }));
      const s = Object.assign(c(b), { intervaloMin: 120, equipe: eq });
      J.gerarTudo(s);
      const cels = ["A", "B"].flatMap(w => eq.flatMap(p => Object.values(s.escalas["42"][w][p.id]).filter(x => x.tipo === "turno")));
      const horas = ["A", "B"].flatMap(w => J.calcular(s, "42", w).pessoas.map(p => p.horas));
      const d1 = Object.assign(c(b), { intervalo: "dentro", intervaloMin: 120, equipe: c(eq) }), d2 = Object.assign(c(b), { intervalo: "dentro", intervaloMin: 60, equipe: c(eq) });
      J.gerarTudo(d1); J.gerarTudo(d2);
      return { norm, cels, horas, dentro: JSON.stringify(d1.escalas) === JSON.stringify(d2.escalas) };
    }, baseP);
    ok(JSON.stringify(r18.norm) === "[60,120,60]", "normalizar: intervaloMin 60 por padrão, 120 quando escolhido: " + JSON.stringify(r18.norm));
    ok(r18.cels.length && r18.cels.every(x => durMin(x) === 624 || x.rotulo === "Turno único"), "2 h: turno de quem é integral = 8h24 + 2 h na loja");
    ok(r18.horas.every(h => h <= 42 + 1e-9), "2 h: ninguém passa de 42 h");
    ok(r18.dentro, "almoço dentro do turno: intervaloMin não muda nada");

    const est18 = Object.assign({}, baseP, { intervalo: "fora", equipe: ["Ana", "Bia", "Caio", "Duda", "Edu"].map((n, i) => ({ id: "p" + i, nome: n, funcao: "" })) });
    const p6 = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
    await p6.addInitScript(() => { try { localStorage.setItem("j40h:vista", "pessoa"); } catch (e) {} });
    const e6 = []; p6.on("pageerror", e => e6.push(e.message));
    await p6.goto(BASE + "/app/#d=" + Buffer.from(JSON.stringify(est18)).toString("base64url"));
    await p6.waitForSelector("#grid button.cell");
    const antes18 = await p6.evaluate(() => JSON.stringify(window.__j40h.state.escalas));
    await p6.click("#cfg > summary");
    await p6.selectOption("#fIntervalo", "120");
    const st18 = await p6.evaluate(() => { const s = window.__j40h.state; return { im: s.intervaloMin, t: s.escalas["42"].A.p0 }; });
    ok(st18.im === 120 && Object.values(st18.t).some(x => x.tipo === "turno" && durMin(x) === 624), "trocar para 2 h remonta a escala");
    const alms = await p6.$$eval("#grid small.alm", xs => xs.map(x => x.textContent));
    const dif = t => { const m = t.match(/(\d+)h(\d\d)?–(\d+)h(\d\d)?/); return m ? (+m[3] * 60 + +(m[4] || 0)) - (+m[1] * 60 + +(m[2] || 0)) : -1; };
    ok(alms.length && alms.every(t => dif(t) === 120), "grade mostra almoço de 2 h: " + alms.slice(0, 3).join(", "));
    await p6.click('[data-dica="desfazer"]');
    ok(await p6.evaluate(a => window.__j40h.state.intervaloMin === 60 && JSON.stringify(window.__j40h.state.escalas) === a, antes18), "Desfazer volta para 1 h e a escala de antes");
    await p6.goto(BASE + "/app/#d=" + Buffer.from(JSON.stringify(Object.assign({}, est18, { intervalo: "dentro" }))).toString("base64url"));
    await p6.reload();
    await p6.waitForSelector("#grid button.cell");
    ok(await p6.isDisabled("#fIntervalo"), "almoço dentro do turno: escolha do intervalo desativada");
    ok(!e6.length, "intervalo sem erro de JavaScript" + (e6.length ? ": " + e6.join(" | ") : ""));
    await p6.close();
  }

  console.log("19. jornada própria");
  {
    const r19 = await p2.evaluate(b => {
      const J = window.__j40h, c = o => JSON.parse(JSON.stringify(o)), out = {};
      out.norm = ["6", 9, 0, undefined].map(x => J.normalizar(Object.assign(c(b), { equipe: [{ id: "p0", nome: "Ana", horasDia: x }] })).equipe[0].horasDia);
      const eq = extra => ["Ana", "Bia", "Caio", "Duda", "Edu"].map((n, i) => Object.assign({ id: "p" + i, nome: n, funcao: "" }, i === 0 ? extra : {}));
      const s = J.normalizar(Object.assign(c(b), { equipe: eq({ horasDia: 6 }) }));
      const dur = x => { const m = h => parseInt(h) * 60 + +h.slice(3); let a = m(x.inicio), e = m(x.fim); if (e <= a) e += 1440; return e - a; };
      out.ana = ["42", "40"].flatMap(v => ["A", "B"].map(w => {
        const cs = Object.values(s.escalas[v][w].p0), ts = cs.filter(x => x.tipo === "turno");
        return { durs: ts.map(dur), folgas: cs.length - ts.length, horas: J.calcular(s, v, w).pessoas[0].horas };
      }));
      const s24 = J.normalizar(Object.assign(c(b), { equipe: eq({ horasDia: 6, horas: 24 }) }));
      out.lim24 = ["A", "B"].map(w => { const p = J.calcular(s24, "42", w).pessoas[0]; return [p.limite, p.horas]; });
      const s8 = J.normalizar(Object.assign(c(b), { equipe: eq({ horasDia: 8 }) }));
      out.j8 = [J.jornadaPropria(s8.equipe[0], "40"), J.jornadaPropria(s8.equipe[0], "42")];
      out.j8dur = Object.values(s8.escalas["42"].A.p0).filter(x => x.tipo === "turno").map(dur);
      const sem = J.normalizar(Object.assign(c(b), { equipe: eq({}) }));
      out.folha = [J.metricas(sem).folha, J.metricas(s).folha];
      const ed = c(s); ed.escalas["42"].A.p0.seg = { tipo: "turno", inicio: "06:00", fim: "15:00", rotulo: "" };
      out.aviso = J.calcular(ed, "42", "A").avisos;
      return out;
    }, baseP);
    ok(JSON.stringify(r19.norm) === "[6,8.4,null,null]", "normalizar horasDia: " + JSON.stringify(r19.norm));
    ok(r19.ana.every(x => x.durs.length && x.durs.every(d => d === 375) && x.folgas === 2 && x.horas <= 30 + 1e-9), "Ana com 6 h por dia em 42/40, A/B, mesmo depois dos reparos: " + JSON.stringify(r19.ana));
    ok(r19.lim24.every(([l, h]) => l === 24 && h <= 24 + 1e-9), "horas por semana menor limita a semana: " + JSON.stringify(r19.lim24));
    ok(JSON.stringify(r19.j8) === "[false,true]" && r19.j8dur.every(d => d === 540), "8 h por dia: integral na de 40 h, jornada própria na de 42 h");
    const esperado = 1800 * 1.7 * (1 - 30 / 42);
    ok(Math.abs(r19.folha[0] - r19.folha[1] - esperado) < 1, "custo proporcional às 30 h: " + JSON.stringify(r19.folha));
    ok(r19.aviso.some(a => /Ana faz 8 h na segunda: acima da jornada própria de 6 h por dia/.test(a)), "aviso de dia acima da jornada própria: " + JSON.stringify(r19.aviso));

    const p7 = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
    await p7.addInitScript(() => { try { localStorage.setItem("j40h:vista", "pessoa"); } catch (e) {} });
    const e7 = []; p7.on("pageerror", e => e7.push(e.message));
    await p7.goto(BASE + "/app/#d=" + hash);
    await p7.waitForSelector("#grid button.cell");
    await p7.click('#grid [data-pessoa="p0"]');
    await p7.fill("#pHorasDia", "6");
    await p7.click('#dlgPForm button[value="ok"]');
    const st19 = await p7.evaluate(() => { const s = window.__j40h.state; return { hd: s.equipe[0].horasDia, pend: !!s.pendente }; });
    ok(st19.hd === 6 && st19.pend, "ficha grava horas por dia e pede para montar de novo");
    ok((await p7.textContent('#equipeStrip [data-pessoa="p0"]')).includes("6 h/dia"), "chip mostra 6 h/dia");
    ok(!e7.length, "jornada própria sem erro de JavaScript" + (e7.length ? ": " + e7.join(" | ") : ""));
    await p7.close();
  }

  console.log("20. IA: jornada e intervalo");
  {
    const r20 = await p2.evaluate(b => {
      const J = window.__j40h, c = o => JSON.parse(JSON.stringify(o));
      const s = J.normalizar(Object.assign(c(b), { equipe: ["Ana", "Bia", "Caio"].map((n, i) => Object.assign({ id: "p" + i, nome: n, funcao: "" }, i === 0 ? { horasDia: 6, horas: 24 } : {})) }));
      const ctx = J.contextoIA(s);
      const igual = J.aplicarProposta({ funcionamento: ctx.funcionamento, equipe: ctx.equipe, intervaloMin: ctx.regras.intervaloMin, remontar: true, celulas: [] }, s);
      const semCampo = J.aplicarProposta({ equipe: ctx.equipe.map(p => { const q = Object.assign({}, p); delete q.horasDia; return q; }), remontar: true, celulas: [] }, s);
      const dois = J.aplicarProposta({ equipe: ctx.equipe, intervaloMin: 120, remontar: true, celulas: [] }, s);
      const dur = x => { const m = h => parseInt(h) * 60 + +h.slice(3); let a = m(x.inicio), e = m(x.fim); if (e <= a) e += 1440; return e - a; };
      return { ctx: [ctx.equipe[0].horasDia, ctx.equipe[0].horas, ctx.regras.intervaloMin], igual: [igual.equipe[0].horasDia, igual.equipe[0].horas, igual.intervaloMin],
        semCampo: semCampo.equipe[0].horasDia, dois: [dois.intervaloMin, Object.values(dois.escalas["42"].A.p1).some(x => x.tipo === "turno" && dur(x) === 624)] };
    }, baseP);
    ok(JSON.stringify(r20.ctx) === "[6,24,60]", "contexto da IA leva horasDia, horas e intervaloMin: " + JSON.stringify(r20.ctx));
    ok(JSON.stringify(r20.igual) === "[6,24,60]", "proposta sem mudança mantém a jornada própria: " + JSON.stringify(r20.igual));
    ok(r20.semCampo === 6, "proposta sem horasDia mantém o antigo");
    ok(JSON.stringify(r20.dois) === "[120,true]", "proposta com intervalo de 2 h remonta: " + JSON.stringify(r20.dois));
  }

  console.log("21. revisão final");
  {
    const r21 = await p2.evaluate(est => {
      const J = window.__j40h, c = o => JSON.parse(JSON.stringify(o)), out = {};
      const erros = (s, nomes) => ["42", "40"].flatMap(v => ["A", "B"].flatMap(w => J.calcular(s, v, w).erros.filter(e => nomes.some(n => e.startsWith(n + " ")))));
      const a7 = J.normalizar(Object.assign(c(est), { intervalo: "fora", equipe: c(est.equipe).map((p, i) => Object.assign(p, i === 0 ? { horasDia: 7 } : {})) }));
      out.descanso = erros(a7, ["Ana"]);
      const par = J.normalizar(Object.assign(c(est), { intervalo: "fora", equipe: c(est.equipe).map((p, i) => Object.assign(p, i === 0 ? { horasDia: 7 } : i === 1 ? { horasDia: 7, horas: 20 } : {})) }));
      out.semana = erros(par, ["Ana", "Bia"]);
      const curto = {}; ["seg", "ter", "qua", "qui", "sex", "sab", "dom"].forEach(d => { curto[d] = { abre: "07:00", fecha: "15:00", pessoas: 1 }; });
      const sc = J.normalizar(Object.assign(c(est), { funcionamento: curto, intervalo: "fora", equipe: c(est.equipe).map((p, i) => Object.assign(p, i === 0 ? { horasDia: 6 } : {})) }));
      out.dia = J.turnoDoGrupo("dia", "seg", "", sc.equipe[0], sc);
      return out;
    }, estado);
    ok(!r21.descanso.length, "Ana com 7 h por dia sem erro de descanso: " + JSON.stringify(r21.descanso));
    ok(!r21.semana.length, "mesmo tamanho de turno com limites diferentes: ninguém passa da semana: " + JSON.stringify(r21.semana));
    const dd = r21.dia ? durMin(r21.dia) : 0;
    ok(dd > 0 && dd <= 375, "arrastar para o turno do dia respeita a jornada própria: " + JSON.stringify(r21.dia));
    const p8 = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
    await p8.addInitScript(() => { try { localStorage.setItem("j40h:vista", "pessoa"); } catch (e) {} });
    await p8.goto(BASE + "/app/#d=" + Buffer.from(JSON.stringify(Object.assign({}, estado, { intervalo: "fora" }))).toString("base64url"));
    await p8.waitForSelector("#grid button.cell");
    await p8.click("#cfg > summary");
    await p8.selectOption("#fIntervalo", "120");
    ok((await p8.textContent("#gradeNota")).includes("2 h de almoço"), "nota da grade fala em 2 h de almoço");
    ok((await p8.textContent("#iaDica")).includes("2 h de almoço") && !(await p8.textContent("#iaDica")).includes("mais longo"), "dica da troca diz o almoço novo, sem 'mais longo'");
    await p8.close();
  }

  console.log("22. funções e picos (dados)");
  {
    const r22 = await p2.evaluate(est => {
      const J = window.__j40h, c = o => JSON.parse(JSON.stringify(o)), out = {};
      const n = J.normalizar(Object.assign(c(est), { intervalo: "fora", picos: [
        { dias: ["seg"], inicio: "11:00", fim: "14:00", funcao: "zz", pessoas: 0 },
        { dias: ["seg"], inicio: "11:00", fim: "11:00", funcao: "", pessoas: 1 },
        { dias: ["seg"], inicio: "xx", fim: "14:00", funcao: "", pessoas: 1 }] }));
      out.funcoes = n.funcoes.map(f => f.nome).sort();
      out.ids = new Set(n.funcoes.map(f => f.id)).size;
      out.picos = n.picos.map(p => [p.funcao, p.pessoas]);
      const cx = n.funcoes.find(f => f.nome === "caixa").id;
      const comP = picos => J.normalizar(Object.assign(c(est), { intervalo: "fora", funcoes: n.funcoes, picos }));
      const sT = comP([{ dias: ["seg"], inicio: "11:00", fim: "14:00", funcao: "", pessoas: 4 }]);
      const sC = comP([{ dias: ["seg"], inicio: "11:00", fim: "14:00", funcao: cx, pessoas: 1 }]);
      out.nec = [J.necessidade(sT, "seg", 720).total, J.necessidade(sT, "seg", 600).total, J.necessidade(sC, "seg", 720).porFuncao.caixa];
      const s0 = comP([]);
      out.falta = [J.calcular(s0, "42", "A").dias.seg.blocos.filter(b => b.need === 4).length, J.calcular(sT, "42", "A").dias.seg.blocos.filter(b => b.need === 4).length];
      const sF = comP([{ dias: ["seg"], inicio: "18:00", fim: "20:00", funcao: "", pessoas: 5 }]);
      out.fora = J.calcular(sF, "42", "A").dias.seg.blocos.filter(b => b.need === 5).length;
      return out;
    }, estado);
    ok(JSON.stringify(r22.funcoes) === '["atendente","caixa"]' && r22.ids === 2, "funções nascem da equipe: " + JSON.stringify(r22.funcoes));
    ok(JSON.stringify(r22.picos) === '[["",1]]', "pico com função inexistente vira qualquer; inválidos somem: " + JSON.stringify(r22.picos));
    ok(JSON.stringify(r22.nec) === "[4,2,1]", "necessidade: total e por função: " + JSON.stringify(r22.nec));
    ok(r22.falta[0] === 0 && r22.falta[1] === 6, "pico entra na necessidade da cobertura: " + JSON.stringify(r22.falta));
    ok(r22.fora === 2, "pico depois do fechamento conta só no aberto");
  }

  console.log("22b. almoço fora do pico e alerta de pico");
  {
    const r = await p2.evaluate(est => {
      const J = window.__j40h, c = o => JSON.parse(JSON.stringify(o)), out = {};
      const n = J.normalizar(Object.assign(c(est), { intervalo: "fora" }));
      const cx = n.funcoes.find(f => f.nome === "caixa").id;
      const com = (picos, extra) => J.normalizar(Object.assign(c(est), { intervalo: "fora", funcoes: n.funcoes, picos }, extra || {}));
      const s1 = com([{ dias: ["seg", "ter", "qua", "qui", "sex"], inicio: "11:00", fim: "14:00", funcao: cx, pessoas: 1 }]);
      out.pico1 = ["42", "40"].flatMap(v => ["A", "B"].flatMap(w => J.calcular(s1, v, w).picos.map(x => v + w + x.d + ":" + x.ini)));
      const s3 = com([{ dias: ["seg"], inicio: "11:00", fim: "14:00", funcao: cx, pessoas: 3 }]);
      out.m3 = J.metricas(s3).picos; out.m0 = J.metricas(com([])).picos;
      out.prob = J.problemas(J.metricas(com([])), J.metricas(s3));
      const fs2 = n.funcoes.concat([{ id: "pd", nome: "padeiro" }]);
      const sp = J.normalizar(Object.assign(c(est), { intervalo: "fora", funcoes: fs2, picos: [{ dias: ["ter"], inicio: "06:00", fim: "08:00", funcao: "pd", pessoas: 1 }] }));
      out.padeiro = J.calcular(sp, "42", "A").picos.map(x => x.funcao + x.def);
      const big = com([{ dias: ["seg", "ter", "qua", "qui", "sex", "sab"], inicio: "10:00", fim: "15:00", funcao: "", pessoas: 6 }]);
      out.contratar = J.metricas(big).cus.ops.some(o => o.id === "contratar" && o.plano);
      return out;
    }, estado);
    ok(!r.pico1.length, "um caixa no pico de seg a sex, com almoço fora do pico: " + JSON.stringify(r.pico1));
    ok(r.m3 > 0 && r.m0 === 0 && r.prob.some(t => /pico/.test(t)), "métrica e antes/depois contam pico descoberto: " + JSON.stringify([r.m3, r.prob]));
    ok(JSON.stringify(r.padeiro) === '["padeiro1"]', "pico de função que ninguém tem: alerta, sem travar: " + JSON.stringify(r.padeiro));
    ok(r.contratar, "pico alto entra na sugestão de contratar");
    const p9 = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
    await p9.addInitScript(() => { try { localStorage.setItem("j40h:vista", "pessoa"); } catch (e) {} });
    const e9 = []; p9.on("pageerror", e => e9.push(e.message));
    const est9 = Object.assign({}, estado, { intervalo: "fora", funcoes: [{ id: "fa", nome: "atendente" }, { id: "fc", nome: "caixa" }], picos: [{ id: "k1", dias: ["seg"], inicio: "11:00", fim: "14:00", funcao: "fc", pessoas: 3 }] });
    await p9.goto(BASE + "/app/#d=" + Buffer.from(JSON.stringify(est9)).toString("base64url"));
    await p9.waitForSelector("#grid button.cell");
    const al = await p9.textContent("#alertas");
    ok(/Segunda 11h–14h: faltam? \d caixa/.test(al), "alerta 'Segunda 11h–14h: falta(m) N caixa'");
    ok(!e9.length, "pico sem erro de JavaScript" + (e9.length ? ": " + e9.join(" | ") : ""));
    await p9.close();
  }

  console.log("24. telas de função e pico");
  {
    const pa = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
    await pa.addInitScript(() => { try { localStorage.setItem("j40h:vista", "pessoa"); } catch (e) {} });
    const ea = []; pa.on("pageerror", e => ea.push(e.message));
    await pa.goto(BASE + "/app/#d=" + Buffer.from(JSON.stringify(Object.assign({}, estado, { intervalo: "fora" }))).toString("base64url"));
    await pa.waitForSelector("#grid button.cell");
    await pa.click("#cfg > summary");
    const st = () => pa.evaluate(() => JSON.parse(JSON.stringify(window.__j40h.state)));
    await pa.click("#btnAddFuncao");
    await pa.fill("#tblFuncoes tr:last-child input[data-fn]", "Padeiro");
    await pa.press("#tblFuncoes tr:last-child input[data-fn]", "Enter");
    let s1 = await st();
    ok(s1.funcoes.some(f => f.nome === "Padeiro"), "adicionar função");
    await pa.click(`#tblFuncoes [data-fdel="${s1.funcoes.find(f => f.nome === "caixa").id}"]`);
    ok((await st()).funcoes.some(f => f.nome === "caixa") && /em uso por/.test(await pa.textContent("#toast")), "função em uso: não remove e explica");
    await pa.click('#tblFuncoes tr:last-child [data-fdel]');
    s1 = await st();
    ok(!s1.funcoes.some(f => f.nome === "Padeiro"), "função sem uso removida");
    const cx = s1.funcoes.find(f => f.nome === "caixa").id;
    await pa.click("#btnAddPico");
    const linha = "#tblPicos tbody tr:last-child";
    for (const d of ["seg", "ter"]) await pa.check(`${linha} [data-pd="${d}"]`, { force: true });
    await pa.fill(`${linha} [data-pk="inicio"]`, "11:00");
    await pa.fill(`${linha} [data-pk="fim"]`, "14:00");
    await pa.selectOption(`${linha} [data-pk="funcao"]`, cx);
    await pa.fill(`${linha} [data-pk="pessoas"]`, "2");
    await pa.press(`${linha} [data-pk="pessoas"]`, "Tab");
    s1 = await st();
    ok(s1.picos.length === 1 && JSON.stringify(s1.picos[0].dias) === '["seg","ter"]' && s1.picos[0].inicio === "11:00" && s1.picos[0].fim === "14:00" && s1.picos[0].funcao === cx && s1.picos[0].pessoas === 2 && s1.pendente, "pico cadastrado e escala marcada para montar de novo: " + JSON.stringify(s1.picos));
    await pa.fill(`#tblFuncoes input[data-fn="${cx}"]`, "Operador de caixa");
    await pa.press(`#tblFuncoes input[data-fn="${cx}"]`, "Enter");
    s1 = await st();
    ok(s1.equipe.filter(p => p.funcao === "Operador de caixa").length === 2 && s1.picos[0].funcao === cx, "renomear função atualiza a equipe e o pico segue");
    await pa.click(`${linha} [data-pdel]`);
    ok((await st()).picos.length === 0, "remover pico");
    ok(await pa.getAttribute("#pFuncao", "list") === "listaFuncoes", "ficha usa a lista de funções");
    await pa.click('#grid [data-pessoa="p0"]');
    await pa.fill("#pFuncao", "Confeiteiro");
    await pa.click('#dlgPForm button[value="ok"]');
    ok((await st()).funcoes.some(f => f.nome === "Confeiteiro"), "função nova da ficha entra no catálogo");
    ok(!ea.length, "telas sem erro de JavaScript" + (ea.length ? ": " + ea.join(" | ") : ""));
    await pa.close();
  }

  console.log("23. IA: funções e picos");
  {
    const r = await p2.evaluate(est => {
      const J = window.__j40h, c = o => JSON.parse(JSON.stringify(o));
      const base = J.normalizar(Object.assign(c(est), { intervalo: "fora" }));
      const cx = base.funcoes.find(f => f.nome === "caixa").id;
      base.picos = [{ id: "k1", dias: ["sab"], inicio: "08:00", fim: "10:00", funcao: "", pessoas: 3 }];
      const ctx = J.contextoIA(base);
      const novo = J.aplicarProposta({ equipe: ctx.equipe, funcoes: ctx.funcoes, picos: [{ dias: ["seg"], inicio: "11:00", fim: "14:00", funcao: "caixa", pessoas: 1 }, { dias: ["ter"], inicio: "12:00", fim: "13:00", funcao: "Gerente", pessoas: 1 }], remontar: true, celulas: [] }, base);
      const sem = J.aplicarProposta({ equipe: ctx.equipe, remontar: true, celulas: [] }, base);
      const ger = novo.funcoes.find(f => f.nome === "Gerente");
      return { ctxF: ctx.funcoes, ctxP: ctx.picos, p0: novo.picos[0] && novo.picos[0].funcao === cx, ger: !!ger && novo.picos[1].funcao === ger.id, sem: sem.picos.length,
        conf: Array.isArray(J.semanasIA(novo).A.picosDescobertos) };
    }, estado);
    ok(JSON.stringify(r.ctxF) === '["atendente","caixa"]' && JSON.stringify(r.ctxP) === '[{"dias":["sab"],"inicio":"08:00","fim":"10:00","funcao":"","pessoas":3}]', "contexto leva funções e picos por nome: " + JSON.stringify([r.ctxF, r.ctxP]));
    ok(r.p0, "pico da IA com função pelo nome vira o id da função");
    ok(r.ger, "função nova no pico entra no catálogo");
    ok(r.sem === 1, "proposta sem picos mantém os atuais");
    ok(r.conf, "conferência recebe picos descobertos por semana");
  }

  console.log("25. pico de função em dia longo e IA sem mudança");
  {
    const r = await p2.evaluate(est => {
      const J = window.__j40h, c = o => JSON.parse(JSON.stringify(o)), out = {};
      const e = c(est), f = {};
      ["seg", "ter", "qua", "qui", "sex", "sab"].forEach(d => { f[d] = { abre: "06:00", fecha: "22:00", pessoas: 2 }; });
      f.dom = { abre: "07:00", fecha: "13:00", pessoas: 2 };
      Object.assign(e, { funcionamento: f, intervalo: "fora", funcoes: [{ id: "cx", nome: "caixa" }, { id: "at", nome: "atendente" }],
        picos: [{ id: "k", dias: ["seg", "ter", "qua", "qui", "sex", "sab"], inicio: "11:00", fim: "14:00", funcao: "cx", pessoas: 1 }] });
      e.equipe = Array.from({ length: 8 }, (_, i) => ({ id: "q" + i, nome: "P" + i, funcao: i < 2 ? "caixa" : "atendente" }));
      const s = J.normalizar(e); J.gerarTudo(s);
      out.picos = ["42", "40"].flatMap(v => ["A", "B"].flatMap(w => J.calcular(s, v, w).picos.map(x => v + w + x.d + ":" + x.ini)));
      out.erros = ["42", "40"].reduce((t, v) => t + ["A", "B"].reduce((u, w) => u + J.calcular(s, v, w).erros.length, 0), 0);
      // IA devolvendo o que recebeu: nada muda, nada fica pendente.
      s.pendente = false;
      const ctx = J.contextoIA(s);
      const novo = J.aplicarProposta({ funcionamento: ctx.funcionamento, equipe: ctx.equipe, funcoes: ctx.funcoes, picos: ctx.picos, remontar: false, celulas: [] }, s);
      out.pend = novo.pendente; out.id = novo.picos[0].id;
      return out;
    }, estado);
    // Antes do reparo de picos sobravam 7 trechos; 1 ainda exige cadeia de 3 trocas (fica no alerta).
    ok(r.picos.length <= 1, "dia longo: grade final cobre o pico de caixa: " + JSON.stringify(r.picos));
    ok(r.erros === 0, "sem erro de lei no dia longo com pico: " + r.erros);
    ok(r.pend === false && r.id === "k", "proposta da IA igual ao atual não deixa a escala pendente: " + JSON.stringify([r.pend, r.id]));
  }

  console.log("26. ajustes finos de função e pico");
  {
    const r = await p2.evaluate(est => {
      const J = window.__j40h, c = o => JSON.parse(JSON.stringify(o)), out = {};
      const base = J.normalizar(Object.assign(c(est), { intervalo: "fora" }));
      base.funcoes.push({ id: "fz", nome: "Fiscal" });
      base.picos = [{ id: "k1", dias: ["sab"], inicio: "08:00", fim: "10:00", funcao: "fz", pessoas: 1 }];
      const ctx = J.contextoIA(base);
      const novo = J.aplicarProposta({ equipe: ctx.equipe, funcoes: ["atendente", "caixa"], picos: [{ dias: ["seg"], inicio: "11:00", fim: "14:00", funcao: "Caixas", pessoas: 1 }], remontar: false, celulas: [] }, base);
      out.funcoes = novo.funcoes.map(f => f.nome).sort();
      out.picoCaixa = novo.picos[0].funcao === base.funcoes.find(f => f.nome === "caixa").id;
      const sT = J.normalizar(Object.assign(c(est), { intervalo: "fora", picos: [{ dias: ["seg"], inicio: "11:00", fim: "14:00", funcao: "", pessoas: 4 }] }));
      out.nec = [J.pessoasNecessarias(sT, "seg"), J.pessoasNecessarias(sT, "ter")];
      const sG = J.normalizar(Object.assign(c(est), { intervalo: "fora", picos: [{ dias: ["sab"], inicio: "11:00", fim: "14:00", funcao: "", pessoas: 9 }] }));
      out.duv = J.duvidas(sG).map(d => d.k);
      return out;
    }, estado);
    ok(JSON.stringify(r.funcoes) === '["atendente","caixa"]', "IA: função só de pico removido sai do catálogo: " + JSON.stringify(r.funcoes));
    ok(r.picoCaixa, "IA: 'Caixas' no pico vira a função caixa (sem função nova)");
    ok(JSON.stringify(r.nec) === "[4,2]", "pessoas necessárias do dia contam o pico: " + JSON.stringify(r.nec));
    ok(r.duv.some(k => /^pico:/.test(k)), "dúvida quando o pico pede mais gente que a equipe: " + JSON.stringify(r.duv));

    const pa = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
    await pa.addInitScript(() => { try { localStorage.setItem("j40h:vista", "pessoa"); } catch (e) {} });
    const ea = []; pa.on("pageerror", e => ea.push(e.message));
    const est26 = Object.assign({}, estado, { intervalo: "fora", funcoes: [{ id: "fa", nome: "atendente" }, { id: "fc", nome: "caixa" }],
      picos: [{ id: "k1", dias: ["seg"], inicio: "11:00", fim: "14:00", funcao: "fc", pessoas: 3 }] });
    await pa.goto(BASE + "/app/#d=" + Buffer.from(JSON.stringify(est26)).toString("base64url"));
    await pa.waitForSelector("#grid button.cell");
    ok(/só 2 pessoas da equipe são caixa/.test(await pa.textContent("#alertas")), "alerta diz quantos da equipe têm a função");
    await pa.click("#cfg > summary");
    const linha = '#tblPicos tr[data-pico="k1"]';
    await pa.fill(`${linha} [data-pk="fim"]`, "11:00");
    await pa.press(`${linha} [data-pk="fim"]`, "Tab");
    const s26 = await pa.evaluate(() => window.__j40h.state.picos[0]);
    ok(s26 && s26.fim === "14:00" && await pa.inputValue(`${linha} [data-pk="fim"]`) === "14:00", "pico com início igual ao fim é recusado");
    await pa.fill(`${linha} [data-pk="fim"]`, "10:00");
    await pa.press(`${linha} [data-pk="fim"]`, "Tab");
    ok(/dia seguinte/.test(await pa.textContent(linha)), "fim antes do início avisa que vai para o dia seguinte");
    await pa.fill('#tblFuncoes input[data-fn="fc"]', "Operador");
    await pa.press('#tblFuncoes input[data-fn="fc"]', "Tab");
    ok(await pa.evaluate(() => document.activeElement && document.activeElement.tagName !== "BODY"), "renomear função não perde o foco");
    const vals = await pa.$$eval('#tblEquipe input[data-e="funcao"]', xs => xs.map(x => x.value));
    ok(vals.filter(v => v === "Operador").length === 2, "tabela da equipe mostra o nome novo: " + JSON.stringify(vals));
    ok(!ea.length, "sem erro de JavaScript (26)" + (ea.length ? ": " + ea.join(" | ") : ""));
    await pa.close();
  }

  console.log("27. painel: conta sem escala abre o briefing inicial");
  {
    const pb = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    const eb = []; pb.on("pageerror", e => eb.push(e.message));
    await pb.addInitScript(() => {
      window.J40H_PAINEL = { api: "/painel/api/escala", ia: "/painel/api/ia", recarga: "", sair: "/painel/api/logout", login: "/painel/login", usuario: { nome: "Rita Dona", email: "rita@exemplo.com" } };
      try { localStorage.setItem("j40h:vista", "pessoa"); } catch (e) {}
    });
    const puts = [];
    await pb.route("**/painel/api/escala", async r => {
      if (r.request().method() === "PUT") { puts.push(JSON.parse(r.request().postData())); return r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' }); }
      return r.fulfill({ status: 200, contentType: "application/json", body: '{"estado":null,"atualizadoEm":null}' });
    });
    const iaBr = [];
    await pb.route("**/painel/api/ia/briefing", async r => {
      const c = JSON.parse(r.request().postData()); iaBr.push(c);
      const equipe = c.estado.equipe.map((p, i) => ({ ...p, naoPode: i === 0 ? ["dom"] : [], folgaFixa: "", naoFolgaCom: i === 0 ? ["Nina"] : [], horas: 0, horasDia: 0, sexo: i === 0 ? "M" : p.sexo }));
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ equipe, aplicado: ["Lia não trabalha domingo"], naoAplicado: ["Fecha no Natal: feriado não entra na escala semanal"] }) });
    });
    await pb.goto(BASE + "/app/");
    await pb.waitForSelector("#dlgOb[open]");
    ok(await pb.inputValue("#obForm [name=nome]") === "Rita Dona", "briefing: nome vem da conta");
    ok(await pb.evaluate(() => !window.__j40h.state), "briefing: não carrega o exemplo antes de escolher");
    await pb.keyboard.press("Escape");
    ok(await pb.evaluate(() => document.querySelector("#dlgOb").open), "briefing: Esc não fecha");
    await pb.click("#obOk");
    ok(!(await pb.isHidden("#obErr")), "briefing: pede o nome do negócio");
    await pb.fill("#obForm [name=whatsapp]", "(98) 98888-7777");
    await pb.fill("#obForm [name=negocio]", "Mercadinho Sol");
    await pb.selectOption("#obForm [name=tipo]", "Mercado");
    await pb.fill("#obForm [name=cidade]", "São Luís / MA");
    await pb.click("#obOk");
    ok(/Passo 2 de 4/.test(await pb.textContent("#obPasso")), "briefing: passo 2");
    ok(await pb.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.querySelector("#dlgOb").scrollWidth <= document.querySelector("#dlgOb").clientWidth), "briefing: sem rolagem lateral em 390 px");
    await pb.check("#obForm [name=aberto_dom]");
    await pb.selectOption("#obForm [name=fecha_dom]", "12:00");
    await pb.click("#obOk");
    await pb.fill("#obForm [name=equipe]", "Lia · caixa · não pode domingo\n\nMauro · repositor\nNina · caixa");
    await pb.fill("#obForm [name=pico]", "sábado de manhã");
    await pb.fill("#obForm [name=salario_medio]", "1.900");
    const sexNomes = await pb.$$eval("#obSexos .ob-sexo b", bs => bs.map(b => b.textContent));
    ok(JSON.stringify(sexNomes) === '["Lia","Mauro","Nina"]', "briefing: uma linha de sexo por pessoa: " + JSON.stringify(sexNomes));
    await pb.click("#obOk");
    ok(/sexo/i.test(await pb.textContent("#obErr")) && /Passo 3 de 4/.test(await pb.textContent("#obPasso")), "briefing: pede o sexo de todos");
    await pb.check("#obSexos [name=sexo_0][value=F]");
    await pb.check("#obSexos [name=sexo_1][value=M]");
    await pb.check("#obSexos [name=sexo_2][value=F]");
    ok(await pb.evaluate(() => document.querySelector("#dlgOb").scrollWidth <= document.querySelector("#dlgOb").clientWidth), "briefing: lista de sexo sem rolagem lateral em 390 px");
    await pb.click("#obOk");
    ok(/Passo 4 de 4/.test(await pb.textContent("#obPasso")), "briefing: passo 4");
    await pb.selectOption("#obForm [name=preferencia]", "meio_periodo");
    await pb.fill("#obForm [name=observacoes]", "Fecha no Natal.");
    await pb.click("#obOk");
    await pb.waitForSelector("#grid button.cell");
    ok(await pb.evaluate(() => !document.querySelector("#dlgOb").open), "briefing: fecha depois de montar");
    ok(await pb.textContent("#tNegocio") === "Mercadinho Sol", "briefing: nome do negócio no topo");
    const nomes = await pb.$$eval("#grid tbody tr", trs => trs.map(t => t.textContent).join(" "));
    ok(["Lia", "Mauro", "Nina"].every(n => nomes.includes(n)), "briefing: equipe do briefing na grade");
    const st = await pb.evaluate(() => window.__j40h.state);
    ok(st.custos.salario === 1900 && st.funcionamento.dom && st.funcionamento.dom.fecha === "12:00" && st.equipe[0].funcao === "caixa", "briefing: salário, domingo e função no estado");
    ok(JSON.stringify(st.equipe.map(p => p.sexo)) === '["F","M","F"]', "briefing: sexo escolhido vai para a equipe: " + JSON.stringify(st.equipe.map(p => p.sexo)));
    ok(iaBr.length === 1 && /não pode domingo/.test(iaBr[0].briefing.equipe) && /Natal/.test(iaBr[0].briefing.observacoes), "briefing: manda equipe e observações para a IA");
    ok(JSON.stringify(st.equipe[0].naoPode) === '["dom"]', "briefing: restrição lida pela IA vai para a equipe: " + JSON.stringify(st.equipe[0].naoPode));
    ok(JSON.stringify(st.equipe[0].naoFolgaCom) === '["p2"]' && JSON.stringify(st.equipe[2].naoFolgaCom) === '["p0"]', "briefing: par vindo da IA pelo nome vira o id: " + JSON.stringify(st.equipe.map(p => p.naoFolgaCom)));
    const alB = await pb.textContent("#alertas");
    ok(/Do seu briefing aplicamos: Lia não trabalha domingo/.test(alB) && /Não consegui aplicar do briefing: Fecha no Natal/.test(alB), "briefing: avisos do que foi e do que não foi aplicado: " + alB.slice(0, 300));
    ok(puts.length >= 1 && JSON.stringify((puts[puts.length - 1].estado.equipe[0] || {}).naoPode) === '["dom"]', "briefing: escala salva já com a restrição");
    const put = puts[0] || {};
    ok(puts.length >= 1 && put.estado && Array.isArray(put.estado.equipe) && put.estado.negocio.nome === "Mercadinho Sol", "briefing: PUT leva o estado");
    ok(put.briefing && put.briefing.whatsapp === "(98) 98888-7777" && put.briefing.preferencia === "meio_periodo" && /Mauro/.test(put.briefing.equipe) && put.briefing.nome === "Rita Dona", "briefing: PUT leva o briefing");
    ok(/briefing/.test(await pb.textContent("#toast")), "briefing: toast da escala montada");
    ok(!eb.length, "sem erro de JavaScript (27)" + (eb.length ? ": " + eb.join(" | ") : ""));

    const pe = await (await browser.newContext()).newPage();
    await pe.addInitScript(() => { window.J40H_PAINEL = { api: "/painel/api/escala", ia: "/painel/api/ia", recarga: "", sair: "", login: "/painel/login", usuario: { nome: "Rui", email: "rui@exemplo.com" } }; try { localStorage.setItem("j40h:vista", "pessoa"); } catch (e) {} });
    await pe.route("**/painel/api/escala", r => r.fulfill({ status: 200, contentType: "application/json", body: r.request().method() === "PUT" ? '{"ok":true}' : '{"estado":null}' }));
    await pe.route("**/painel/api/ia/briefing", r => { const c = JSON.parse(r.request().postData());
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ equipe: c.estado.equipe, aplicado: [], naoAplicado: [] }) }); });
    await pe.goto(BASE + "/app/");
    await pe.waitForSelector("#dlgOb[open]");
    await pe.fill("#obForm [name=negocio]", "Loja Rui");
    await pe.click("#obOk"); await pe.click("#obOk");
    await pe.fill("#obForm [name=equipe]", "Ana · caixa\nAna · caixa · não pode sábado");
    await pe.check("#obSexos [name=sexo_0][value=F]");
    await pe.check("#obSexos [name=sexo_1][value=M]");
    await pe.fill("#obForm [name=equipe]", "Ana · caixa\nAna · caixa · não pode sábado\nBia");
    const sx = await pe.evaluate(() => [0, 1].map(i => (document.querySelector('#obSexos [name="sexo_' + i + '"]:checked') || {}).value || ""));
    ok(JSON.stringify(sx) === '["F","M"]', "briefing: nomes repetidos mantêm o sexo de cada linha: " + JSON.stringify(sx));
    await pe.check("#obSexos [name=sexo_2][value=F]");
    await pe.click("#obOk"); await pe.click("#obOk");
    await pe.waitForSelector("#grid button.cell");
    ok(/restrições do briefing não foram aplicadas/.test(await pe.textContent("#alertas")), "briefing: IA que devolve tudo igual com restrição escrita → avisa");
    await pe.close();

    const pd = await (await browser.newContext()).newPage();
    await pd.addInitScript(() => { window.J40H_PAINEL = { api: "/painel/api/escala", ia: "/painel/api/ia", recarga: "", sair: "", login: "/painel/login", usuario: { nome: "Rui", email: "rui@exemplo.com" } }; try { localStorage.setItem("j40h:vista", "pessoa"); } catch (e) {} });
    await pd.route("**/painel/api/escala", r => r.fulfill({ status: 200, contentType: "application/json", body: r.request().method() === "PUT" ? '{"ok":true}' : '{"estado":null}' }));
    await pd.route("**/painel/api/ia/briefing", r => r.fulfill({ status: 502, contentType: "application/json", body: '{"erro":"A IA não respondeu agora."}' }));
    await pd.goto(BASE + "/app/");
    await pd.waitForSelector("#dlgOb[open]");
    await pd.fill("#obForm [name=negocio]", "Loja Rui");
    await pd.click("#obOk"); await pd.click("#obOk");
    await pd.fill("#obForm [name=equipe]", "Rui · caixa · só sábado");
    await pd.check("#obSexos [name=sexo_0][value=M]");
    await pd.click("#obOk"); await pd.click("#obOk");
    await pd.waitForSelector("#grid button.cell");
    ok(/restrições do briefing não foram aplicadas/.test(await pd.textContent("#alertas")), "briefing: IA fora do ar monta a escala e avisa");
    await pd.close();

    const pc = await (await browser.newContext()).newPage();
    await pc.addInitScript(() => { window.J40H_PAINEL = { api: "/painel/api/escala", ia: null, recarga: "", sair: "", login: "/painel/login", usuario: { nome: "", email: "x@exemplo.com" } }; });
    await pc.route("**/painel/api/escala", r => r.fulfill({ status: 200, contentType: "application/json", body: r.request().method() === "PUT" ? '{"ok":true}' : '{"estado":null}' }));
    await pc.goto(BASE + "/app/");
    await pc.waitForSelector("#dlgOb[open]");
    await pc.click("#obExemplo");
    await pc.waitForSelector("#grid tbody tr");
    ok(/Exemplo carregado/.test(await pc.textContent("#toast")), "briefing: 'começar com um exemplo' carrega o exemplo");
    await pb.close(); await pc.close();
  }

  console.log("28. integral não fica de reserva: horas iguais");
  {
    const r28 = await page.evaluate(() => {
      const J = window.__j40h, D = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"];
      // Lanchonete fictícia: 9 pessoas, 17h–23h todo dia, 5 por dia na semana e 6 no fim de semana (sobram turnos).
      const f = {};
      D.forEach(d => { f[d] = { abre: "17:00", fecha: "23:00", pessoas: d === "sab" || d === "dom" ? 6 : 5 }; });
      const base = extra => J.normalizar({ negocio: { nome: "Lanchonete Teste", tipo: "Restaurante ou lanchonete" }, funcionamento: f,
        custos: { salario: 1816, encargos: 1.7, he: 50 }, versao: "42", semana: "A", intervalo: "fora", intervaloMin: 60,
        equipe: Array.from({ length: 9 }, (_, i) => Object.assign({ id: "p" + i, nome: "Pessoa " + (i + 1), funcao: "" }, extra && extra[i] || {})) });
      const out = { livres: [], horas: {}, naoPode: null };
      const s = base();
      J.gerarTudo(s);
      ["42", "40"].forEach(v => ["A", "B"].forEach(w => {
        const g = s.escalas[v][w];
        Object.keys(g).forEach(id => D.forEach(d => { if (g[id][d].tipo === "livre") out.livres.push(v + w + id + d); }));
        out.horas[v + w] = J.calcular(s, v, w).pessoas.map(p => Math.round(p.horas * 100) / 100);
      }));
      const s2 = base({ 0: { naoPode: ["seg"] } });
      J.gerarTudo(s2);
      out.naoPode = ["42", "40"].flatMap(v => ["A", "B"].map(w => s2.escalas[v][w].p0.seg.tipo));
      return out;
    });
    ok(!r28.livres.length, "nenhum integral de reserva" + (r28.livres.length ? ": " + r28.livres.slice(0, 4).join(", ") : ""));
    ok(Object.values(r28.horas).every(h => Math.max(...h) - Math.min(...h) < 0.01), "integrais com as mesmas horas: " + JSON.stringify(r28.horas));
    ok(r28.naoPode.every(t => t !== "turno"), "reserva não vira turno em dia que a pessoa não pode: " + JSON.stringify(r28.naoPode));

    // Avisos: sobra de gente no lugar de "reserva"; horas diferentes com nome e motivo.
    const f28 = {};
    for (const d of ["seg", "ter", "qua", "qui", "sex", "sab", "dom"]) f28[d] = { abre: "17:00", fecha: "23:00", pessoas: d === "sab" || d === "dom" ? 6 : 5 };
    const e28 = extra => ({ negocio: { nome: "Lanchonete Teste", tipo: "Restaurante ou lanchonete" }, funcionamento: f28,
      custos: { salario: 1816, encargos: 1.7, he: 50 }, versao: "42", semana: "A", intervalo: "fora", intervaloMin: 60,
      equipe: Array.from({ length: 9 }, (_, i) => Object.assign({ id: "p" + i, nome: "Pessoa " + (i + 1), funcao: "" }, i === 0 ? extra : {})) });
    const p28 = await ctx.newPage();
    await p28.goto(BASE + "/app/#d=" + Buffer.from(JSON.stringify(e28({}))).toString("base64url"));
    await p28.waitForSelector("#grid button.cell");
    const al28 = await p28.textContent("#alertas");
    ok(/Sobra gente: \S+ tem \d+ pessoas para \d+ necessárias/.test(al28) && !/fica(m)? de reserva/.test(al28), "aviso de sobra de gente sem pôr ninguém de reserva: " + al28.slice(0, 300));
    ok(/Os turnos a mais estão marcados na grade: dá para manter, deixar de reserva ou usar no banco de horas\./.test(al28), "aviso de sobra aponta os turnos a mais na grade");
    await p28.goto(BASE + "/app/#d=" + Buffer.from(JSON.stringify(e28({ naoPode: ["seg", "ter", "qua"] }))).toString("base64url"));
    await p28.reload();
    await p28.waitForSelector("#grid button.cell");
    const al28b = await p28.textContent("#alertas");
    ok(/Horas diferentes: Pessoa 1 \d+(,\d+)? h por semana na média, os demais \d+(,\d+)? h\. Motivo: não pode segunda, terça e quarta/.test(al28b), "aviso de horas diferentes com motivo: " + al28b.slice(-500));
    // Sobra gente só quando há gente a mais o dia inteiro (turnos que se cruzam não contam).
    const fA = {};
    for (const d of ["seg", "ter", "qua", "qui", "sex", "sab", "dom"]) fA[d] = { abre: "08:00", fecha: "22:00", pessoas: 1 };
    await p28.goto(BASE + "/app/#d=" + Buffer.from(JSON.stringify({ ...e28({}), funcionamento: fA, equipe: [{ id: "q0", nome: "Ana", funcao: "" }, { id: "q1", nome: "Bia", funcao: "" }] })).toString("base64url"));
    await p28.reload();
    await p28.waitForSelector("#grid button.cell");
    ok(!/Sobra gente/.test(await p28.textContent("#alertas")), "turnos que se cruzam não viram 'sobra gente'");
    // Motivo cita só os dias que a pessoa não pode (a folga fixa é o descanso normal).
    await p28.goto(BASE + "/app/#d=" + Buffer.from(JSON.stringify(e28({ naoPode: ["sab", "dom"], folgaFixa: "seg" }))).toString("base64url"));
    await p28.reload();
    await p28.waitForSelector("#grid button.cell");
    const al28c = await p28.textContent("#alertas");
    ok(/Horas diferentes: Pessoa 1 [^.]*\. Motivo: não pode sábado e domingo\./.test(al28c), "motivo sem a folga fixa: " + al28c.slice(0, 400));
    await p28.close();
    // Preencher reservas não cria erro na virada A → B (dias seguidos, 11 h entre domingo e segunda).
    const vir28 = await page.evaluate(() => {
      const J = window.__j40h, D = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"], f = {};
      D.forEach(d => { f[d] = { abre: "17:00", fecha: "23:00", pessoas: d === "sab" || d === "dom" ? 6 : 5 }; });
      const s = J.normalizar({ negocio: { nome: "L", tipo: "" }, funcionamento: f, custos: { salario: 1816, encargos: 1.7, he: 50 }, versao: "42", semana: "A", intervalo: "fora", intervaloMin: 60,
        equipe: Array.from({ length: 9 }, (_, i) => ({ id: "p" + i, nome: "P" + i, funcao: "" })) });
      return ["42", "40"].flatMap(v => ["A", "B"].flatMap(w => J.calcular(s, v, w).erros)).filter(e => /dias seguidos|descansa só/.test(e));
    });
    ok(!vir28.length, "sem erro de virada depois de preencher reservas: " + vir28.slice(0, 2).join(" | "));
  }

  console.log("29. convenção coletiva anexada");
  {
    const CCT = { nome: "CCT Comércio Teste 2025/2026", registro: "MG001068/2025", vigencia: "01/05/2025 a 30/04/2026", categoria: "Comércio",
      regras: [{ tipo: "intervaloMin", valor: 120, texto: "", clausula: "cláusula 12ª" }, { tipo: "domingoMulher", valor: false, texto: "", clausula: "cláusula 20ª" },
        { tipo: "adicionalHE", valor: 60, texto: "", clausula: "cláusula 9ª" }, { tipo: "pisoSalarial", valor: 1850, texto: "", clausula: "cláusula 3ª" }],
      outras: [{ texto: "Feriado pago em dobro", clausula: "cláusula 22ª" }] };
    const PDF = Buffer.from("%PDF-1.4\n% convenção de teste\n%%EOF\n");
    const painel = () => { window.J40H_PAINEL = { api: "/painel/api/escala", ia: "/painel/api/ia", recarga: "", sair: "", login: "/painel/login", usuario: { nome: "Rui", email: "rui@exemplo.com" } }; try { localStorage.setItem("j40h:vista", "pessoa"); sessionStorage.setItem("j40h:revisao-pulada", "1"); } catch (e) {} };
    const comMulheres = { ...estado, intervalo: "fora", equipe: estado.equipe.map((p, i) => ({ ...p, sexo: i < 2 ? "F" : "M" })) };
    const pv = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
    const ev = []; pv.on("pageerror", e => ev.push(e.message));
    await pv.addInitScript(painel);
    const puts = [], lidas = [];
    let cctAtual = CCT;
    await pv.route("**/painel/api/escala", r => {
      if (r.request().method() === "PUT") { puts.push(JSON.parse(r.request().postData())); return r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' }); }
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ estado: comMulheres }) });
    });
    await pv.route("**/painel/api/ia/convencao", r => { lidas.push(r.request().postDataBuffer() || Buffer.alloc(0)); return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ convencao: cctAtual }) }); });
    await pv.goto(BASE + "/app/");
    await pv.waitForSelector("#grid button.cell");
    await pv.evaluate(() => { document.querySelector("#cfg").open = true; });
    ok(await pv.isVisible("#cct"), "convenção: card em Negócio e equipe");
    const antes = await pv.evaluate(() => { const s = window.__j40h.state; return { reg: s.regras, mu: window.__j40h.mulheresSemDomingo(s) }; });
    ok(antes.reg && antes.reg.domingoMulher === true, "convenção: sem convenção, art. 386 ligado: " + JSON.stringify(antes.reg));
    await pv.click("[data-cct=ler]");
    ok(/Escolha o PDF/.test(await pv.textContent("#cctErr")), "convenção: pede o PDF ou o texto");
    await pv.setInputFiles("#cctArq", { name: "cct.pdf", mimeType: "application/pdf", buffer: PDF });
    await pv.click("[data-cct=ler]");
    await pv.waitForSelector(".cct-lida");
    const card = await pv.textContent("#cct");
    ok(lidas.length === 1 && lidas[0].includes("%PDF-1.4"), "convenção: manda o PDF para a rota");
    ok(/CCT Comércio Teste/.test(card) && /MG001068\/2025/.test(card) && /Intervalo de 2 h para refeição \(cláusula 12ª\)/.test(card) && /adicional de 60%/.test(card) && /já é maior/.test(card), "convenção: card mostra nome, registro e regras: " + card.slice(0, 300));
    ok(/Outras regras da convenção — confira com seu contador/.test(card) && /Feriado pago em dobro/.test(card), "convenção: outras regras listadas");
    ok(await pv.locator("[data-cct-tipo]:checked").count() === 4, "convenção: regras marcadas por padrão");
    const nPuts = puts.length, escAntes = await pv.evaluate(() => JSON.stringify(window.__j40h.state.escalas));
    await pv.click("[data-cct=aplicar]");
    const st = await pv.evaluate(() => window.__j40h.state);
    ok(st.intervaloMin === 120 && st.regras.domingoMulher === false && st.custos.he === 60 && st.custos.salario === 1960, "convenção: aplica intervalo, domingo da mulher e hora extra; piso menor não muda o salário: " + JSON.stringify([st.intervaloMin, st.regras, st.custos]));
    ok(st.convencao && st.convencao.nome === CCT.nome && JSON.stringify(st.convencao.aplicadas) === '["intervaloMin","domingoMulher","adicionalHE"]' && !("pdf" in st.convencao), "convenção: estado guarda a convenção e o que foi aplicado: " + JSON.stringify(st.convencao && st.convencao.aplicadas));
    ok(await pv.evaluate(() => JSON.stringify(window.__j40h.state.escalas)) !== escAntes, "convenção: escala montada de novo");
    const igual = await pv.evaluate(() => {
      const J = window.__j40h, s = JSON.parse(JSON.stringify(J.state));
      s.equipe.forEach(p => { p.sexo = ""; }); s.regras = { domingoMulher: true }; s.escalas = null;
      return JSON.stringify(J.normalizar(s).escalas) === JSON.stringify(J.state.escalas);
    });
    ok(igual, "convenção sem art. 386: escala igual à de quem não marcou o sexo");
    ok(await pv.evaluate(() => window.__j40h.mulheresSemDomingo(window.__j40h.state).length === 0), "convenção sem art. 386: sem alerta de mulher sem domingo");
    ok(/Convenção CCT Comércio Teste 2025\/2026 aplicada: Intervalo de 2 h/.test(await pv.evaluate(() => document.querySelector("#explicaTxt").textContent)), "convenção: 'Como esta escala foi montada' cita a convenção");
    await pv.waitForTimeout(800);
    ok(puts.length > nPuts && puts[puts.length - 1].estado.convencao && puts[puts.length - 1].estado.regras.domingoMulher === false, "convenção: salva na conta");
    await pv.click("[data-cct=remover]");
    const st2 = await pv.evaluate(() => window.__j40h.state);
    ok(st2.regras.domingoMulher === true && !st2.convencao && st2.intervaloMin === 120, "convenção: remover volta o art. 386 e mantém o resto");

    // Jornada menor que a da lei e folga no domingo a cada 2 semanas para todos.
    cctAtual = { nome: "CCT Jornada 40", registro: "", vigencia: "", categoria: "Comércio", outras: [],
      regras: [{ tipo: "jornadaSemanal", valor: 40, texto: "", clausula: "cláusula 8ª" }, { tipo: "domingoTodos", valor: 2, texto: "", clausula: "cláusula 14ª" },
        { tipo: "jornadaDiaria", valor: 9, texto: "", clausula: "cláusula 9ª" }] };
    await pv.fill("#cctTexto", "convenção com jornada de 40 h");
    await pv.click("[data-cct=ler]");
    await pv.waitForSelector("[data-cct-tipo=jornadaSemanal]");
    const card2 = await pv.textContent("#cct");
    ok(/Jornada de 40 h por semana \(cláusula 8ª\)/.test(card2) && /Folga no domingo a cada 2 semanas para todos \(cláusula 14ª\)/.test(card2) && /Jornada de até 9 h por dia \(cláusula 9ª\) — não é menor que a jornada da lei/.test(card2),
      "convenção: card mostra jornada, domingo para todos e jornada diária que não muda: " + card2.slice(0, 400));
    await pv.click("[data-cct=aplicar]");
    const st3 = await pv.evaluate(() => window.__j40h.state);
    ok(st3.regras.jornadaSemanal === 40 && st3.regras.domingoTodos === 2 && !("jornadaDiaria" in st3.regras) && JSON.stringify(st3.convencao.aplicadas) === '["jornadaSemanal","domingoTodos"]',
      "convenção: aplica jornada de 40 h e domingo para todos; jornada diária maior que a da lei não entra: " + JSON.stringify([st3.regras, st3.convencao.aplicadas]));
    const conf = await pv.evaluate(() => {
      const J = window.__j40h, s = J.state, out = {};
      ["42", "40"].forEach(v => {
        const cs = ["A", "B"].map(w => J.calcular(s, v, w));
        const tot = s.equipe.map((p, i) => cs[0].pessoas[i].horas + cs[1].pessoas[i].horas);
        out[v] = { max: Math.max(...cs.flatMap(c => c.pessoas.map(x => x.horas))), erros: J.problemasLei(s, v).map(x => x.txt), espalho: Math.max(...tot) - Math.min(...tot),
          semDom: s.equipe.filter(p => ["A", "B"].every(w => s.escalas[v][w][p.id].dom.tipo === "turno")).map(p => p.nome) };
      });
      return out;
    });
    ok(["42", "40"].every(v => conf[v].max <= 40 + 1e-9), "jornada da convenção: ninguém passa de 40 h por semana nas versões 42 e 40: " + JSON.stringify(conf));
    ok(["42", "40"].every(v => !conf[v].erros.length), "jornada da convenção: nenhum ponto fora da lei: " + JSON.stringify([conf["42"].erros, conf["40"].erros]));
    ok(["42", "40"].every(v => conf[v].espalho < 0.01), "jornada da convenção: horas iguais no ciclo A+B: " + JSON.stringify([conf["42"].espalho, conf["40"].espalho]));
    ok(["42", "40"].every(v => !conf[v].semDom.length), "domingo para todos: cada pessoa folga no domingo na semana A ou na B: " + JSON.stringify([conf["42"].semDom, conf["40"].semDom]));
    const exp2 = await pv.evaluate(() => document.querySelector("#explicaTxt").textContent + " | " + document.querySelector("#tSub").textContent);
    ok(/Jornada de 40 h por semana \(cláusula 8ª\)/.test(exp2) && /Folga no domingo a cada 2 semanas para todos \(cláusula 14ª\)/.test(exp2) && /convenção coletiva: 40 h por semana/.test(exp2),
      "convenção: 'Como esta escala foi montada' e o título citam a jornada e o domingo: " + exp2.slice(-300));
    const quebra = await pv.evaluate(() => {
      const J = window.__j40h, s = JSON.parse(JSON.stringify(J.state));
      const id = s.equipe[0].id; ["A", "B"].forEach(w => { s.escalas["42"][w][id].dom = { tipo: "turno", inicio: "05:30", fim: "12:00" }; });
      return J.mulheresSemDomingo(s, "42");
    });
    ok(quebra.length === 1 && quebra[0] === "Ana", "domingo para todos: alerta quem trabalha no domingo em A e B: " + JSON.stringify(quebra));
    await pv.click("[data-cct=remover]");
    const st4 = await pv.evaluate(() => { const J = window.__j40h, s = J.state; return { reg: s.regras, max: Math.max(...["A", "B"].flatMap(w => J.calcular(s, "42", w).pessoas.map(x => x.horas))) }; });
    ok(JSON.stringify(st4.reg) === '{"domingoMulher":true}' && st4.max > 40 + 1e-9, "convenção: remover volta a jornada da lei (42 h) e tira o domingo para todos: " + JSON.stringify(st4));
    ok(!ev.length, "sem erro de JavaScript (29)" + (ev.length ? ": " + ev.join(" | ") : ""));
    await pv.close();

    // Briefing com a convenção anexada: aplica sozinho e avisa; se a leitura falhar, monta a escala do mesmo jeito.
    for (const falha of [false, true]) {
      const pb = await (await browser.newContext()).newPage();
      await pb.addInitScript(painel);
      await pb.route("**/painel/api/escala", r => r.fulfill({ status: 200, contentType: "application/json", body: r.request().method() === "PUT" ? '{"ok":true}' : '{"estado":null}' }));
      await pb.route("**/painel/api/ia/briefing", r => { const c = JSON.parse(r.request().postData());
        return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ equipe: c.estado.equipe, aplicado: ["nada"], naoAplicado: [] }) }); });
      await pb.route("**/painel/api/ia/convencao", r => falha ? r.fulfill({ status: 503, contentType: "application/json", body: '{"erro":"fora"}' })
        : r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ convencao: CCT }) }));
      await pb.goto(BASE + "/app/");
      await pb.waitForSelector("#dlgOb[open]");
      await pb.fill("#obForm [name=negocio]", "Loja Rui");
      await pb.click("#obOk"); await pb.click("#obOk");
      await pb.fill("#obForm [name=equipe]", "Ana · caixa\nBia · caixa");
      await pb.check("#obSexos [name=sexo_0][value=F]");
      await pb.check("#obSexos [name=sexo_1][value=M]");
      await pb.click("#obOk");
      await pb.setInputFiles("#obForm [name=convencao]", { name: "cct.pdf", mimeType: "application/pdf", buffer: PDF });
      await pb.click("#obOk");
      await pb.waitForSelector("#grid button.cell");
      const al = await pb.textContent("#alertas"), sb = await pb.evaluate(() => window.__j40h.state);
      if (!falha) ok(/Da convenção aplicamos: Intervalo de 2 h para refeição \(cláusula 12ª\)/.test(al) && sb.intervaloMin === 120 && sb.regras.domingoMulher === false && sb.convencao, "briefing: convenção anexada é aplicada e avisada: " + al.slice(0, 200));
      else ok(/Não consegui ler a convenção coletiva/.test(al) && !sb.convencao && sb.regras.domingoMulher === true, "briefing: convenção que falha não trava o briefing e avisa");
      await pb.close();
    }
  }

  console.log("30. turno a mais marcado na grade");
  {
    // Seg–sex, 5 pessoas ao mesmo tempo, um turno só por dia (almoço dentro do turno): 6 integrais deixam um turno a mais por dia; 5 cabem certinho.
    const f29 = {};
    for (const d of ["seg", "ter", "qua", "qui", "sex"]) f29[d] = { abre: "08:00", fecha: "15:00", pessoas: 5 };
    f29.sab = null; f29.dom = null;
    const e29 = n => ({ negocio: { nome: "Loja Teste", tipo: "" }, funcionamento: f29, custos: { salario: 1816, encargos: 1.7, he: 50 }, versao: "42", semana: "A", intervalo: "dentro",
      equipe: Array.from({ length: n }, (_, i) => ({ id: "m" + i, nome: "Pessoa " + (i + 1), funcao: "" })) });
    const p29 = await ctx.newPage();
    p29.on("pageerror", e => erros.push(e.message));
    await p29.goto(BASE + "/app/#d=" + Buffer.from(JSON.stringify(e29(6))).toString("base64url"));
    await p29.waitForSelector("#grid button.cell");
    const n29 = await p29.locator("#grid .cell.sobra").count();
    ok(n29 >= 1, "6 integrais para 5 vagas: turno a mais marcado na visão por pessoa (" + n29 + ")");
    ok(await p29.locator("#grid .cell.sobra small.amais").first().textContent() === "a mais", "célula a mais tem o rótulo 'a mais'");
    ok(/Turno a mais: o dia já fica coberto sem ele\./.test(await p29.locator("#grid .cell.sobra").first().getAttribute("title")), "título explica o turno a mais");
    ok(await p29.locator("#legenda .lg.sobra").count() === 1, "legenda tem 'a mais'");
    const j29 = await p29.evaluate(() => {
      const J = window.__j40h, s = J.state, c = J.calcular(s, "42", "A"), out = { horasIguais: null, cobreSem: true, porDia: {} };
      const hs = c.pessoas.map(p => Math.round(p.horas * 100) / 100);
      out.horasIguais = Math.max(...hs) - Math.min(...hs) < 0.01;
      // Tirar todos os marcados juntos não abre buraco.
      const s2 = JSON.parse(JSON.stringify(s));
      Object.keys(c.aMais).forEach(k => { const [id, d] = k.split("|"); s2.escalas["42"].A[id][d] = { tipo: "livre" }; out.porDia[d] = (out.porDia[d] || 0) + 1; });
      out.cobreSem = J.calcular(s2, "42", "A").falta === 0 && c.falta === 0;
      return out;
    });
    ok(j29.horasIguais, "geração mantém horas iguais");
    ok(j29.cobreSem, "tirar todos os turnos a mais juntos não abre buraco: " + JSON.stringify(j29.porDia));
    ok(Object.values(j29.porDia).every(n => n === 1), "um turno a mais por dia (6 para 5): " + JSON.stringify(j29.porDia));
    await p29.locator("#grid .cell.sobra").first().click();
    ok(await p29.locator("#dlgMais").isVisible(), "diálogo da célula mostra o aviso de turno a mais");
    await p29.locator('#dlg button[value=cancel]').click();
    await p29.locator("#grid .cell.turno:not(.sobra)").first().click();
    ok(!(await p29.locator("#dlgMais").isVisible()), "turno normal não mostra o aviso");
    await p29.locator('#dlg button[value=cancel]').click();
    await p29.locator('#vistas [data-vista="turno"]').click();
    ok(await p29.locator("#grid .pc.sobra").count() === n29, "visão por turno marca os mesmos turnos a mais");
    if (SHOTS) await p29.screenshot({ path: path.join(SHOTS, "app-a-mais-turno.png"), fullPage: false });
    await p29.locator('#vistas [data-vista="pessoa"]').click();
    if (SHOTS) await p29.screenshot({ path: path.join(SHOTS, "app-a-mais-pessoa.png"), fullPage: false });
    await p29.goto(BASE + "/app/#d=" + Buffer.from(JSON.stringify(e29(5))).toString("base64url"));
    await p29.reload();
    await p29.waitForSelector("#grid button.cell");
    ok(await p29.locator("#grid .cell.sobra").count() === 0, "equipe que cabe certinho: nenhum turno a mais");
    await p29.close();
  }

  console.log("31. horas iguais no ciclo A+B e média na grade");
  {
    const D = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"];
    const func = (spec) => { const f = {}; D.forEach(d => { const x = d in spec ? spec[d] : spec.default; f[d] = x ? { abre: x[0], fecha: x[1], pessoas: x[2] } : null; }); return f; };
    const estado31 = (nome, f, equipe, extra) => Object.assign({ negocio: { nome, tipo: "Padaria" }, funcionamento: f, custos: { salario: 1900, encargos: 1.7, he: 50 }, versao: "42", semana: "A", intervalo: "fora", intervaloMin: 60, equipe }, extra || {});
    const nomes = ["Alice", "Beatriz", "Clara", "Denise", "Elisa", "Fabiana", "Gisele", "Helena"];
    const pessoas = (n, extra) => nomes.slice(0, n).map((nome, i) => Object.assign({ id: "h" + i, nome, funcao: "atendente" }, extra && extra[i] || {}));
    // Padaria do cliente (nomes fictícios): seg–sáb 5h30–19h com 2–3 pessoas, domingo 5h30–12h com 3; 6 integrais + meio período de 16 h.
    const padaria = func({ seg: ["05:30", "19:00", 2], ter: ["05:30", "19:00", 2], qua: ["05:30", "19:00", 2], qui: ["05:30", "19:00", 3], sex: ["05:30", "19:00", 3], sab: ["05:30", "19:00", 3], dom: ["05:30", "12:00", 3] });
    const e31 = estado31("Padaria Ciclo", padaria, pessoas(6).concat([{ id: "hm", nome: "Iara", funcao: "atendente", horas: 16 }]));
    // Mesma forma de uma padaria real com 8 integrais (domingo 5h45–12h, 3 pessoas): 6 domingos curtos no ciclo para 8 pessoas.
    const e31b = estado31("Padaria Oito", func({ default: ["05:45", "19:00", 3], seg: ["05:45", "19:00", 2], ter: ["05:45", "19:00", 2], qua: ["05:45", "19:00", 2], dom: ["05:45", "12:00", 3] }), pessoas(8));
    // Sábado e domingo curtos (8 integrais): nenhum integral fica de reserva.
    const e31c = estado31("Padaria Sábado", func({ default: ["06:00", "20:00", 3], sab: ["06:00", "14:00", 3], dom: ["06:00", "12:00", 2] }), pessoas(8));
    // Loja de bairro: sábado curto, domingo fechado.
    const e31d = estado31("Loja Bairro", func({ default: ["08:00", "18:00", 2], sab: ["08:00", "13:00", 2], dom: null }), pessoas(4));
    const r31 = await page.evaluate(([casos]) => {
      const J = window.__j40h, D = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"], out = {};
      for (const k in casos) {
        const s = J.normalizar(JSON.parse(JSON.stringify(casos[k])));
        out[k] = {};
        for (const v of ["42", "40"]) {
          const cA = J.calcular(s, v, "A"), cB = J.calcular(s, v, "B");
          const ints = s.equipe.map((p, i) => i).filter(i => !s.equipe[i].horas && !s.equipe[i].horasDia);
          const tot = ints.map(i => Math.round((cA.pessoas[i].horas + cB.pessoas[i].horas) * 100) / 100);
          const livres = ints.flatMap(i => ["A", "B"].flatMap(w => D.filter(d => s.escalas[v][w][s.equipe[i].id][d].tipo === "livre")));
          out[k][v] = { tot, espalho: Math.round((Math.max(...tot) - Math.min(...tot)) * 100) / 100, livres: livres.length, erros: cA.erros.length + cB.erros.length, falta: cA.falta + cB.falta };
        }
      }
      return out;
    }, [{ padaria: e31, oito: e31b, sabado: e31c, bairro: e31d }]);
    for (const v of ["42", "40"]) {
      ok(r31.padaria[v].espalho < 0.01 && !r31.padaria[v].erros, `padaria do cliente ${v} h: integrais com o mesmo total em A+B (${r31.padaria[v].tot.join(", ")})`);
      ok(r31.bairro[v].espalho < 0.01 && !r31.bairro[v].erros, `loja com sábado curto ${v} h: mesmo total em A+B (${r31.bairro[v].tot.join(", ")})`);
      // 6 domingos curtos para 8 pessoas: a conta não fecha, então quem ficaria sem domingo tem os turnos aparados onde sobra gente.
      ok(r31.oito[v].espalho < 0.01 && !r31.oito[v].erros && r31.oito[v].falta === 0, `8 integrais e 6 domingos curtos ${v} h: mesmo total em A+B, sem buraco (${r31.oito[v].tot.join(", ")}; falta ${r31.oito[v].falta})`);
      ok(!r31.sabado[v].livres && r31.sabado[v].espalho < 0.01 && !r31.sabado[v].erros && r31.sabado[v].falta === 0, `sábado e domingo curtos ${v} h: ninguém de reserva e mesmo total em A+B (${r31.sabado[v].tot.join(", ")})`);
    }

    const p31 = await ctx.newPage();
    p31.on("pageerror", e => erros.push(e.message));
    await p31.goto(BASE + "/app/#d=" + Buffer.from(JSON.stringify(e31)).toString("base64url"));
    await p31.waitForSelector("#grid button.cell");
    const medias = await p31.locator("#grid td.h small.media").allTextContents();
    ok(medias.length === 6 && medias.every(t => t === "média 40,6 h"), "coluna Horas mostra a média das semanas A e B: " + JSON.stringify(medias));
    ok(await p31.locator("#grid tbody tr").last().locator("small.media").count() === 0, "meio período com as mesmas horas nas duas semanas: sem linha de média");
    const nota31 = await p31.textContent("#gradeNota");
    ok(/No domingo a loja abre só 6,5 h, então quem trabalha nesse dia faz um turno mais curto \([\d,]+ h\)\. As horas mudam de uma semana para a outra porque o rodízio troca quem pega esse turno; somando as semanas A e B, todo mundo do tempo integral fica com 81,1 h \(média de 40,6 h por semana\)\./.test(nota31), "nota da grade explica o domingo curto e o total A+B: " + nota31.slice(-300));
    const al31 = await p31.textContent("#alertas");
    ok(!/Horas diferentes/.test(al31), "sem aviso de horas diferentes quando o ciclo A+B é igual");
    ok(/\(média 40,6 h\)/.test(await p31.textContent("#equipeStrip")), "faixa da equipe mostra a média");
    await p31.locator('#vistas [data-vista="turno"]').click();
    ok(/somando as semanas A e B/.test(await p31.textContent("#gradeNota")) && /\(média 40,6 h\)/.test(await p31.textContent("#equipeStrip")), "visão por turno também mostra a nota e a média");
    await p31.locator('#vistas [data-vista="pessoa"]').click();
    const ctx31 = await p31.evaluate(() => { const J = window.__j40h; return { g: J.contextoIA().grade.map(x => x.horasMediaAeB), s: J.semanasIA(J.state).A.grade.map(x => x.horasMediaAeB) }; });
    ok(ctx31.g.slice(0, 6).every(h => Math.abs(h - 40.55) < 0.06) && ctx31.s.slice(0, 6).every(h => Math.abs(h - 40.55) < 0.06), "IA recebe a média A+B de cada pessoa: " + JSON.stringify(ctx31.g));
    if (SHOTS) await p31.screenshot({ path: path.join(SHOTS, "app-media-ciclo.png"), fullPage: true });

    // Diferença de verdade: integral que não pode 3 dias continua no aviso, com a média.
    const e31np = JSON.parse(JSON.stringify(e31)); e31np.equipe[0].naoPode = ["seg", "ter", "qua"];
    await p31.goto(BASE + "/app/#d=" + Buffer.from(JSON.stringify(e31np)).toString("base64url"));
    await p31.reload();
    await p31.waitForSelector("#grid button.cell");
    const al31b = await p31.textContent("#alertas");
    ok(/Horas diferentes: Alice [\d,]+ h por semana na média, os demais [\d,]+ h\. Motivo: não pode segunda, terça e quarta\./.test(al31b), "aviso de horas diferentes continua para quem não pode vários dias: " + al31b.slice(-400));
    ok(!/somando as semanas A e B, todo mundo/.test(await p31.textContent("#gradeNota")), "sem a nota de horas iguais quando o ciclo não fecha");

    // 8 integrais e 6 domingos curtos: turnos aparados, nota explica e nenhum aviso de horas diferentes.
    await p31.goto(BASE + "/app/#d=" + Buffer.from(JSON.stringify(e31b)).toString("base64url"));
    await p31.reload();
    await p31.waitForSelector("#grid button.cell");
    ok(!/Horas diferentes/.test(await p31.textContent("#alertas")), "8 integrais e 6 domingos curtos: sem aviso de horas diferentes");
    ok(/Para todos ficarem com as mesmas horas, alguns turnos começam mais tarde ou terminam mais cedo, só no horário em que já tem gente de sobra\./.test(await p31.textContent("#gradeNota")), "nota explica os turnos aparados");
    ok(/somando as semanas A e B, todo mundo do tempo integral fica com 81,6 h/.test(await p31.textContent("#gradeNota")), "nota dá o total A+B depois de aparar");
    await p31.close();
  }

  ok(!erros.length, "sem erro de JavaScript" + (erros.length ? ": " + erros.join(" | ") : ""));
} finally {
  await browser.close();
  server.close();
}
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo ok");
process.exit(falhas ? 1 : 0);
