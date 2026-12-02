# Horas iguais na escala + restrições do briefing aplicadas — design

Data: 02/12/2026 · Aprovado pelo Carlos na conversa.

## Por quê

Escala da Fat Guys (conta gustavo@grocha.adv.br) saiu com 17,3 h / 23 h / 28,8 h entre funcionários de tempo
integral: o motor só escala até o mínimo do dia e quem sobra vira "reserva" (0 h). Regra do Carlos: **funcionário
de tempo integral não pode ter horas diferentes dos colegas.** E o briefing de onboarding (6b2be41) manda as
restrições (horista sex–dom, quem não folga junto) só para a memória da IA: a equipe fica sem `naoPode`,
`naoFolgaCom` etc., e a escala viola o que o dono escreveu, sem aviso.

## Objetivos

1. Tempo integral nunca fica de reserva: dia disponível vira turno → horas iguais.
2. Avisos dizem quando sobra gente (equipe acima do mínimo) e, se ainda assim houver horas diferentes entre
   integrais, dizem quem e por quê.
3. Briefing: restrições escritas em texto livre viram campos da equipe; avisos mostram o que foi aplicado e o que
   não deu para aplicar.

## Não-objetivos

- Não mexer na conta do Gustavo (ele vê a mudança se gerar de novo).
- Não mudar o motor `engine/escala.js` / `site/js/escala.js`.
- Horista / meio período / jornada própria continuam com horas próprias.

## Abordagens consideradas

- **Reserva vira turno (escolhida):** única que garante igualdade.
- Rodízio de reserva: 8 reservas para 9 pessoas na semana nunca fecha igual. Descartada.
- Briefing — IA extrai restrições (escolhida) × formulário estruturado (cadastro longo, abandono) × leitor por
  regex (frágil). IA por conta da casa, sem créditos do cliente; erro de leitura fica visível no aviso.

## Desenho

- `gerar` (site/app/app.js): passo final `preencherReservas` para integrais: cada `livre` vira o turno do dia
  que mais cobre (desempate: menos gente no turno), respeitando folga fixa, não pode, 11 h de interjornada,
  limite semanal e jornada própria. Antes de `encaixarParciais`.
- Avisos: "Sobra gente" com pessoas a mais × necessárias por dia; "Horas diferentes" listando integrais fora da
  moda e o motivo, quando houver.
- Briefing: rota no painel chama a IA (modelo barato, sem débito de crédito) com equipe + observações e recebe
  JSON por pessoa `{naoPode, folgaFixa, naoFolgaCom, horista/horas}` + `naoAplicado[]`. Cliente aplica,
  regenera e guarda o resumo em `state.briefingAplicado` para os avisos. Grupo "os três não folgam juntos"
  vira pares (mais rígido) e o aviso diz isso. Se a IA falhar, segue como hoje com aviso "restrições do
  briefing não aplicadas, confira em Equipe".
- Briefing, passo 3: depois de escrever a equipe, lista com cada nome e escolha **obrigatória** de sexo (F / M),
  explicando que serve para a regra do domingo da mulher (CLT, art. 386). Vai para `equipe[i].sexo`. Nunca
  deduzir pelo nome (pedido do Carlos em 02/12).
- Testes e2e: caso Fat Guys (9 pessoas, 17–23 h, 5/6 por dia) → integrais com horas iguais; restrições do
  briefing aplicadas (IA mockada).

## Fica para quem implementa

Nomes de funções, texto exato dos avisos, prompt da IA, formato do mock nos testes.
