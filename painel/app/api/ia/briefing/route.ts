import { NextResponse } from "next/server";
import { usuarioAtual, ipDe } from "@/lib/auth";
import { limitar } from "@/lib/limite";
import { ErroIA, iaAtiva, pedirAjuste } from "@/lib/ia";
import { getDb } from "@/lib/db";

export const maxDuration = 120;

const LIMITE = 60_000; // bytes do corpo (estado do briefing + texto)

const PEDIDO =
  "Aplique na equipe só as restrições escritas no briefing abaixo: dias que a pessoa não pode trabalhar, folga fixa, " +
  "horista ou meio período (com as horas por semana), quem não pode folgar no mesmo dia que quem (marque nas duas pessoas; " +
  "um grupo de 3 ou mais vira pares e diga isso em avisos). Não mude nome, função, sexo, salário, horários nem custos. " +
  "Em mudancas, uma linha curta por restrição aplicada. Em avisos, o que estava escrito e não deu para aplicar, e por quê.";

// Primeira escala da conta: a IA lê as restrições escritas no briefing (texto livre) e devolve a equipe com os campos
// preenchidos. Corpo: { estado, briefing: { equipe, observacoes, pico? } }. Grátis (sem crédito) e só para conta sem
// escala, com limite por dia: não vira um atalho para pedidos de IA sem custo.
export async function POST(req: Request) {
  const u = await usuarioAtual();
  if (!u) return NextResponse.json({ erro: "Entre de novo." }, { status: 401 });
  if (!iaAtiva()) return NextResponse.json({ erro: "A IA ainda não está ligada." }, { status: 503 });
  if (getDb().prepare("SELECT 1 FROM escalas WHERE usuario_id = ?").get(u.id)) {
    return NextResponse.json({ erro: "A conta já tem escala." }, { status: 409 });
  }
  const bloqueio = limitar([
    { chave: "iabr:dia:" + u.id, max: 3, janelaMin: 24 * 60 },
    { chave: "iabr:ip:" + ipDe(req), max: 10, janelaMin: 60 },
  ]);
  if (bloqueio) return bloqueio;

  const texto = await req.text();
  if (texto.length > LIMITE) return NextResponse.json({ erro: "Briefing grande demais." }, { status: 413 });
  let corpo: { estado?: unknown; briefing?: unknown };
  try { corpo = JSON.parse(texto); } catch { return NextResponse.json({ erro: "JSON inválido." }, { status: 400 }); }
  const e = corpo.estado as { equipe?: unknown; funcionamento?: unknown; custos?: unknown } | undefined;
  const b = (corpo.briefing && typeof corpo.briefing === "object" ? corpo.briefing : {}) as Record<string, unknown>;
  if (!e || typeof e !== "object" || !Array.isArray(e.equipe)) return NextResponse.json({ erro: "Estado inválido." }, { status: 400 });
  const txt = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const briefing = ["Equipe como o dono escreveu:\n" + txt(b.equipe, 4000), "Observações: " + txt(b.observacoes, 2000), "Pico: " + txt(b.pico, 300)].join("\n");

  try {
    const { resultado } = await pedirAjuste({ pedido: PEDIDO + "\n\nBriefing:\n" + briefing, contexto: { ...e, regras: {} } });
    const r = resultado as { proposta?: { equipe?: unknown[] }; mudancas?: unknown[]; avisos?: unknown[] };
    const equipe = Array.isArray(r.proposta?.equipe) ? r.proposta!.equipe : [];
    const lista = (a: unknown) => (Array.isArray(a) ? a.filter(x => typeof x === "string").slice(0, 30) : []);
    return NextResponse.json({ equipe, aplicado: lista(r.mudancas), naoAplicado: lista(r.avisos) });
  } catch (err) {
    const msg = err instanceof ErroIA ? err.message : "A IA não respondeu agora.";
    if (!(err instanceof ErroIA)) console.error("[ia/briefing]", err instanceof Error ? err.message : err);
    return NextResponse.json({ erro: msg }, { status: 502 });
  }
}
