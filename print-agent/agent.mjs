// Agente de impressão do eyenote.
// Fica escutando a fila "printJobs" no Firestore e imprime cada receita assim que ela
// chega, sem nenhuma janela ou clique. Roda no computador (Windows) ligado à impressora.
//
//   node agent.mjs            imprime na impressora
//   node agent.mjs --dry-run  só salva os PDFs na pasta "saida" (para testar sem papel)

import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp } from 'firebase/app';
import {
  collection, connectFirestoreEmulator, deleteField, getFirestore, onSnapshot,
  query, runTransaction, serverTimestamp, updateDoc, where,
} from 'firebase/firestore';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DRY_RUN = process.argv.includes('--dry-run');
const JOBS = 'printJobs';
const LOCK_PORT = 47631; // impede dois agentes abertos no mesmo computador

const log = (...args) => console.log(new Date().toLocaleString('pt-BR'), '-', ...args);

const readJson = async (file) => {
  try { return JSON.parse(await fs.readFile(path.join(HERE, file), 'utf8')); } catch { return null; }
};

// A configuração do Firebase vem do próprio site; uma cópia fica salva para o agente
// conseguir iniciar mesmo se o site estiver fora do ar.
async function loadFirebaseConfig(config) {
  if (config.firebase?.projectId) return config.firebase;
  const cacheFile = 'firebase-config.json';
  if (config.siteUrl) {
    try {
      const url = new URL('/api/print-agent-config', config.siteUrl);
      const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const fb = await res.json();
      if (!fb.projectId) throw new Error('resposta sem projectId');
      await fs.writeFile(path.join(HERE, cacheFile), JSON.stringify(fb, null, 2));
      return fb;
    } catch (e) {
      log(`Não consegui buscar a configuração em ${config.siteUrl} (${e.message}); usando a cópia salva.`);
    }
  }
  const cached = await readJson(cacheFile);
  if (cached?.projectId) return cached;
  throw new Error('Sem configuração do Firebase. Confira o "siteUrl" no arquivo config.json.');
}

async function sendToPrinter(file, printerName) {
  if (DRY_RUN) {
    const outDir = path.join(HERE, 'saida');
    await fs.mkdir(outDir, { recursive: true });
    await fs.copyFile(file, path.join(outDir, path.basename(file)));
    return;
  }
  const { default: printer } = await import('pdf-to-printer');
  await printer.print(file, { ...(printerName ? { printer: printerName } : {}), scale: "noscale", paperSize: "A4" });
}

async function main() {
  // Trava de instância única.
  const lock = net.createServer();
  await new Promise((resolve) => {
    lock.once('error', () => process.exit(0)); // já existe um agente rodando
    lock.listen(LOCK_PORT, '127.0.0.1', resolve);
  });

  const config = (await readJson('config.json')) || {};
  const maxAgeMs = (config.maxAgeSeconds ?? 120) * 1000;
  const db = getFirestore(initializeApp(await loadFirebaseConfig(config)));
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
    connectFirestoreEmulator(db, host, Number(port));
  }

  if (!DRY_RUN) await import('pdf-to-printer'); // deixa carregado para a 1ª impressão sair rápida

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eyenote-print-'));
  const seen = new Set();
  let chain = Promise.resolve(); // imprime um de cada vez, na ordem de chegada

  const handle = async (snap) => {
    const ref = snap.ref;
    const job = snap.data();
    const label = `${job.patientName || 'paciente'} (${snap.id})`;

    // Pedido antigo (ex.: o computador estava desligado): não imprime fora de hora.
    const createdMs = job.createdAt?.toMillis?.() ?? Date.now();
    if (Date.now() - createdMs > maxAgeMs) {
      await updateDoc(ref, { status: 'expired', pdfBase64: deleteField() }).catch(() => {});
      log(`Ignorado por ser antigo: ${label}`);
      return;
    }

    // Reserva o pedido; se outro agente já pegou ou o tablet cancelou, não imprime.
    const claimed = await runTransaction(db, async (tx) => {
      const fresh = await tx.get(ref);
      if (!fresh.exists() || fresh.data().status !== 'pending') return false;
      tx.update(ref, { status: 'printing', claimedAt: serverTimestamp(), agent: os.hostname() });
      return true;
    }).catch(() => false);
    if (!claimed) return;

    const file = path.join(tmpDir, `${snap.id}.pdf`);
    try {
      if (!job.pdfBase64) throw new Error('pedido sem PDF');
      await fs.writeFile(file, Buffer.from(job.pdfBase64, 'base64'));
      await sendToPrinter(file, config.printer);
      log(`${DRY_RUN ? 'Salvo (teste)' : 'Impresso'}: ${label} em ${Date.now() - createdMs} ms`);
      await updateDoc(ref, { status: 'done', printedAt: serverTimestamp(), pdfBase64: deleteField() });
    } catch (e) {
      log(`ERRO ao imprimir ${label}: ${e.message}`);
      await updateDoc(ref, { status: 'error', error: String(e.message || e) }).catch(() => {});
    } finally {
      await fs.rm(file, { force: true }).catch(() => {});
    }
  };

  onSnapshot(
    query(collection(db, JOBS), where('status', '==', 'pending')),
    (snapshot) => {
      for (const change of snapshot.docChanges()) {
        if (change.type !== 'added' || seen.has(change.doc.id)) continue;
        seen.add(change.doc.id);
        chain = chain.then(() => handle(change.doc)).catch((e) => log('ERRO inesperado:', e.message));
      }
    },
    (err) => {
      // Sai para o iniciar.bat abrir de novo com uma conexão limpa.
      log('Conexão com o Firestore falhou:', err.message);
      process.exit(1);
    },
  );

  log(`Agente pronto${DRY_RUN ? ' (modo teste, sem imprimir)' : ''}. Impressora: ${config.printer || 'padrão do Windows'}.`);
}

main().catch((e) => { log('ERRO ao iniciar:', e.message); process.exit(1); });
