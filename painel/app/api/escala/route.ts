import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { usuarioAtual } from "@/lib/auth";
import { limitar } from "@/lib/limite";
import { enviarAviso } from "@/lib/email";

const LIMITE = 300_000; // bytes do estado serializado

// Briefing inicial do painel (mesmos campos de site/obrigado.html, sem e-mail: vem do login).
type Briefing = { nome?: string; whatsapp?: string; cidade?: string; tipo?: string; equipe?: string; pico?: string; preferencia?: string; observacoes?: string };

function txt(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function lerBriefing(v: unknown): Required<Briefing> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const b = v as Record<string, unknown>;
  return {
    nome: txt(b.nome, 80), whatsapp: txt(b.whatsapp, 40), cidade: txt(b.cidade, 80), tipo: txt(b.tipo, 60),
    equipe: txt(b.equipe, 4000), pico: txt(b.pico, 300), preferencia: txt(b.preferencia, 60), observacoes: txt(b.observacoes, 2000),
  };
}

/** Porte de casoDoBriefing_ (apps-script/Code.gs), com o WhatsApp numa linha "Contato". */
function casoDoBriefing(p: Briefing): string {
  const linhas: string[] = [];
  if (p.whatsapp) linhas.push("Contato: WhatsApp " + p.whatsapp);
  if (p.tipo || p.cidade) linhas.push("Negócio: " + [p.tipo, p.cidade].filter(Boolean).join(", "));
  if (p.equipe) linhas.push("Equipe como o dono escreveu:\n" + String(p.equipe).trim());
  if (p.pico) linhas.push("Horário de pico: " + String(p.pico).trim());
  if (p.preferencia) linhas.push("Preferência: " + String(p.preferencia).trim());
  if (p.observacoes) linhas.push("Observações: " + String(p.observacoes).trim());
  return linhas.join("\n").slice(0, 2000);
}

export async function GET() {
  const u = await usuarioAtual();
  if (!u) return NextResponse.json({ erro: "Entre de novo." }, { status: 401 });
  const row = getDb().prepare("SELECT estado, atualizado_em FROM escalas WHERE usuario_id = ?").get(u.id) as
    | { estado: string; atualizado_em: string }
    | undefined;
  return NextResponse.json({ estado: row ? JSON.parse(row.estado) : null, atualizadoEm: row?.atualizado_em ?? null });
}

export async function PUT(req: Request) {
  const u = await usuarioAtual();
  if (!u) return NextResponse.json({ erro: "Entre de novo." }, { status: 401 });
  const bloqueio = limitar([{ chave: "escala:" + u.id, max: 120, janelaMin: 1 }]);
  if (bloqueio) return bloqueio;
  const texto = await req.text();
  if (texto.length > LIMITE) return NextResponse.json({ erro: "Escala grande demais." }, { status: 413 });
  let corpo: { estado?: unknown; briefing?: unknown };
  try { corpo = JSON.parse(texto); } catch { return NextResponse.json({ erro: "JSON inválido." }, { status: 400 }); }
  const e = corpo.estado as Record<string, unknown> | undefined;
  if (!e || typeof e !== "object" || Array.isArray(e) || !Array.isArray(e.equipe) || typeof e.funcionamento !== "object") {
    return NextResponse.json({ erro: "Estado inválido." }, { status: 400 });
  }
  const db = getDb();
  const briefing = lerBriefing(corpo.briefing);
  // Briefing só vale na primeira escala da conta (depois, o PUT é um salvamento comum).
  const primeira = !!briefing && !db.prepare("SELECT 1 FROM escalas WHERE usuario_id = ?").get(u.id);
  db.prepare("INSERT INTO escalas (usuario_id, estado, atualizado_em) VALUES (?, ?, datetime('now')) ON CONFLICT(usuario_id) DO UPDATE SET estado = excluded.estado, atualizado_em = excluded.atualizado_em")
    .run(u.id, JSON.stringify(e));
  if (primeira && briefing) {
    const caso = casoDoBriefing(briefing);
    const atual = db.prepare("SELECT caso FROM usuarios WHERE id = ?").get(u.id) as { caso: string } | undefined;
    const novoCaso = atual?.caso ? (atual.caso + "\n\n" + caso).slice(0, 4000) : caso;
    db.prepare("UPDATE usuarios SET caso = ?, nome = CASE WHEN ? <> '' THEN ? ELSE nome END WHERE id = ?")
      .run(novoCaso, briefing.nome, briefing.nome, u.id);
    const neg = e.negocio as { nome?: unknown; tipo?: unknown } | undefined;
    const negocio = txt(neg?.nome, 80), tipo = briefing.tipo || txt(neg?.tipo, 60);
    const pessoas = (e.equipe as unknown[]).length;
    const resumo = [
      `${briefing.nome || u.nome || "(sem nome)"} · ${briefing.whatsapp || "sem WhatsApp"} · ${u.email}`,
      [negocio, tipo, briefing.cidade].filter(Boolean).join(" · "),
      `${pessoas} pessoa(s) na equipe.`,
      "",
      caso,
      "",
      "Escala inicial montada no painel a partir do briefing. Revise e chame no WhatsApp.",
    ].join("\n");
    try {
      await enviarAviso(`🧾 Novo pedido: ${negocio || briefing.nome || u.email} (${tipo})`, resumo);
    } catch (err) {
      console.error("[escala] aviso do briefing não enviado:", err instanceof Error ? err.message : err);
    }
  }
  return NextResponse.json({ ok: true });
}
