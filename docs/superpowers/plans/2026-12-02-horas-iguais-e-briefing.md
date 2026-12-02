# Horas iguais + briefing com restrições e sexo — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Integrais nunca ficam de reserva (horas iguais), avisos explicam sobra de gente / horas diferentes, e o briefing grava sexo e restrições da equipe na configuração.

**Architecture:** Pós-processamento em `gerar` (site/app/app.js) transforma `livre` de integral em turno; motor intocado. Briefing ganha lista de sexo por pessoa no passo 3 e, ao montar, chama nova rota `POST /painel/api/ia/briefing` que reaproveita `pedirAjuste` (sem débito de crédito) para extrair restrições; o cliente aplica e guarda o resumo em `state.briefingAplicado`, mostrado nos avisos.

**Tech Stack:** JS puro no site/app, Next.js (route handlers) + SQLite no painel, Anthropic SDK, testes Playwright (`playwright-core`) em `tests/*.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-02-horas-iguais-e-briefing-design.md`

## Global Constraints

- Motor (`engine/escala.js`, `site/js/escala.js`) não muda.
- Horista / meio período (`parcial(p, v)`) e jornada própria (`jornadaPropria(p, v)`) mantêm horas próprias.
- Sexo nunca é deduzido pelo nome; no briefing é escolha obrigatória F/M.
- Extração do briefing não debita crédito do cliente; só roda no primeiro briefing da conta (conta sem escala).
- Conta do Gustavo não é tocada.
- Textos de aviso em português simples, voz de dono de negócio.

## Review Focus

1. Dia em que nenhum turno cabe para a reserva (11 h de descanso / limite semanal) → continua `livre` e o aviso "Horas diferentes" nomeia a pessoa e o motivo.
2. Pessoa com `naoPode`/`folgaFixa` no dia da reserva → não recebe turno nesse dia (a reserva não fere restrição).
3. Nome repetido ou linha vazia na equipe do briefing → lista de sexo bate 1:1 com as pessoas da grade.
4. IA da extração falha / fora do ar (`PAINEL.ia` null ou erro HTTP) → escala monta mesmo assim e o aviso diz "restrições do briefing não aplicadas, confira em Equipe".
5. Grupo de 3 "não folgam juntos" → pares nas duas pontas, e o aviso diz que ficou mais rígido.

---

### Task 1: Reserva de integral vira turno

**Files:**
- Modify: `site/app/app.js` (`gerar`, ~l.346; nova função ao lado de `cobrirComReserva`, ~l.478)
- Test: `tests/app.e2e.mjs` (nova seção 28)

**Interfaces:**
- Produces: `preencherReservas(s, v, g, integrais): void` — muta `g`. Chamada em `gerar` logo após `cobrirComReserva` e antes de `encaixarParciais`.

- [ ] **Step 1: Teste "28. sem reserva para integrais"** — estado fictício "Lanchonete Teste": 9 integrais, todos os dias 17:00–23:00, 5 pessoas seg–sex, 6 sáb/dom; abre `/app/#d=…`; para v ∈ {"42","40"} e sem ∈ {"A","B"} via `window.__j40h`, assert: nenhuma célula `livre` de integral; horas semanais de todos iguais (diferença < 0,01). Mais uma pessoa com `naoPode:["seg"]`: assert célula de seg não é turno.
- [ ] **Step 2:** `node tests/app.e2e.mjs` → seção 28 FALHA (há `livre`).
- [ ] **Step 3: Implementar `preencherReservas`.** Para cada integral e dia aberto com `livre`, se o dia não é `folgaFixa`/`naoPode`: candidatos = `dia.turnos` (ou `turnosProprios` se jornada própria); descarta quem passa `limiteSemana(p, v)` ou fere `INTERJORNADA_MIN` com vizinhos; escolhe o que mais cobre blocos com menos gente (desempate: turno com menos pessoas, depois ordem). Depois `marcarAlmocos(s, g, [id])`.
- [ ] **Step 4:** `node tests/app.e2e.mjs` → tudo PASS (seções antigas que contavam reserva podem precisar de ajuste: só ajustar asserts que dependiam de reserva de integral, sem mudar o que testam).
- [ ] **Step 5: Commit** `Escala: integral não fica de reserva (horas iguais)`.

### Task 2: Avisos de sobra de gente e horas diferentes

**Files:**
- Modify: `site/app/app.js` (`renderAlertas`, ~l.1348; texto em l.1375)
- Test: `tests/app.e2e.mjs` seção 28

**Interfaces:**
- Consumes: `calcular(s, v, sem)` → `calc.pessoas[i].horas`, `calc.trabalhandoNoDia[d]`; `pessoasNecessarias(s, d)`.

- [ ] **Step 1: Teste** — no caso da Task 1, `#alertas` casa `/Sobra gente: segunda tem 6 pessoas para 5/` (ou o primeiro dia com sobra, conforme a grade gerada) e não casa `/reserva/`. Caso forçado (estado com 1 integral de `naoPode` em 3 dias, sem turno possível): `#alertas` casa `/Horas diferentes: .+ \d+(,\d)? h/`.
- [ ] **Step 2:** rodar → FALHA.
- [ ] **Step 3:** substituir a linha de l.1375 por "Sobra gente: {dia} tem {n} pessoas para {nec} necessárias(, …). A equipe comporta folga extra ou férias sem contratar."; novo item "Horas diferentes: {nome} {h} h, os demais {moda} h. Motivo: {sem turno possível por descanso de 11 h | não pode {dias}}" para integrais fora da moda.
- [ ] **Step 4:** rodar → PASS.
- [ ] **Step 5: Commit** `Escala: avisos de sobra de gente e horas diferentes`.

### Task 3: Sexo obrigatório no briefing

**Files:**
- Modify: `site/app/index.html` (passo 3 do `#dlgOb`), `site/app/app.js` (`abrirBriefing`, `estadoDoBriefing`), `site/app/app.css`
- Test: `tests/app.e2e.mjs` seção 27

**Interfaces:**
- Produces: `estadoDoBriefing(p)` aceita `p.sexos: string[]` (índice = linha da equipe) e grava `equipe[i].sexo`.

- [ ] **Step 1: Teste** — seção 27: após preencher equipe, aparece `#obSexos` com 3 linhas (Lia, Mauro, Nina); clicar Continuar sem escolher mostra `#obErr` com /sexo/; escolher F, M, F → estado final `equipe.map(p => p.sexo)` igual a `["F","M","F"]`. Linha vazia no meio do textarea não cria linha extra.
- [ ] **Step 2:** rodar → FALHA.
- [ ] **Step 3:** `#obSexos` renderizado no `input` do textarea (mesmo split de `estadoDoBriefing`), um par de radios F/M por nome, nota "Para a regra do domingo da mulher (CLT, art. 386)". Validação do passo 3 exige todos marcados.
- [ ] **Step 4:** rodar → PASS, incl. "sem rolagem lateral em 390 px".
- [ ] **Step 5: Commit** `Briefing: sexo de cada pessoa`.

### Task 4: Restrições do briefing aplicadas (IA) + aviso

**Files:**
- Create: `painel/app/api/ia/briefing/route.ts`
- Modify: `site/app/app.js` (envio do briefing; `renderAlertas`; `normalizar` preserva `briefingAplicado`)
- Test: `tests/app.e2e.mjs` seção 27 (rota mockada), `tests/painel.e2e.mjs` (IA_MOCK)

**Interfaces:**
- Produces: `POST /painel/api/ia/briefing` body `{ estado, briefing }` → `200 { equipe: Pessoa[], aplicado: string[], naoAplicado: string[] }`; `409` se a conta já tem escala; `401` sem sessão; `503` IA indisponível. Usa `pedirAjuste({ pedido, contexto })` com pedido fixo "Aplique na equipe só as restrições escritas no briefing (dias que não pode, folga fixa, horista/meio período com horas, quem não folga junto). Não mude nome, função nem sexo." e contexto = estado + texto do briefing; `aplicado` = `mudancas`, `naoAplicado` = `avisos`. Sem débito de crédito; `limitar` por usuário (3/dia).
- Produces: `state.briefingAplicado = { aplicado: string[], naoAplicado: string[], falhou: boolean }`.

- [ ] **Step 1: Teste app** — seção 27 roteia `**/painel/api/ia/briefing` → `{equipe:[Lia naoPode ["dom"], …], aplicado:["Lia não trabalha domingo"], naoAplicado:["Dyllan, Jhuan e Marcos: virou pares, mais rígido"]}`; assert `state.equipe[0].naoPode` = `["dom"]`, sexo mantido, `#alertas` casa `/Do seu briefing aplicamos: Lia não trabalha domingo/` e `/Não consegui aplicar/`. Variante com rota 500: grade monta e `#alertas` casa `/restrições do briefing não aplicadas/`.
- [ ] **Step 2: Teste painel** — conta nova, `POST /painel/api/ia/briefing` → 200 com `equipe` array; segunda chamada após salvar escala → 409; saldo de créditos inalterado.
- [ ] **Step 3:** rodar ambos → FALHA.
- [ ] **Step 4:** implementar rota e o fluxo no cliente (chama a rota antes do PUT quando `PAINEL.ia`; mescla só `naoPode`, `folgaFixa`, `naoFolgaCom`, `horas`, `horasDia` por id; `normalizar`; gera; PUT).
- [ ] **Step 5:** `(cd painel && npm run build) && node tests/painel.e2e.mjs` e `node tests/app.e2e.mjs` → PASS.
- [ ] **Step 6: Commit** `Briefing: restrições da equipe aplicadas pela IA e avisadas`.

### Task 5: Publicar

- [ ] `node tests/escala.motor.mjs`, `node tests/app.e2e.mjs`, `node tests/painel.e2e.mjs` todos verdes.
- [ ] Push; deploy manual dos apps `jornada40h` e `jornada40h-painel` no Dokploy; conferir `deployment.all` = done e `/painel` 200.
- [ ] Atualizar `docs/ESTADO.md`.
