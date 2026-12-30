import { NextResponse } from 'next/server';

// POST /api/prodoctor/receita
// Anexa o PDF da receita em "Imagens e Documentos" do prontuário do paciente no ProDoctor.
// Corpo: { patientId, docId, pdfBase64, prescriptionType } para a receita de óculos, ou
// { patientId, docId, pdfBase64, kind: 'medication', summary } para a de medicação.
//
// As chaves da API (PRODOCTOR_API_KEY / PRODOCTOR_API_PASSWORD) ficam só no servidor.
// O Eyenote não tem login, então a rota só grava quando a ficha do paciente existe, pertence
// ao médico informado (docId) e traz o código do ProDoctor gravado pelo Painel. O código
// do prontuário nunca vem do navegador: é lido da ficha aqui no servidor.

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const PD_BASE = process.env.PRODOCTOR_API_BASE || 'https://open-api.prodoctor.net/api/v1/';
const LOCAL_PRODOCTOR = 1;

// Código do Eyenote de cada médico -> código do usuário dele no ProDoctor (os mesmos do
// Painel). A receita é gravada em nome do médico, e não da chave da API, para que ele
// consiga gerenciar (e excluir) o documento dentro do ProDoctor.
const USUARIOS_PRODOCTOR = {
  xqw91md52y: 4, // Dr. Fernando
  ztnz7qyvshe: 2, // Dr. Paulo
};
const PROJECT_ID = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST
  ? `http://${process.env.FIRESTORE_EMULATOR_HOST}`
  : 'https://firestore.googleapis.com';

const patientUrl = (patientId, query = '') =>
  `${FIRESTORE_HOST}/v1/projects/${PROJECT_ID}/databases/(default)/documents/patients/${encodeURIComponent(patientId)}` +
  `?key=${process.env.NEXT_PUBLIC_FIREBASE_API_KEY}${query}`;

const brazilNow = () => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    }).formatToParts(new Date()).map((p) => [p.type, p.value]),
  );
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    dateBR: `${parts.day}-${parts.month}-${parts.year}`,
    stamp: `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}:${parts.second}`,
  };
};

const toInt = (v) => {
  const n = Number(v?.integerValue ?? v?.doubleValue ?? v?.stringValue);
  return Number.isInteger(n) && n > 0 ? n : null;
};

async function pdCall(method, route, body) {
  const res = await fetch(PD_BASE + route, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-APIKEY': process.env.PRODOCTOR_API_KEY,
      'X-APIPASSWORD': process.env.PRODOCTOR_API_PASSWORD,
    },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`ProDoctor ${route}: HTTP ${res.status} — ${text.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  try { return JSON.parse(text).payload; } catch { return null; }
}

// Envia com a data de agora e o usuário (médico); se o ProDoctor recusar (HTTP 400, nada
// gravado), tenta sem a data e, por fim, também sem o usuário — os dois são opcionais.
// Só repete após HTTP 400: repetir após falha de rede poderia duplicar o documento.
async function sendDocument(method, route, body, stamp) {
  const { usuario, ...semUsuario } = body;
  const tentativas = [{ ...body, dataInformada: stamp }, body];
  if (usuario) tentativas.push(semUsuario);
  let erro;
  for (const tentativa of tentativas) {
    try {
      return await pdCall(method, route, tentativa);
    } catch (e) {
      if (e.status !== 400) throw e;
      erro = e;
      console.warn('[prodoctor] envio recusado (HTTP 400); tentando formato mais simples', e.message);
    }
  }
  throw erro;
}

export async function POST(req) {
  const body = await req.json().catch(() => null);
  const patientId = typeof body?.patientId === 'string' ? body.patientId.trim() : '';
  const docId = typeof body?.docId === 'string' ? body.docId.trim() : '';
  const pdfBase64 = typeof body?.pdfBase64 === 'string' ? body.pdfBase64 : '';
  const isProg = body?.prescriptionType === 'prog';
  const isMedication = body?.kind === 'medication';
  // Nomes dos medicamentos, só para as anotações do documento: uma linha, tamanho limitado.
  const summary = typeof body?.summary === 'string'
    ? body.summary.replace(/\s+/g, ' ').trim().slice(0, 300)
    : '';

  // "JVBERi" = "%PDF-" em base64. A receita tem poucas dezenas de KB.
  if (!patientId || !docId || patientId.includes('/') || !pdfBase64.startsWith('JVBERi') || pdfBase64.length > 1_500_000) {
    return NextResponse.json({ saved: false, reason: 'invalid', message: 'Pedido inválido.' }, { status: 400 });
  }
  if (!process.env.PRODOCTOR_API_KEY || !process.env.PRODOCTOR_API_PASSWORD) {
    return NextResponse.json({ saved: false, reason: 'not_configured', message: 'Chaves do ProDoctor não configuradas no servidor.' });
  }

  try {
    const res = await fetch(patientUrl(patientId), { cache: 'no-store' });
    if (res.status === 404) {
      return NextResponse.json({ saved: false, reason: 'no_patient', message: 'Ficha do paciente não encontrada.' }, { status: 404 });
    }
    if (!res.ok) throw new Error(`Firestore: HTTP ${res.status}`);
    const fields = (await res.json()).fields || {};

    if (fields.documentId?.stringValue !== docId) {
      return NextResponse.json({ saved: false, reason: 'forbidden', message: 'Ficha de outro médico.' }, { status: 403 });
    }
    const codigo = toInt(fields.prodoctorCodigo);
    if (!codigo) {
      return NextResponse.json({ saved: false, reason: 'no_code', message: 'Paciente sem código do ProDoctor.' });
    }

    const now = brazilNow();
    const doc = {
      paciente: { codigo },
      tipo: 1, // 1 = documento (PDF)
      nomeDocumento: `Receita de ${isMedication ? 'medicação' : 'óculos'} - ${now.dateBR}.pdf`,
      documento: pdfBase64,
      anotacoes: isMedication
        ? `Receita de medicação${summary ? ` (${summary})` : ''}. Enviada pelo Eyenote.`
        : `Receita de óculos (lentes ${isProg ? 'progressivas' : 'monofocais'}). Enviada pelo Eyenote.`,
      localProDoctor: { codigo: LOCAL_PRODOCTOR },
    };
    const usuario = USUARIOS_PRODOCTOR[docId];
    if (usuario) doc.usuario = { codigo: usuario };

    // Receita de óculos reimpressa no mesmo dia substitui a anterior em vez de duplicar.
    // A de medicação sempre entra como documento novo: num mesmo dia pode haver mais de uma
    // (por exemplo, uma em duas vias e outra simples) e nenhuma pode sumir do prontuário.
    const previous = isMedication ? null : fields.prodoctorReceita?.mapValue?.fields;
    const previousCode = previous?.dia?.stringValue === now.day ? toInt(previous.codigoDocumento) : null;

    let codigoDocumento = null;
    let replaced = false;
    if (previousCode) {
      try {
        await sendDocument('PUT', 'ImagensDocumentos/Alterar', { ...doc, codigo: previousCode }, now.stamp);
        codigoDocumento = previousCode;
        replaced = true;
      } catch (e) {
        console.warn('[prodoctor] não foi possível substituir a receita; inserindo uma nova', e.message);
      }
    }
    if (!replaced) {
      const payload = await sendDocument('POST', 'ImagensDocumentos/Inserir', doc, now.stamp);
      codigoDocumento = toInt({ integerValue: payload?.imagemDocumento?.codigo });
    }

    // Guarda o código do documento na ficha para a próxima reimpressão substituir este.
    if (codigoDocumento && !replaced && !isMedication) {
      await fetch(patientUrl(patientId, '&updateMask.fieldPaths=prodoctorReceita'), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: {
            prodoctorReceita: {
              mapValue: { fields: { codigoDocumento: { integerValue: String(codigoDocumento) }, dia: { stringValue: now.day } } },
            },
          },
        }),
      }).catch((e) => console.warn('[prodoctor] receita salva, mas não registrei o código na ficha', e.message));
    }

    return NextResponse.json({ saved: true, replaced, codigoDocumento });
  } catch (e) {
    console.error('[prodoctor] falha ao salvar a receita no prontuário', e);
    const denied = e.status === 401 || e.status === 403;
    return NextResponse.json({
      saved: false,
      reason: denied ? 'denied' : 'error',
      message: denied
        ? 'A chave do ProDoctor não tem permissão para inserir em Imagens e Documentos.'
        : 'O ProDoctor não aceitou a receita.',
    }, { status: 502 });
  }
}
