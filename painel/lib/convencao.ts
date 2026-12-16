import Anthropic from "@anthropic-ai/sdk";
import { ErroIA, modeloPadrao, type Uso } from "./ia";

// Convenção coletiva (CCT) anexada: a IA lê o PDF (ou o texto colado) e devolve só as regras que o motor da escala
// sabe aplicar. A CLT vale sempre; a convenção só muda o que ela diz de forma expressa.

export const TIPOS = ["jornadaSemanal", "jornadaDiaria", "domingoMulher", "domingoTodos", "intervaloMin", "adicionalHE", "pisoSalarial"] as const;
export type TipoRegra = (typeof TIPOS)[number];
export type Regra = { tipo: TipoRegra; valor: boolean | number; texto: string; clausula: string };
export type Convencao = { nome: string; registro: string; vigencia: string; categoria: string; regras: Regra[]; outras: { texto: string; clausula: string }[] };

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["nome", "registro", "vigencia", "categoria", "regras", "outras"],
  properties: {
    nome: { type: "string", description: "nome curto da convenção (sindicatos e categoria)" },
    registro: { type: "string", description: "número de registro no Mediador (ex.: MG001068/2025) ou vazio" },
    vigencia: { type: "string", description: "período de vigência (ex.: 01/05/2025 a 30/04/2026) ou vazio" },
    categoria: { type: "string", description: "categoria profissional coberta (ex.: empregados no comércio de Belo Horizonte)" },
    regras: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["tipo", "valor", "texto", "clausula"],
        properties: {
          tipo: { type: "string", enum: [...TIPOS] },
          valor: { type: "number", description: "jornadaSemanal: horas por semana (ex.: 40); jornadaDiaria: horas por dia (ex.: 7.33); domingoMulher: 0; domingoTodos: 2 ou 3 (semanas); intervaloMin: 60 ou 120; adicionalHE: percentual (ex.: 60); pisoSalarial: reais por mês (ex.: 1850.5)" },
          texto: { type: "string", description: "o que muda na escala, em uma frase curta para o dono do negócio" },
          clausula: { type: "string", description: "cláusula de onde vem (ex.: cláusula 12ª) ou vazio" },
        },
      },
    },
    outras: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["texto", "clausula"],
        properties: { texto: { type: "string" }, clausula: { type: "string" } },
      },
    },
  },
} as const;

const SISTEMA = `Você lê convenções coletivas de trabalho (CCT) brasileiras para o painel da Jornada 40h, que monta escalas 5x2 de pequenos negócios (comércio, padarias, restaurantes).

A CLT vale sempre. A convenção só muda o que ela diz de forma expressa. Na dúvida, não ponha a regra em "regras".

Em "regras", só estes tipos, e só quando a convenção trouxer a cláusula:
- jornadaSemanal (valor: horas por semana, ex.: 40): SOMENTE se a convenção fixar, de forma expressa, uma jornada normal semanal para a categoria (ex.: "jornada de 40 horas semanais"). Não use para banco de horas, compensação, hora extra nem jornada especial de um cargo só.
- jornadaDiaria (valor: horas por dia, ex.: 7.33 para 7h20): SOMENTE se a convenção fixar, de forma expressa, uma jornada normal diária menor que 8 h para a categoria.
- domingoTodos (valor 2 ou 3): SOMENTE se a convenção disser, de forma expressa, que a folga de todos os empregados cai no domingo pelo menos 1 vez a cada N semanas (2 = quinzenal, 3 = a cada 3 semanas). Se for só para as mulheres, ou se repetir a lei, não inclua.
- domingoMulher (valor 0): SOMENTE se a convenção fixar, de forma expressa, outro regime de domingo para as mulheres que substitui o revezamento quinzenal (CLT, art. 386). Se ela não falar disso ou repetir a CLT, não inclua.
- intervaloMin (valor 60 ou 120): só se a convenção fixar o intervalo de refeição de quem trabalha mais de 6 h (1 h = 60, 2 h = 120).
- adicionalHE (valor: percentual, ex.: 60): adicional de hora extra dos dias normais.
- pisoSalarial (valor: reais por mês): o menor piso da convenção que vale para comércio/atendimento/balconista (não o de gerente, nem o de menor aprendiz).
Cada tipo no máximo uma vez. "texto" diz o que muda na escala em uma frase curta (ex.: "Intervalo de 2 h para refeição", "Jornada de 40 h por semana"). "clausula" diz de onde vem (ex.: "cláusula 12ª").

Em "outras", até 12 regras da convenção que mexem com escala ou folha e que o painel não aplica sozinho: pagamento ou folga de domingo e feriado, banco de horas, folga, jornada especial, abertura em feriado, adicional noturno. Uma frase curta cada, com a cláusula.

Escreva em português do Brasil, frases curtas, sem jargão. Se o documento não for uma convenção coletiva, devolva nome vazio, regras e outras vazias.`;

// Faixas aceitas: fora delas a regra é ignorada (a jornada só vale se for menor que a da lei, conferido no app).
const FAIXA = { jornadaSemanal: [20, 44], jornadaDiaria: [4, 10] } as const;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Limpa o JSON da IA: só tipos conhecidos, uma vez cada, valores dentro do possível. */
export function sanitizar(r: unknown): Convencao {
  const o = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
  const regras: Regra[] = [];
  const convertidas: { texto: string; clausula: string }[] = [];
  const vistos = new Set<string>();
  for (const x of Array.isArray(o.regras) ? o.regras : []) {
    const q = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const tipo = q.tipo as TipoRegra;
    if (!TIPOS.includes(tipo) || vistos.has(tipo)) continue;
    let valor: boolean | number;
    const n = Number(q.valor);
    if (tipo === "jornadaSemanal" || tipo === "jornadaDiaria") {
      const [a, b] = FAIXA[tipo];
      if (!(n >= a && n <= b)) continue; // fora do possível: leitura errada, não aplica
      valor = Math.round(n * 10) / 10;
    } else if (tipo === "domingoTodos") {
      if (n === 3) {
        // A escala tem 2 semanas (A e B): a cada 3 semanas não cabe. Vira "outra regra", para o dono conferir.
        convertidas.push({ texto: str(q.texto, 300) || "Folga no domingo a cada 3 semanas para todos", clausula: str(q.clausula, 60) });
        vistos.add(tipo);
        continue;
      }
      if (n !== 2) continue;
      valor = 2;
    } else if (tipo === "domingoMulher") {
      if (q.valor !== false && q.valor !== 0 && q.valor !== "false") continue; // só serve para desligar a regra
      valor = false;
    } else if (tipo === "intervaloMin") {
      // Aceita horas (1, 2) ou minutos (60, 120).
      const m = n > 0 && n <= 3 ? n * 60 : n;
      if (m !== 60 && m !== 120) continue;
      valor = m;
    } else if (tipo === "adicionalHE") {
      if (!(n >= 50 && n <= 200)) continue; // menos de 50% fica abaixo da Constituição (art. 7º, XVI)
      valor = Math.round(n);
    } else {
      if (!(n >= 500 && n <= 20000)) continue;
      valor = Math.round(n * 100) / 100;
    }
    vistos.add(tipo);
    regras.push({ tipo, valor, texto: str(q.texto, 200), clausula: str(q.clausula, 60) });
  }
  const outras = convertidas.concat((Array.isArray(o.outras) ? o.outras : []).map(x => {
    const q = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    return { texto: str(q.texto, 300), clausula: str(q.clausula, 60) };
  })).filter(x => x.texto).slice(0, 12);
  return { nome: str(o.nome, 160), registro: str(o.registro, 40), vigencia: str(o.vigencia, 80), categoria: str(o.categoria, 200), regras, outras };
}

// IA_MOCK: resultado fixo, para os testes.
const MOCK = {
  nome: "CCT Comércio de Belo Horizonte 2025/2026",
  registro: "MG001068/2025",
  vigencia: "01/05/2025 a 30/04/2026",
  categoria: "Empregados no comércio de Belo Horizonte",
  regras: [
    { tipo: "jornadaSemanal", valor: 40, texto: "Jornada de 40 h por semana", clausula: "cláusula 8ª" },
    { tipo: "intervaloMin", valor: 120, texto: "Intervalo de 2 h para refeição", clausula: "cláusula 12ª" },
    { tipo: "domingoMulher", valor: false, texto: "Mulheres seguem o mesmo rodízio de domingo dos homens", clausula: "cláusula 20ª" },
    { tipo: "adicionalHE", valor: 60, texto: "Hora extra com adicional de 60%", clausula: "cláusula 9ª" },
    { tipo: "pisoSalarial", valor: 1850, texto: "Piso de R$ 1.850 para balconista", clausula: "cláusula 3ª" },
    { tipo: "inventado", valor: 1, texto: "tipo que o motor não conhece", clausula: "" },
    { tipo: "jornadaDiaria", valor: 12, texto: "fora da faixa: sai", clausula: "" },
    { tipo: "domingoTodos", valor: 3, texto: "Folga no domingo a cada 3 semanas para todos", clausula: "cláusula 14ª" },
  ],
  outras: [
    { texto: "Trabalho em feriado pago em dobro ou com folga compensatória", clausula: "cláusula 22ª" },
    { texto: "Banco de horas só com acordo assinado pelo sindicato", clausula: "cláusula 15ª" },
  ],
};

// IA_MOCK com "[todos]" no texto: folga no domingo a cada 2 semanas para todos e jornada diária menor.
const MOCK_TODOS = {
  nome: "CCT Comércio Teste — domingo para todos",
  registro: "",
  vigencia: "",
  categoria: "Comércio",
  regras: [
    { tipo: "domingoTodos", valor: 2, texto: "Folga no domingo a cada 2 semanas para todos", clausula: "cláusula 14ª" },
    { tipo: "domingoTodos", valor: 3, texto: "repetido: sai", clausula: "" },
    { tipo: "jornadaSemanal", valor: 10, texto: "fora da faixa: sai", clausula: "" },
    { tipo: "jornadaDiaria", valor: "7.33", texto: "Jornada de 7h20 por dia", clausula: "cláusula 8ª" },
  ],
  outras: [],
};

export type Entrada = { pdf: string } | { texto: string };

export async function lerConvencao(entrada: Entrada): Promise<{ convencao: Convencao; uso: Uso | null }> {
  if (process.env.IA_MOCK === "1" && !process.env.ANTHROPIC_API_KEY) {
    await new Promise(r => setTimeout(r, Number(process.env.IA_MOCK_MS) || 0));
    if ("texto" in entrada && entrada.texto.includes("[falha]")) throw new ErroIA("A IA não conseguiu ler a convenção agora.");
    return { convencao: sanitizar("texto" in entrada && entrada.texto.includes("[todos]") ? MOCK_TODOS : MOCK), uso: null };
  }
  const m = modeloPadrao();
  const doc: Anthropic.Messages.DocumentBlockParam = "pdf" in entrada
    ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: entrada.pdf } }
    : { type: "document", source: { type: "text", media_type: "text/plain", data: entrada.texto } };
  const client = new Anthropic();
  const resposta = await client.messages.create({
    model: m,
    max_tokens: 8000,
    output_config: { format: { type: "json_schema", schema: SCHEMA } },
    system: SISTEMA,
    messages: [{ role: "user", content: [doc, { type: "text", text: "Leia a convenção coletiva acima e devolva o JSON pedido." }] }],
  });
  if (resposta.stop_reason === "refusal") throw new ErroIA("A IA não conseguiu ler essa convenção.");
  if (resposta.stop_reason === "max_tokens") throw new ErroIA("A convenção ficou grande demais para ler de uma vez.");
  const texto = resposta.content.map(b => (b.type === "text" ? b.text : "")).join("");
  const u = resposta.usage;
  const uso: Uso = { modelo: m, entrada: u.input_tokens, saida: u.output_tokens, cacheLido: u.cache_read_input_tokens || 0, cacheGravado: u.cache_creation_input_tokens || 0 };
  try {
    return { convencao: sanitizar(JSON.parse(texto)), uso };
  } catch {
    throw new ErroIA("A IA devolveu uma resposta que não deu para ler. Tente de novo.");
  }
}
