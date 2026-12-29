import { NextResponse } from 'next/server';
import { idadePorExtenso } from '@/utils/idade';

// GET /api/prodoctor/idade?patientId=…&docId=… -> { idade: '62 anos' | '' }
// O Eyenote não tem login: a rota só responde por uma ficha que existe e é do médico informado,
// e devolve só a idade. A data de nascimento não sai do servidor nem vai para o Firestore.

export const dynamic = 'force-dynamic';
export const maxDuration = 15;

const PD_BASE = process.env.PRODOCTOR_API_BASE || 'https://open-api.prodoctor.net/api/v1/';
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST
  ? `http://${process.env.FIRESTORE_EMULATOR_HOST}`
  : 'https://firestore.googleapis.com';
const ESPERA = 8000;

export async function GET(request) {
  // A idade é um complemento: qualquer falha vira "sem idade" e não atrapalha a ficha.
  const sem = (motivo) => NextResponse.json({ idade: '', motivo }, { headers: { 'Cache-Control': 'no-store' } });
  const patientId = request.nextUrl.searchParams.get('patientId') || '';
  const docId = request.nextUrl.searchParams.get('docId') || '';
  if (!/^[\w-]{1,100}$/.test(patientId) || !docId) return sem('pedido');
  if (!process.env.PRODOCTOR_API_KEY || !process.env.PRODOCTOR_API_PASSWORD) return sem('sem_chave');
  try {
    const ficha = await fetch(
      `${FIRESTORE_HOST}/v1/projects/${process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID}/databases/(default)/documents/patients/${patientId}` +
      `?key=${process.env.NEXT_PUBLIC_FIREBASE_API_KEY}&mask.fieldPaths=documentId&mask.fieldPaths=prodoctorCodigo`,
      { cache: 'no-store', signal: AbortSignal.timeout(ESPERA) },
    );
    if (!ficha.ok) return sem('ficha');
    const { fields = {} } = await ficha.json();
    if (fields.documentId?.stringValue !== docId) return sem('ficha');
    const codigo = Number(fields.prodoctorCodigo?.integerValue ?? fields.prodoctorCodigo?.stringValue);
    if (!Number.isInteger(codigo) || codigo <= 0) return sem('sem_codigo');

    const r = await fetch(`${PD_BASE}Pacientes/Detalhar/${codigo}`, {
      headers: { 'X-APIKEY': process.env.PRODOCTOR_API_KEY, 'X-APIPASSWORD': process.env.PRODOCTOR_API_PASSWORD },
      cache: 'no-store',
      signal: AbortSignal.timeout(ESPERA),
    });
    if (!r.ok) {
      console.warn(`[prodoctor] idade: HTTP ${r.status}`);
      return sem('prodoctor');
    }
    const paciente = (await r.json())?.payload?.paciente;
    const idade = idadePorExtenso(paciente?.dataNascimento) || (paciente?.idade > 1 ? `${paciente.idade} anos` : '');
    if (!idade) return sem('sem_data');
    // Reabrir a ficha no mesmo aparelho não gasta outra consulta ao ProDoctor.
    return NextResponse.json({ idade }, { headers: { 'Cache-Control': 'private, max-age=21600' } });
  } catch (e) {
    console.warn('[prodoctor] idade: falha na consulta', e.name);
    return sem('falha');
  }
}
