import { NextResponse } from "next/server";
import { usuarioAtual } from "@/lib/auth";
import { limitar } from "@/lib/limite";
import { ErroIA, iaAtiva } from "@/lib/ia";
import { lerConvencao, type Entrada } from "@/lib/convencao";
import { abrirRodada, fecharRodada } from "@/lib/creditos";

export const maxDuration = 180;

const MAX_PDF = 10 * 1024 * 1024; // 10 MB
const MAX_TEXTO = 200_000; // caracteres

// Convenção coletiva anexada: o dono manda o PDF (multipart, campo "arquivo") ou cola o texto (JSON { texto }).
// A IA devolve nome, registro, vigência e só as regras que a escala sabe aplicar; o navegador mostra e o dono
// escolhe o que aplicar. Grátis (sem crédito), 3 por dia por conta. O PDF não fica guardado.
export async function POST(req: Request) {
  const u = await usuarioAtual();
  if (!u) return NextResponse.json({ erro: "Entre de novo." }, { status: 401 });
  if (!iaAtiva()) return NextResponse.json({ erro: "A IA ainda não está ligada." }, { status: 503 });

  const tamanho = Number(req.headers.get("content-length") || 0);
  if (tamanho > MAX_PDF + 64 * 1024) return NextResponse.json({ erro: "O arquivo passa de 10 MB." }, { status: 413 });

  let entrada: Entrada;
  const tipo = req.headers.get("content-type") || "";
  if (tipo.startsWith("multipart/form-data")) {
    let form: FormData;
    try { form = await req.formData(); } catch { return NextResponse.json({ erro: "Envio inválido." }, { status: 400 }); }
    const arq = form.get("arquivo");
    if (!arq || typeof arq === "string") return NextResponse.json({ erro: "Escolha o PDF da convenção." }, { status: 400 });
    if (arq.size > MAX_PDF) return NextResponse.json({ erro: "O arquivo passa de 10 MB." }, { status: 413 });
    const bytes = Buffer.from(await arq.arrayBuffer());
    // Confere o conteúdo, não só o tipo que o navegador declarou.
    if (arq.type !== "application/pdf" || bytes.subarray(0, 5).toString("latin1") !== "%PDF-") {
      return NextResponse.json({ erro: "O arquivo precisa ser um PDF." }, { status: 400 });
    }
    entrada = { pdf: bytes.toString("base64") };
  } else {
    let corpo: { texto?: unknown };
    try { corpo = await req.json(); } catch { return NextResponse.json({ erro: "JSON inválido." }, { status: 400 }); }
    const texto = typeof corpo?.texto === "string" ? corpo.texto.trim() : "";
    if (texto.length < 200) return NextResponse.json({ erro: "Cole o texto da convenção (está curto demais)." }, { status: 400 });
    if (texto.length > MAX_TEXTO) return NextResponse.json({ erro: "O texto passa de 200 mil caracteres. Envie o PDF." }, { status: 413 });
    entrada = { texto };
  }

  const bloqueio = limitar([{ chave: "iacv:dia:" + u.id, max: 3, janelaMin: 24 * 60 }]);
  if (bloqueio) {
    return NextResponse.json({ erro: "Você já leu 3 convenções hoje. Tente de novo amanhã." }, { status: 429, headers: bloqueio.headers });
  }

  const aberta = abrirRodada(u.id, "convencao", false);
  const rodada = "rodada" in aberta ? aberta.rodada : 0;
  const t0 = Date.now();
  try {
    const { convencao, uso } = await lerConvencao(entrada);
    if (rodada) fecharRodada(rodada, uso, Date.now() - t0);
    return NextResponse.json({ convencao });
  } catch (err) {
    const msg = err instanceof ErroIA ? err.message : "A IA não conseguiu ler a convenção agora. Tente de novo em alguns minutos.";
    if (!(err instanceof ErroIA)) console.error("[ia/convencao]", err instanceof Error ? err.message : err);
    return NextResponse.json({ erro: msg }, { status: 503 });
  }
}
