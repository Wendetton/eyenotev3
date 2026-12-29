import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { CAMPOS, MARCA_RX } from '@/utils/evolucao';

// IA da janela de evolução.
// GET            -> { estado: 'pronta' | 'senha' | 'desligada', motivo? }
// POST {senha}   -> libera este aparelho por 30 dias
// POST {pedido, campos, historico} -> { mudancas: [{id, texto}], resposta }
//
// O Eyenote não tem login e o endereço é público: sem a senha, qualquer um usaria a chave da
// IA. Nada do que passa por aqui é gravado ou registrado em log, e o nome do paciente não é
// enviado pela tela.

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const COOKIE = 'evolucao_acesso';
const VALIDADE = 30 * 24 * 3600;
const SENHA_MINIMA = 10;

// O que falta configurar neste ambiente do Vercel (só o motivo, nunca o valor).
function pendencia() {
  const senha = process.env.EVOLUCAO_SENHA || '';
  const faltam = [!process.env.ANTHROPIC_API_KEY && 'ANTHROPIC_API_KEY', !senha && 'EVOLUCAO_SENHA'].filter(Boolean);
  if (faltam.length) return `Falta no Vercel (${process.env.VERCEL_ENV || 'local'}): ${faltam.join(' e ')}.`;
  return senha.length < SENHA_MINIMA ? `A EVOLUCAO_SENHA precisa ter ${SENHA_MINIMA} caracteres ou mais.` : '';
}
const resumo = (s) => createHash('sha256').update(s).digest();
const iguais = (a, b) => timingSafeEqual(resumo(a), resumo(b));
// Trocar a senha (ou a chave da IA) desliga todos os aparelhos liberados.
const assinar = (validade) =>
  createHmac('sha256', `${process.env.ANTHROPIC_API_KEY}|${process.env.EVOLUCAO_SENHA}`).update(`evolucao|${validade}`).digest('hex');
function liberado(request) {
  const [validade, assinatura] = (request.cookies.get(COOKIE)?.value || '').split('.');
  return Number(validade) > Date.now() / 1000 && !!assinatura && iguais(assinatura, assinar(validade));
}

const responder = (corpo, status = 200) => NextResponse.json(corpo, { status, headers: { 'Cache-Control': 'no-store' } });
const erro = (mensagem, status, estado) => responder({ erro: mensagem, estado }, status);

const ids = Object.keys(CAMPOS);
const Pedido = z.object({
  pedido: z.string().trim().min(1).max(4000),
  campos: z.record(z.enum(ids), z.string().max(6000)),
  historico: z.array(z.object({ pedido: z.string().max(4000), resposta: z.string().max(2000) })).max(4).default([]),
});
const Resposta = z.object({ mudancas: z.array(z.object({ id: z.enum(ids), texto: z.string() })), resposta: z.string() });
const FORMATO = {
  type: 'json_schema',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['mudancas', 'resposta'],
    properties: {
      mudancas: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'texto'],
          properties: { id: { type: 'string', enum: ids }, texto: { type: 'string' } },
        },
      },
      resposta: { type: 'string' },
    },
  },
};

const INSTRUCOES = `Você é a assistente de um oftalmologista brasileiro. Ele atende e, ao mesmo tempo, pede que você edite a evolução do paciente.

Campos da evolução (id: significado):
${ids.map((id) => `- ${id}: ${CAMPOS[id][1]}`).join('\n')}

Como responder:
- "mudancas": para cada campo que o pedido altera, o texto inteiro do campo já alterado, sem o rótulo. Preserve o que o pedido não menciona.
- "resposta": uma frase curta em português dizendo o que fez. Se ele fez uma pergunta, responda em até 3 frases e deixe "mudancas" vazio.

Estilo dele: MAIÚSCULAS, telegráfico, siglas usuais (AO, OD, OE, SEM ALT, ESCV FISIO, NEGA, HAS, DM). Conduta com um item por linha, sem linhas em branco.

Regras:
- Nunca acrescente achado, medida, diagnóstico ou conduta que ele não informou. Os campos começam com valores padrão do modelo (NEGA, SEM ALT, 20/20, 12): ao receber um achado, substitua o padrão que ele contradiz.
- Se faltar o olho, o número ou houver mais de uma interpretação, não mude o campo: pergunte em "resposta".
- Copie números e graus exatamente como ele escreveu.
- ${MARCA_RX} representa o grau prescrito, que vem do EyeNote. Mantenha a marca onde está; só a retire, com a linha PRESCREVO RX, se ele disser que não vai prescrever óculos. Se ele pedir para mudar o grau, explique que isso é feito no seletor de graus.
- Hipóteses diagnósticas ficam na conduta.
- Se ele pedir sua opinião, apresente como sugestão a conferir.
- Campo ausente da lista enviada teve o rótulo apagado: diga isso se o pedido depender dele.`;

export async function GET(request) {
  const motivo = pendencia();
  return responder(motivo ? { estado: 'desligada', motivo } : { estado: liberado(request) ? 'pronta' : 'senha' });
}

export async function POST(request) {
  if (pendencia()) return erro('A IA ainda não foi ligada.', 503, 'desligada');
  // Só JSON: um formulário de outro site não consegue chamar esta rota.
  if (!request.headers.get('content-type')?.startsWith('application/json')) return erro('Pedido inválido.', 415);
  const corpo = await request.json().catch(() => null);

  if (typeof corpo?.senha === 'string') {
    if (!iguais(corpo.senha, process.env.EVOLUCAO_SENHA)) {
      await new Promise((r) => setTimeout(r, 1500));
      return erro('Senha incorreta.', 401, 'senha');
    }
    const validade = Math.floor(Date.now() / 1000) + VALIDADE;
    const r = responder({ estado: 'pronta' });
    r.cookies.set(COOKIE, `${validade}.${assinar(validade)}`, {
      httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/api/evolucao', maxAge: VALIDADE,
    });
    return r;
  }

  if (!liberado(request)) return erro('Digite a senha para usar a IA neste aparelho.', 401, 'senha');
  const lido = Pedido.safeParse(corpo);
  if (!lido.success) return erro('Pedido longo demais ou inválido.', 400);
  const { pedido, campos, historico } = lido.data;

  try {
    const cliente = new Anthropic({ timeout: 50_000, maxRetries: 0 });
    const r = await cliente.beta.messages.create({
      model: 'claude-opus-5-6',
      max_tokens: 8000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: FORMATO },
      system: INSTRUCOES,
      messages: [
        ...historico.flatMap((h) => [
          { role: 'user', content: h.pedido },
          { role: 'assistant', content: h.resposta || 'Feito.' },
        ]),
        { role: 'user', content: `Evolução neste momento:\n${JSON.stringify(campos, null, 1)}\n\nPedido do médico:\n${pedido}` },
      ],
    });
    const texto = r.content.filter((b) => b.type === 'text').at(-1)?.text;
    if (r.stop_reason !== 'end_turn' || !texto) {
      console.error('Evolução: resposta não utilizada', r.stop_reason);
      return erro('A IA não conseguiu responder a esse pedido. Tente escrever de outro jeito.', 502);
    }
    return responder(Resposta.parse(JSON.parse(texto)));
  } catch (e) {
    // Só o tipo do erro: a mensagem poderia conter trecho da evolução.
    console.error('Evolução: falha na IA', e?.name, e?.status ?? '');
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return erro('A chave da IA foi recusada. Confira a chave no Vercel.', 502);
    if (e instanceof Anthropic.RateLimitError) return erro('Muitos pedidos seguidos. Tente de novo em instantes.', 429);
    if (e instanceof Anthropic.APIConnectionTimeoutError) return erro('A IA demorou demais. Tente de novo.', 504);
    return erro('Não consegui responder agora. Tente de novo.', 502);
  }
}
