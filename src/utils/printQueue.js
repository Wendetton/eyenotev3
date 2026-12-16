import { addDoc, collection, deleteDoc, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { buildPrescriptionPDF } from '@/utils/pdfGenerator';
import { getPrescriptionType } from '@/utils/prescription';

// Fila de impressão: cada documento é uma receita a imprimir. O agente que roda no
// computador da mesa (pasta print-agent/) escuta esta coleção e imprime na hora.
export const PRINT_JOBS_COLLECTION = 'printJobs';

// Tempo máximo esperando o agente pegar o pedido antes de avisar que ele não respondeu.
const AGENT_TIMEOUT_MS = 12000;

// O PDF vai embutido no próprio pedido (base64) para o agente não precisar baixar
// nada depois: assim que o pedido chega, ele já tem o que imprimir.
// Retorna o pedido e o PDF, que também segue para o prontuário (saveToProntuario).
export const sendPrescriptionToPrinter = async (patient, documentData, docId, options = {}) => {
  const { pdf, fileName } = buildPrescriptionPDF(patient, documentData, options);
  const pdfBase64 = pdf.output('datauristring').split(',')[1];
  const prescriptionType = getPrescriptionType(documentData);

  const jobRef = await addDoc(collection(db, PRINT_JOBS_COLLECTION), {
    status: 'pending',
    type: 'prescription',
    prescriptionType,
    fileName,
    pdfBase64,
    docId: docId || null,
    patientId: patient?.id || null,
    patientName: patient?.name || '',
    createdAt: serverTimestamp(),
  });
  return { jobRef, pdfBase64, prescriptionType };
};

// Salva a receita no prontuário do paciente no ProDoctor (rota /api/prodoctor/receita).
// Nunca lança: devolve { saved, reason?, message?, replaced? } para a tela avisar.
export const saveToProntuario = async ({ patientId, docId, pdfBase64, prescriptionType }) => {
  try {
    const res = await fetch('/api/prodoctor/receita', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ patientId, docId, pdfBase64, prescriptionType }),
    });
    const data = await res.json().catch(() => null);
    return data || { saved: false, reason: 'error', message: `Erro ${res.status} ao salvar no prontuário.` };
  } catch (e) {
    console.error('Erro ao salvar receita no prontuário:', e);
    return { saved: false, reason: 'network', message: 'Sem conexão para salvar no prontuário.' };
  }
};

// Acompanha um pedido até terminar. Se o agente não pegar o pedido a tempo, o pedido
// é apagado (para não imprimir sozinho mais tarde) e onTimeout é chamado.
// Retorna uma função para parar de acompanhar.
export const watchPrintJob = (jobRef, { onStatus, onTimeout }) => {
  let lastStatus = null;
  let stopped = false;

  const timer = setTimeout(async () => {
    if (stopped || lastStatus !== 'pending') return;
    stop();
    try { await deleteDoc(jobRef); } catch (e) { console.error('Erro ao cancelar impressão:', e); }
    onTimeout?.();
  }, AGENT_TIMEOUT_MS);

  const unsubscribe = onSnapshot(jobRef, (snap) => {
    if (!snap.exists()) return;
    const job = snap.data();
    if (job.status === lastStatus) return;
    lastStatus = job.status;
    onStatus?.(job.status, job);
  });

  function stop() {
    stopped = true;
    clearTimeout(timer);
    unsubscribe();
  }

  return stop;
};
