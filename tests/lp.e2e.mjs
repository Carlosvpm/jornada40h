// Teste ponta a ponta das landing pages (regra 8 de docs/REGRAS.md):
// calculadora → resultado → lead → relatório/oferta → checkout, em / e /b/,
// sem gravar lead real (o webhook é interceptado) e sem abrir a Kiwify (o checkout é interceptado).
//
// Uso: node tests/lp.e2e.mjs            (serve site/ numa porta local)
//      PW=/caminho/para/playwright-core node tests/lp.e2e.mjs
// Usa o Google Chrome instalado (channel "chrome").
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW || "playwright-core");
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "site");
const TYPES = { ".pdf": "application/pdf", ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".xml": "application/xml", ".txt": "text/plain" };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p.endsWith("/")) p += "index.html";
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end("404"); }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
}).listen(0);
const BASE = "http://127.0.0.1:" + server.address().port;

// Cenários: tipo, dias marcados (além do padrão seg–sáb), P, F, salário, o que esperar no resultado
const CENARIOS = [
  { nome: "padaria precisa contratar", tipo: "Padaria", P: 3, F: 4, S: 1800, espera: /funcionário/ },
  { nome: "restaurante falta < 1 pessoa", tipo: "Restaurante ou lanchonete", P: 2, F: 3, S: 1900, espera: /por semana sem ninguém|funcionário/ },
  { nome: "loja cobre o horário", tipo: "Loja", P: 1, F: 4, S: 1700, espera: /folga/ },
  { nome: "padaria sem WhatsApp (opcional)", tipo: "Padaria", P: 2, F: 3, S: 1800, espera: /funcionário|por semana sem ninguém/, semWhats: true, so: "/" },
  { nome: "compra direto, sem cadastro", tipo: "Mercado", P: 2, F: 2, S: 1900, espera: /funcionário|por semana sem ninguém/, direto: true, so: "/" }
];

let falhas = 0;
const ok = (cond, msg) => { console.log((cond ? "  ok   " : "  FALHA ") + msg); if (!cond) falhas++; };

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (const pagina of ["/", "/b/"]) {
    for (const c of CENARIOS) {
      if (c.so && c.so !== pagina) continue;
      console.log(pagina + " · " + c.nome);
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await ctx.newPage();
      const erros = [];
      page.on("pageerror", e => erros.push(e.message));
      let lead = null, checkout = null;
      await page.route("https://script.google.com/**", async r => { lead = JSON.parse(r.request().postData() || "{}"); await r.fulfill({ status: 200, body: "ok" }); });
      await page.route("https://pay.kiwify.com.br/**", async r => { checkout = r.request().url(); await r.fulfill({ status: 200, body: "checkout" }); });
      await page.route("https://connect.facebook.net/**", r => r.fulfill({ status: 200, contentType: "text/javascript", body: "" }));

      await page.goto(BASE + pagina + "?utm_source=teste&utm_content=e2e");
      const largura = await page.evaluate(() => document.documentElement.scrollWidth);
      ok(largura <= 390, "sem rolagem horizontal no celular (" + largura + "px)");
      if (pagina !== "/b/") ok(await page.locator("#exBoard .b-row").count() > 3, "escala de exemplo renderizada pelo motor");

      await page.locator('input[name=tipo][value="' + c.tipo + '"]').check({ force: true });
      if (await page.locator("#simult").isHidden()) await page.locator("#calc button[type=submit], #calc .btn").first().click().catch(() => {});
      await page.fill("#simult", String(c.P));
      await page.fill("#func", String(c.F));
      await page.fill("#salario", String(c.S));
      await page.locator("#calc button[type=submit]").click();
      await page.waitForSelector("#result:not([hidden])");
      const res = await page.locator("#result").innerText();
      ok(c.espera.test(res), "resultado coerente: " + res.split("\n").slice(0, 2).join(" ").slice(0, 90));
      const ev = [];
      await page.exposeFunction("__rec", args => ev.push(args));
      await page.evaluate(() => { window.fbq = function () { window.__rec(JSON.parse(JSON.stringify([...arguments]))); }; });

      if (pagina !== "/b/") {
        // a4: só a manchete é grátis; custos, saídas e a escala além da 1ª linha ficam bloqueados e sem número real no DOM
        ok(/42h|dezembro/.test(await page.locator("#resStage").innerText()), "mostra quando a mudança chega (dezembro/42h)");
        ok(!/R\$\s?\d/.test(res), "manchete grátis sem valores em R$");
        ok(await page.locator("#locked").isVisible(), "relatório completo bloqueado visível");
        const lockedHtml = await page.locator("#locked .lockwrap").innerHTML();
        ok(!/\d/.test(lockedHtml.replace(/<[^>]+>/g, "").replace(/40h|42h/g, "")) && /R\$ ••••/.test(lockedHtml), "itens bloqueados só com marcadores (sem números reais)");
        ok(/Liberado no relatório completo \+ escala pronta/.test(await page.locator("#locked").innerText()), "selo: liberado no relatório completo + escala pronta");
        ok(await page.locator("#pvBoard .b-row:not(.b-head):not(.b-foot)").count() >= 2, "prévia com a 1ª linha e o resto desfocado");
        const blurTxt = await page.locator("#pvBoard .b-blurwrap").evaluate(el => [...el.querySelectorAll(".b-row")].map(r => r.textContent).join(""));
        ok(!/\d/.test(blurTxt), "linhas desfocadas da prévia sem horários reais");
        const valores = ((await page.locator("#card").innerHTML()).match(/R\$(\s|&nbsp;)?\d[\d.,]*/g) || []).map(v => v.replace(/R\$(\s|&nbsp;)?/, ""));
        const heVal = (await page.locator("#heVal").innerText()).replace(/R\$\s?|\/mês/g, "");
        ok(/R\$\s?\d/.test(await page.locator("#heVal").innerText()) && await page.locator("#heVal").isVisible(), "metade aberta: hora extra com valor real (" + heVal + ")");
        ok(valores.every(v => v === "47,90" || v === "77,90" || v === heVal), "valores em R$ no card: só o preço e a hora extra (" + [...new Set(valores)].join(", ") + ")");
        const lockedTxt = await page.locator("#locked").innerText();
        ok(/Contratar/.test(lockedTxt) && /Reduzir o horário/.test(lockedTxt) && /mais barata/.test(lockedTxt) && await page.locator("#locked h4", { hasText: "Contratar" }).evaluate(e => getComputedStyle(e).filter === "none"), "nomes das 3 saídas e da mais barata visíveis");
        ok(!/grátis|gratuit/i.test(await page.locator("body").innerText()), "sem a palavra grátis/gratuito na página");
        const cta = page.locator("#unlockBtn");
        ok(await cta.isVisible() && /Liberar meu resultado completo \+ escala pronta/.test(await cta.innerText()) && /R\$\s47,90/.test(await cta.innerText()), "CTA principal: liberar resultado completo + escala pronta, R$ 47,90");
        const ctaBox = await cta.boundingBox(), gateBox = await page.locator("#gate").boundingBox();
        ok(ctaBox && gateBox && ctaBox.y < gateBox.y, "cadastro opcional abaixo do CTA");
        ok(!/A mais barata para você:/.test(await page.locator("#bestSlot").innerText()) && await page.locator("#lkAlt").isVisible(), "antes do cadastro a mais barata segue bloqueada, com convite para o e-mail");
        ok(/Não vai comprar agora\?/.test(await page.locator("#gate").innerText()) && /WhatsApp \(opcional\)/.test(await page.locator("#gate").innerText()), "cadastro secundário com WhatsApp opcional");
        ok(!(await page.content()).includes("yy3LT4h"), "página não usa o checkout antigo");
        const pdf = await page.request.get(BASE + "/" + await page.locator("#unlock .pdf-link").getAttribute("href"));
        ok(pdf.status() === 200 && (pdf.headers()["content-type"] || "").includes("pdf"), "PDF de exemplo disponível");
      }

      // cadastro (em / é opcional; em /b/ é o caminho para a oferta)
      if (!c.direto) {
        await page.fill("#nome", "Teste Automatizado");
        if (!c.semWhats) await page.fill("#whats", "98999999999");
        await page.fill("#email", "teste@exemplo.com");
        await page.locator("#gateBtn").click();
        if (pagina !== "/b/") await page.waitForSelector("#thanks:not([hidden])"); else await page.waitForSelector("#offer:not([hidden])");
        await page.waitForTimeout(200);
        ok(!!lead && lead.email === "teste@exemplo.com" && lead.utm_source === "teste", "lead enviado ao webhook com UTMs");
        ok(!!lead && "horas_descobertas_semana" in lead && "custo_contratar_mes" in lead && "variante" in lead, "lead com campos da planilha e variante (" + (lead && lead.variante) + ")");
        ok(!!lead && (c.semWhats ? lead.whatsapp === "" : lead.whatsapp === "98999999999"), "campo whatsapp " + (c.semWhats ? "vazio (opcional)" : "enviado"));
        ok(!!lead && lead.checkout_url && lead.checkout_url.includes("xftQB3Y"), "lead leva o checkout novo");
        if (pagina !== "/b/") {
          ok(pagina === "/v1/" ? lead.variante === "v1" : (lead.variante === "a5" || lead.variante === "a5sp"), "variante no lead (" + lead.variante + ")");
          ok(/diagnóstico foi para teste@exemplo.com/.test(await page.locator("#thanks").innerText()), "agradecimento com o e-mail");
          const best = await page.locator("#bestSlot").innerText();
          ok(/A mais barata para você:/.test(best) && /R\$\s?\d/.test(best) && await page.locator("#lkAlt").isHidden(), "cadastro libera a opção mais barata com valor (" + best.split("\n")[0] + ")");
          ok(await page.locator("#unlockBtn").isVisible(), "CTA continua visível depois do cadastro");
        } else {
          ok(await page.locator("#report").isVisible(), "relatório das 3 saídas visível");
        }
      } else {
        ok(lead === null, "sem cadastro, nenhum lead enviado");
      }
      const largura2 = await page.evaluate(() => document.documentElement.scrollWidth);
      ok(largura2 <= 390, "sem rolagem horizontal depois do resultado (" + largura2 + "px)");

      await page.locator(pagina !== "/b/" ? "#unlockBtn" : "#offer .checkout").click();
      await page.waitForTimeout(800);
      const comEmail = !c.direto;
      ok(!!checkout && checkout.includes("xftQB3Y") && checkout.includes("utm_source=teste") &&
        (comEmail ? checkout.includes("email=teste%40exemplo.com") && checkout.includes("name=Teste") : !checkout.includes("email=")),
        "checkout Kiwify novo com UTMs" + (comEmail ? ", e-mail e nome" : " (sem e-mail: só o que temos)"));
      ok(ev.some(e => e[1] === "InitiateCheckout" && e[2] && e[2].value === 47.9), "InitiateCheckout com value 47.9");
      ok(erros.length === 0, "sem erros de JavaScript" + (erros.length ? ": " + erros.join(" | ") : ""));
      await ctx.close();
    }
  }
  // /#card (links dos anúncios e do guia) cai na calculadora
  {
    console.log("/#card");
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.route("https://connect.facebook.net/**", r => r.fulfill({ status: 200, contentType: "text/javascript", body: "" }));
    await page.goto(BASE + "/#card");
    await page.waitForTimeout(600);
    const top = await page.locator("#card").evaluate(el => el.getBoundingClientRect().top);
    ok(top >= 0 && top < 200, "#card ancora na calculadora (topo em " + Math.round(top) + "px)");
    ok(await page.locator("#card #calc").isVisible(), "calculadora dentro de #card");
    const heroTxt = await page.locator(".hero").innerText();
    ok(/Sua escala 5x2 pronta/.test(heroTxt) && /R\$\s47,90/.test(heroTxt) && /R\$\s77/.test(heroTxt) && /garantia de 7 dias/i.test(heroTxt), "hero mostra o produto, R$ 47,90 (de R$ 77) e garantia");
    ok(await page.locator(".hero #card").count() === 0, "calculadora fora do hero");
    await ctx.close();
  }
  // /v1/: página sem diagnóstico (dores → como funciona → IA → oferta); todos os botões levam à oferta e o checkout leva UTMs e a variante
  {
    console.log("/v1/");
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    const erros = [];
    let checkout = null;
    page.on("pageerror", e => erros.push(e.message));
    await page.route("https://connect.facebook.net/**", r => r.fulfill({ status: 200, contentType: "text/javascript", body: "" }));
    await page.route("**/painel/api/ev", r => r.fulfill({ status: 204 }));
    await page.route("https://pay.kiwify.com.br/**", async r => { checkout = r.request().url(); await r.fulfill({ status: 200, body: "checkout" }); });
    await page.goto(BASE + "/v1/?utm_source=teste&utm_content=e2e");
    const largura = await page.evaluate(() => document.documentElement.scrollWidth);
    ok(largura <= 390, "sem rolagem horizontal no celular (" + largura + "px)");
    ok(await page.locator("#exBoard .b-row").count() > 3, "escala de exemplo renderizada pelo motor");
    ok(await page.locator("#calculadora, #calc").count() === 0, "sem a seção de diagnóstico");
    ok(await page.locator('a[href="#card"], a[href="#calculadora"]').count() === 0, "nenhum link para o diagnóstico removido");
    ok(await page.locator("#problema .pain").count() === 3 && await page.locator("#solucao .how li").count() === 3, "3 dores e 3 passos");
    const ordem = await page.evaluate(() => ["problema", "solucao", "ia", "quem", "oferta"].map(id => document.getElementById(id).getBoundingClientRect().top));
    ok(ordem.every((v, i) => i === 0 || v > ordem[i - 1]), "ordem: problema → solução → IA → quem fez → oferta");
    const heroV2 = await page.locator(".hero").innerText();
    ok(/12x de R\$\s8,15/.test(heroV2) && /R\$\s97,90 à vista/.test(heroV2), "topo mostra 12x de R$ 8,15 ou R$ 97,90 à vista");
    ok(/R\$\s8,15/.test(await page.locator(".pricebox .parc").innerText()), "oferta destaca a parcela");
    await page.locator("#heroCta").click();
    await page.waitForTimeout(900);
    const topo = await page.locator("#oferta").evaluate(el => el.getBoundingClientRect().top);
    ok(Math.abs(topo) < 200, "botão do topo leva à oferta (" + Math.round(topo) + "px)");
    await page.locator("#offerMain .checkout").click();
    await page.waitForTimeout(600);
    ok(!!checkout && checkout.includes("Mb8ikxb") && checkout.includes("utm_source=teste") && checkout.includes("sck=v1"), "checkout Kiwify com UTMs e variante v1");
    ok(erros.length === 0, "sem erros de JavaScript" + (erros.length ? ": " + erros.join(" | ") : ""));
    await ctx.close();
  }
  // Teste A/B (a5 × a5sp): cada variante mostra ou tira a seção do painel, e os eventos vão para /painel/api/ev
  for (const v of ["a5", "a5sp"]) {
    console.log("/?v=" + v);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const erros = [], eventos = [];
    let checkout = null;
    page.on("pageerror", e => erros.push(e.message));
    await page.route("https://connect.facebook.net/**", r => r.fulfill({ status: 200, contentType: "text/javascript", body: "" }));
    await page.route("**/painel/api/ev", async r => { eventos.push(JSON.parse(r.request().postData())); await r.fulfill({ status: 204 }); });
    await page.route("https://pay.kiwify.com.br/**", async r => { checkout = r.request().url(); await r.fulfill({ status: 200, body: "checkout" }); });
    await page.goto(BASE + "/?v=" + v + "&utm_content=e2e&utm_term=lp-a5");
    ok((await page.locator("#painel").count()) === (v === "a5" ? 1 : 0), v === "a5" ? "seção do painel aparece" : "sem seção do painel");
    ok(v === "a5" || (await page.locator('a[href="#painel"]').count()) === 0, "nenhum link para #painel quebrado");
    await page.locator("#offerMain .checkout, #oferta .checkout").first().click();
    await page.waitForTimeout(500);
    const pv = eventos.find(e => e.ev === "PageView"), ic = eventos.find(e => e.ev === "InitiateCheckout");
    ok(!!pv && pv.variante === v && pv.anuncio === "e2e" && pv.termo === "lp-a5" && !!pv.sid, "PageView vai ao funil com variante, anúncio e termo");
    ok(!!ic && ic.sid === pv.sid, "InitiateCheckout vai ao funil na mesma visita");
    ok(!!checkout && checkout.includes("sck=" + v), "checkout leva a variante (sck)");
    ok(erros.length === 0, "sem erros de JavaScript" + (erros.length ? ": " + erros.join(" | ") : ""));
    await ctx.close();
  }
  // Teste de preço (27/10): /4790/ e /7790/ são geradas de / por scripts/lp-precos.mjs; cada uma com seu preço,
  // âncora e checkout, variante fixa e os arquivos da raiz carregando a partir da pasta.
  for (const pg of [
    { url: "/4790/", preco: "R$ 47,90", ancora: true, checkout: "xftQB3Y", v: "p4790" },
    { url: "/7790/", preco: "R$ 77,90", ancora: false, checkout: "yy3LT4h", v: "p7790" }
  ]) {
    console.log(pg.url);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const erros = [], quebrados = [], eventos = [];
    let checkout = null;
    page.on("pageerror", e => erros.push(e.message));
    page.on("response", r => { if (r.url().startsWith(BASE) && r.status() >= 400) quebrados.push(r.url()); });
    await page.route("https://connect.facebook.net/**", r => r.fulfill({ status: 200, contentType: "text/javascript", body: "" }));
    await page.route("**/painel/api/ev", async r => { eventos.push(JSON.parse(r.request().postData())); await r.fulfill({ status: 204 }); });
    await page.route("https://pay.kiwify.com.br/**", async r => { checkout = r.request().url(); await r.fulfill({ status: 200, body: "checkout" }); });
    await page.goto(BASE + pg.url + "?v=a5sp&utm_content=e2e");
    await page.locator("#painel img").first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    const hero = await page.locator(".hero").innerText(), faq = await page.locator("#faq").textContent();
    const tem = t => t.replace(/\s/g, " ").includes(pg.preco);
    ok(tem(hero) && tem(faq), "hero e FAQ mostram " + pg.preco);
    ok(pg.ancora ? /de\s+R\$\s77,90/.test(hero) : await page.locator(".de, .precoCheio").count() === 0, pg.ancora ? "âncora de R$ 77,90" : "sem âncora");
    ok(!/31\/10/.test(await page.locator("body").innerText()), "sem prazo de lançamento");
    ok(await page.locator("#painel").count() === 1, "variante fixa ignora ?v= (seção do painel aparece)");
    ok(await page.getAttribute('meta[name="robots"]', "content") === "noindex, follow", "noindex (a página principal é a /)");
    await page.locator("#offerMain .checkout").first().click();
    await page.waitForTimeout(500);
    ok(!!checkout && checkout.includes(pg.checkout) && checkout.includes("sck=" + pg.v), "checkout " + pg.checkout + " com sck=" + pg.v);
    ok(eventos.some(e => e.ev === "PageView" && e.variante === pg.v), "funil recebe a variante " + pg.v);
    ok(quebrados.length === 0, "nenhum arquivo do site com erro" + (quebrados.length ? ": " + quebrados.join(" | ") : ""));
    ok(erros.length === 0, "sem erros de JavaScript" + (erros.length ? ": " + erros.join(" | ") : ""));
    await ctx.close();
  }
  // Guia do fim da escala 6x1: carrega, sem rolagem horizontal em 360px, CTA para a calculadora, JSON-LD válido
  const guias = fs.readdirSync(path.join(ROOT, "fim-da-escala-6x1"), { withFileTypes: true })
    .filter(d => d.isDirectory()).map(d => "/fim-da-escala-6x1/" + d.name + "/");
  for (const g of ["/fim-da-escala-6x1/", ...guias]) {
    console.log(g);
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 } });
    const page = await ctx.newPage();
    const erros = [];
    page.on("pageerror", e => erros.push(e.message));
    await page.route("https://connect.facebook.net/**", r => r.fulfill({ status: 200, contentType: "text/javascript", body: "" }));
    const resp = await page.goto(BASE + g);
    ok(resp.status() === 200, "carrega");
    const largura = await page.evaluate(() => document.documentElement.scrollWidth);
    ok(largura <= 360, "sem rolagem horizontal em 360px (" + largura + "px)");
    ok(await page.locator('a[href$="#card"]').count() > 0, "tem CTA para a calculadora");
    const ld = await page.$$eval('script[type="application/ld+json"]', s => s.map(x => { try { JSON.parse(x.textContent); return true; } catch (e) { return false; } }));
    ok(ld.length > 0 && ld.every(Boolean), "JSON-LD válido (" + ld.length + ")");
    ok(erros.length === 0, "sem erros de JavaScript" + (erros.length ? ": " + erros.join(" | ") : ""));
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log(falhas ? "\n" + falhas + " falha(s)" : "\nTudo certo");
process.exit(falhas ? 1 : 0);
