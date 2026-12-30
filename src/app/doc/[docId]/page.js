'use client';

import { useEffect, useState, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  doc,
  onSnapshot,
  setDoc,
  updateDoc,
  getDoc,
  collection,
  deleteDoc,
  serverTimestamp,
  query,
  where,
  getDocs
} from 'firebase/firestore';
import { ClipboardPen } from 'lucide-react';
import { db } from '@/lib/firebase';

import PatientSelector from '@/components/doctor/PatientSelector';
import ExamViewer from '@/components/doctor/ExamViewer';
import CallPatientBar from '@/components/doctor/CallPatientBar';
import EvolucaoPanel, { temRascunho } from '@/components/doctor/EvolucaoPanel';
import PatientCard from '@/components/patient/PatientCard';
import ArchivedPatients from '@/components/common/ArchivedPatients';
import PrescriptionPrintDialog from '@/components/doctor/PrescriptionPrintDialog';
import MedicationDialog from '@/components/doctor/MedicationDialog';

import {
  subscribeToDocumentPatients,
  archivePatient,
  createPatient
} from '@/utils/patientUtils';

import { generateMedicationPDF, generatePrescriptionPDF } from '@/utils/pdfGenerator';
import { sendMedicationToPrinter, sendPrescriptionToPrinter, saveToProntuario, watchPrintJob } from '@/utils/printQueue';
import { DEFAULT_CATALOG, buildMedicationEntries, normalizeCatalog } from '@/utils/medication';
import { juntarMedicacao, linhasMedicacao, textoMedicacao } from '@/utils/evolucao';
import { formatPastedRefraction } from '@/utils/refractionPaste';

/* ------------------------- util ------------------------- */
const getRandomColor = () => {
  const letters = '0123456789ABCDEF';
  let color = '#';
  for (let i = 0; i < 6; i++) color += letters[Math.floor(Math.random() * 10)];
  return color;
};

const initialEyeData = { esf: '0.00', cil: '0.00', eixo: '0' };
const initialDocumentData = {
  rightEye: { ...initialEyeData },
  leftEye: { ...initialEyeData },
  addition: { active: false, value: '+0.75' },
  annotations: ''
};

const generateOptions = (start, end, step, fixed = 2) => {
  const out = [];
  if (!step) return out;
  const s = Math.pow(10, fixed);
  for (let i = Math.round(start * s); i <= Math.round(end * s); i += Math.round(step * s)) {
    const v = i / s;
    const value = fixed ? v.toFixed(fixed) : String(v);
    const label = (v > 0 && fixed && value !== '0.00') ? `+${value}` : value;
    out.push({ value, label });
  }
  return out;
};

const esfOptions = generateOptions(-30, 30, 0.25, 2);
const cilOptions = generateOptions(-10, 0, 0.25, 2);
const eixoOptions = generateOptions(0, 180, 5, 0);
const additionOptions = generateOptions(0.75, 4, 0.25, 2);

/* ------------------------- EyeForm ------------------------- */
const EyeForm = ({ eyeLabel, eyeData, eyeKey, onFieldChange, colorClass }) => (
  <div className={`bg-white px-5 py-3 rounded-lg shadow-lg border-t-4 ${colorClass}`}>
    <h2 className="text-xl font-semibold mb-1.5 text-gray-700">{eyeLabel}</h2>
    <div className="space-y-2">
      <div>
        <label htmlFor={`${eyeKey}-esf`} className="block text-sm font-medium text-gray-700">Esférico (ESF)</label>
        <select
          id={`${eyeKey}-esf`}
          name="esf"
          value={eyeData.esf}
          onChange={(e) => onFieldChange(`${eyeKey}.esf`, e.target.value)}
          className="mt-1 block w-full pl-3 pr-10 py-3 text-base rounded-md shadow-sm text-black focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500"
        >
          {esfOptions.map(o => <option key={`${eyeKey}-esf-${o.value}`} value={o.value}>{o.label}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor={`${eyeKey}-cil`} className="block text-sm font-medium text-gray-700">Cilindro (CIL)</label>
        <select
          id={`${eyeKey}-cil`}
          name="cil"
          value={eyeData.cil}
          onChange={(e) => onFieldChange(`${eyeKey}.cil`, e.target.value)}
          className="mt-1 block w-full pl-3 pr-10 py-3 text-base rounded-md shadow-sm text-black focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500"
        >
          {cilOptions.map(o => <option key={`${eyeKey}-cil-${o.value}`} value={o.value}>{o.label}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor={`${eyeKey}-eixo`} className="block text-sm font-medium text-gray-700">Eixo</label>
        <select
          id={`${eyeKey}-eixo`}
          name="eixo"
          value={eyeData.eixo}
          onChange={(e) => onFieldChange(`${eyeKey}.eixo`, e.target.value)}
          className="mt-1 block w-full pl-3 pr-10 py-3 text-base rounded-md shadow-sm text-black focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500"
        >
          {eixoOptions.map(o => <option key={`${eyeKey}-eixo-${o.value}`} value={o.value}>{o.label}</option>)}
        </select>
      </div>
    </div>
  </div>
);

/* ------------------------- Page ------------------------- */
export default function DocumentPage() {
  const { docId } = useParams();
  const router = useRouter();

  const [documentData, setDocumentData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [copyStatus, setCopyStatus] = useState('');
  const [refractionCopyStatus, setRefractionCopyStatus] = useState('');
  const [printStatus, setPrintStatus] = useState('');
  const [prontuarioStatus, setProntuarioStatus] = useState(null); // { ok, text }
  const [showPrintDialog, setShowPrintDialog] = useState(false);
  const [medStatus, setMedStatus] = useState('');
  const [showMedDialog, setShowMedDialog] = useState(false);
  // Medicamentos à disposição na janela "Medicação"; a lista padrão vale até o médico salvar a dele.
  const [medCatalog, setMedCatalog] = useState(DEFAULT_CATALOG);
  // Evolução aberta neste aparelho. Guarda o paciente: ao trocar de ficha, a janela fecha.
  const [evolucaoDe, setEvolucaoDe] = useState(null);
  // Idade vinda do ProDoctor, com o paciente a que pertence: nunca aparece na ficha de outro.
  const [idade, setIdade] = useState({ de: null, texto: '' });
  const printWatchRef = useRef(null);
  const [activeUsers, setActiveUsers] = useState([]);

  const [userId] = useState(() => Math.random().toString(36).slice(2));
  const [userName, setUserName] = useState('');
  const [userColor, setUserColor] = useState('');
  // Perfil único: o modo Assistente foi desativado (os exames chegam pelo Painel Oftalmocenter).
  // Mantido como 'doctor' para preservar os campos selectedPatientId_doctor no Firestore.
  const userProfile = 'doctor';
  const [selectedPatient, setSelectedPatient] = useState(null);
  const idDaFicha = selectedPatient?.id || null;
  useEffect(() => {
    if (!idDaFicha) return undefined;
    let vale = true;
    fetch(`/api/prodoctor/idade?${new URLSearchParams({ patientId: idDaFicha, docId })}`)
      .then((r) => r.json())
      .then((j) => { if (vale) setIdade({ de: idDaFicha, texto: j.idade || '' }); })
      .catch(() => {}); // sem idade, a ficha funciona igual
    return () => { vale = false; };
  }, [idDaFicha, docId]);
  const [patients, setPatients] = useState([]);
  const [showArchivedPatients, setShowArchivedPatients] = useState(false);

  // --- refs estáveis ---
  const currentPatientIdRef = useRef(null);
  const currentPatientUnsubRef = useRef(null);
  const presenceRef = useRef(null);
  const presenceIntervalRef = useRef(null);
  const debounceTimeoutRef = useRef(null);
  // Anotações: true enquanto há texto digitado que ainda não foi confirmado pelo Firestore.
  // Enquanto estiver true, snapshots não sobrescrevem o que o usuário está digitando.
  const annotationsDirtyRef = useRef(false);
  const annotationsSeqRef = useRef(0);
  // Último valor de anotações recebido do Firestore para o paciente atual (para ressincronizar)
  const lastSnapAnnotationsRef = useRef(null);

  /* --------- Lista de pacientes (tempo real) --------- */
  useEffect(() => {
    if (!docId) return;
    const unsub = subscribeToDocumentPatients(docId, (list) => setPatients(list));
    return () => unsub && unsub();
  }, [docId]);

  /* --------- Identidade local --------- */
  useEffect(() => {
    let n = localStorage.getItem('collab_user_name');
    let c = localStorage.getItem('collab_user_color');
    if (!n) { n = `Usuário ${Math.floor(Math.random() * 1000)}`; localStorage.setItem('collab_user_name', n); }
    if (!c) { c = getRandomColor(); localStorage.setItem('collab_user_color', c); }
    setUserName(n); setUserColor(c);
  }, []);

  /* --------- Helper: listener do paciente --------- */
  const attachPatientListenerById = (patientId, patientName = 'Paciente Selecionado') => {
    if (currentPatientUnsubRef.current) { currentPatientUnsubRef.current(); currentPatientUnsubRef.current = null; }
    currentPatientIdRef.current = patientId || null;

    // Troca de paciente: edições pendentes de anotação pertencem ao paciente anterior
    annotationsDirtyRef.current = false;
    annotationsSeqRef.current += 1;
    lastSnapAnnotationsRef.current = null;

    if (!docId || !patientId) {
      setSelectedPatient(null);
      setDocumentData(initialDocumentData);
      return;
    }

    setSelectedPatient({ id: patientId, name: patientName });
    // Não deixa os dados do paciente anterior na tela enquanto o novo carrega
    setDocumentData(initialDocumentData);

    const patientDocRef = doc(db, 'documents', docId, 'patients', patientId);
    const unsub = onSnapshot(
      patientDocRef,
      (snap) => {
        if (snap.exists()) {
          const p = snap.data();
          const snapAnnotations = typeof p.annotations === 'string' ? p.annotations : initialDocumentData.annotations;
          lastSnapAnnotationsRef.current = snapAnnotations;
          setDocumentData((prev) => ({
            rightEye: p.rightEye || initialDocumentData.rightEye,
            leftEye:  p.leftEye  || initialDocumentData.leftEye,
            addition: p.addition || initialDocumentData.addition,
            // Se o usuário está digitando, mantém o texto local em vez do valor (mais antigo) do snapshot
            annotations: (annotationsDirtyRef.current && prev && typeof prev.annotations === 'string')
              ? prev.annotations
              : snapAnnotations
          }));
        } else {
          setDocumentData((prev) =>
            (annotationsDirtyRef.current && prev && typeof prev.annotations === 'string')
              ? { ...initialDocumentData, annotations: prev.annotations }
              : initialDocumentData
          );
        }
      },
      (err) => console.error('Erro no listener do paciente:', err)
    );
    currentPatientUnsubRef.current = unsub;
  };

  /* --------- Listener do documento raiz (seleção + presença) --------- */
  useEffect(() => {
    if (!docId || !userId || !userName || !userColor) return;

    const docRef = doc(db, 'documents', docId);
    const unsubRoot = onSnapshot(
      docRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();

          if (!currentPatientIdRef.current) {
            setDocumentData({
              rightEye: data.rightEye || initialDocumentData.rightEye,
              leftEye:  data.leftEye  || initialDocumentData.leftEye,
              addition: data.addition
                ? {
                    active: typeof data.addition.active === 'boolean' ? data.addition.active : false,
                    value: data.addition.value || initialDocumentData.addition.value
                  }
                : initialDocumentData.addition,
              annotations: typeof data.annotations === 'string' ? data.annotations : ''
            });
          }

          // seguir seleção por perfil (com compat)
          const perProfileId   = data?.[`selectedPatientId_${userProfile}`];
          const perProfileName = data?.[`selectedPatientName_${userProfile}`] || 'Paciente Selecionado';

          const legacyOk = data?.selectedByProfile ? data.selectedByProfile === userProfile : true;
          const legacyId   = legacyOk ? data?.selectedPatientId : null;
          const legacyName = legacyOk ? (data?.selectedPatientName || 'Paciente Selecionado') : 'Paciente Selecionado';

          const selId   = (perProfileId ?? legacyId) || null;
          const selName = (perProfileName ?? legacyName) || 'Paciente Selecionado';

          if (selId) {
            if (selId !== currentPatientIdRef.current) attachPatientListenerById(selId, selName);
          } else if (!selId && currentPatientIdRef.current) {
            attachPatientListenerById(null);
          }
        } else {
          setDoc(docRef, initialDocumentData).catch(e => console.error('Erro ao criar documento raiz:', e));
          setDocumentData(initialDocumentData);
        }
        setLoading(false);
      },
      (err) => { console.error('Erro no root listener:', err); setLoading(false); }
    );

    // Presença
    const presenceDoc = doc(db, 'documents', docId, 'activeUsers', userId);
    const touchPresence = async () => {
      try {
        await setDoc(presenceDoc, { name: userName, color: userColor, lastSeen: serverTimestamp() }, { merge: true });
      } catch (e) { console.error('Erro ao tocar presença:', e); }
    };
    touchPresence();
    presenceIntervalRef.current = setInterval(touchPresence, 15000);

    const usersCol = collection(db, 'documents', docId, 'activeUsers');
    const cleanInactive = async () => {
      const oneMinAgo = new Date(Date.now() - 60000);
      const q = query(usersCol, where('lastSeen', '<', oneMinAgo));
      const snap = await getDocs(q);
      snap.forEach(async (d) => { try { await deleteDoc(d.ref); } catch {} });
    };
    const cleanupTimer = setInterval(cleanInactive, 30000);

    const unsubUsers = onSnapshot(usersCol, (s) => {
      const arr = s.docs.map(d => ({ id: d.id, ...d.data() }));
      setActiveUsers(arr);
    });

    return () => {
      unsubRoot && unsubRoot();
      unsubUsers && unsubUsers();
      clearInterval(cleanupTimer);
      if (presenceIntervalRef.current) clearInterval(presenceIntervalRef.current);
      if (presenceRef.current) { deleteDoc(presenceDoc).catch(()=>{}); }
      if (currentPatientUnsubRef.current) { currentPatientUnsubRef.current(); currentPatientUnsubRef.current = null; }
      currentPatientIdRef.current = null;
    };
  }, [docId, userId, userName, userColor, userProfile]);

  /* --------- Escrita unificada (doc raiz x subdoc paciente) --------- */
  // targetPid: paciente de destino fixado no momento da edição (usado pelo debounce das anotações)
  const updateDocInFirestore = async (updates, targetPid) => {
    if (!docId) return;

    const keys = Object.keys(updates || {});
    const isPatientField = keys.some((k) =>
      k === 'rightEye' || k.startsWith('rightEye.') ||
      k === 'leftEye'  || k.startsWith('leftEye.')  ||
      k === 'addition' || k.startsWith('addition.') ||
      k === 'annotations'
    );

    const pid = targetPid !== undefined ? targetPid : currentPatientIdRef.current;

    if (isPatientField && pid) {
      const patientDocRef = doc(db, 'documents', docId, 'patients', pid);
      try {
        await updateDoc(patientDocRef, updates);
      } catch {
        try {
          await setDoc(patientDocRef, { patientId: pid, patientName: selectedPatient?.name || '', createdAt: serverTimestamp() }, { merge: true });
          await updateDoc(patientDocRef, updates);
        } catch (e) {
          console.error('Erro ao atualizar subdocumento do paciente:', e);
        }
      }
    } else {
      const rootRef = doc(db, 'documents', docId);
      try {
        await updateDoc(rootRef, updates);
      } catch (e) {
        console.error('Erro ao atualizar documento raiz:', e);
      }
    }
  };

  /* --------- Atualização local + persistência --------- */
  const updateField = (path, value) => {
    const keys = path.split('.');
    setDocumentData((prev) => {
      const next = { ...prev };
      let cur = next;
      for (let i = 0; i < keys.length - 1; i++) {
        cur[keys[i]] = { ...cur[keys[i]] };
        cur = cur[keys[i]];
      }
      cur[keys[keys.length - 1]] = value;
      return next;
    });

    if (path === 'annotations') {
      // Fixa o paciente e marca as anotações como "em edição" até o Firestore confirmar a gravação
      const pid = currentPatientIdRef.current;
      const seq = ++annotationsSeqRef.current;
      annotationsDirtyRef.current = true;
      if (debounceTimeoutRef.current) clearTimeout(debounceTimeoutRef.current);
      debounceTimeoutRef.current = setTimeout(async () => {
        await updateDocInFirestore({ [path]: value }, pid);
        if (annotationsSeqRef.current === seq) {
          annotationsDirtyRef.current = false;
          // Ressincroniza: se outro aparelho gravou enquanto este digitava, mostra o valor do banco
          const latest = lastSnapAnnotationsRef.current;
          if (typeof latest === 'string' && currentPatientIdRef.current === pid) {
            setDocumentData((prev) => (prev && prev.annotations !== latest ? { ...prev, annotations: latest } : prev));
          }
        }
      }, 400);
    } else {
      updateDocInFirestore({ [path]: value });
    }
  };

  // Colar nas anotações: se o texto colado for uma tabela de grau (copiada do prontuário),
  // entra já organizado em linhas compactas (OD / OE / Ad). Qualquer outro texto cola normalmente.
  const handleAnnotationsPaste = (e) => {
    const pasted = e.clipboardData?.getData('text/plain');
    const formatted = formatPastedRefraction(pasted);
    if (formatted === null) return; // colagem normal do navegador

    e.preventDefault();
    const el = e.target;
    const current = el.value || '';
    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    const before = current.slice(0, start);
    const after = current.slice(end);
    const prefix = before && !before.endsWith('\n') ? '\n' : '';
    const suffix = after && !after.startsWith('\n') ? '\n' : '';
    const next = before + prefix + formatted + suffix + after;
    updateField('annotations', next);

    // reposiciona o cursor logo após o texto colado
    const caret = (before + prefix + formatted).length;
    requestAnimationFrame(() => { try { el.setSelectionRange(caret, caret); } catch {} });
  };

  const handleAdditionToggle = () => {
    if (!documentData?.addition) return;
    updateField('addition.active', !documentData.addition.active);
  };

  const handleReset = async () => {
    const pid = currentPatientIdRef.current;
    // Cancela anotação ainda não gravada, para ela não voltar depois do reset
    if (debounceTimeoutRef.current) { clearTimeout(debounceTimeoutRef.current); debounceTimeoutRef.current = null; }
    annotationsDirtyRef.current = false;
    annotationsSeqRef.current += 1;
    try {
      if (pid) {
        await updateDocInFirestore({
          rightEye: initialDocumentData.rightEye,
          leftEye : initialDocumentData.leftEye,
          addition: initialDocumentData.addition,
          annotations: initialDocumentData.annotations
        });
        setDocumentData(initialDocumentData);
      } else {
        const rootRef = doc(db, 'documents', docId);
        await setDoc(rootRef, initialDocumentData, { merge: true });
        setDocumentData(initialDocumentData);
      }
    } catch (e) {
      console.error('Erro ao resetar:', e);
    }
  };

  const handleCopy = async () => {
    if (!documentData) return;
    const { rightEye, leftEye, addition } = documentData;

    // Função para garantir que valores positivos mantenham o sinal +
    const formatWithSign = (value) => {
      if (!value && value !== 0) return '0.00';
      const str = String(value).trim();
      const num = parseFloat(str);
      
      if (isNaN(num)) return '0.00';
      
      // Se for positivo, garante o sinal +
      if (num > 0) {
        return `+${num.toFixed(2)}`;
      }
      // Se for negativo, já tem o sinal
      if (num < 0) {
        return num.toFixed(2);
      }
      // Zero
      return '0.00';
    };

    // Formata ESF com sinal, CIL e Eixo mantém como estão
    const odEsf = formatWithSign(rightEye?.esf ?? '0.00');
    const odCil = rightEye?.cil ?? '0.00';
    const odEixo = rightEye?.eixo ?? '0';
    
    const oeEsf = formatWithSign(leftEye?.esf ?? '0.00');
    const oeCil = leftEye?.cil ?? '0.00';
    const oeEixo = leftEye?.eixo ?? '0';

    let addTxt = '';
    if (addition?.active && addition?.value) {
      const v = String(addition.value);
      addTxt = v.startsWith('+') ? v : `+${v}`;
    }

    const rows = [
      ['', 'ESF', 'CIL', 'Eixo'],
      ['Olho Direito', odEsf, odCil, odEixo],
      ['Olho Esquerdo', oeEsf, oeCil, oeEixo],
      [addition?.active ? 'Para perto' : '', addition?.active ? `Adição ${addTxt} (AO)` : '', '', '']
    ];

    const html = [
      '<table style="border-collapse: collapse; font-family: Arial, sans-serif; font-size: 10pt;"><tbody>',
      ...rows.map((row, i) =>
        '<tr>' + row.map((cell, j) => {
          const header = i === 0;
          const w = j === 0 ? '120px' : '80px';
          const align = j === 0 ? 'left' : 'center';
          const style = `border: 1px solid black; padding: 4px; width: ${w}; text-align: ${align}; ${header ? 'font-weight: bold; background-color: #f0f0f0;' : ''}`;
          return `<${header ? 'th' : 'td'} style="${style}">${cell}</${header ? 'th' : 'td'}>`;
        }).join('') + '</tr>'
      ),
      '</tbody></table>'
    ].join('');

    // TSV com apóstrofo para preservar sinal + no Excel
    const tsv = rows.map(r => 
      r.map(cell => {
        const str = String(cell);
        // Se começar com +, adiciona apóstrofo para forçar Excel a tratar como texto
        if (str.startsWith('+')) {
          return `'${str}`;
        }
        return str;
      }).join('\t')
    ).join('\n');

    try {
      const blobHtml = new Blob([html], { type: 'text/html' });
      const blobText = new Blob([tsv], { type: 'text/plain' });
      const item = new ClipboardItem({ 'text/html': blobHtml, 'text/plain': blobText });
      await navigator.clipboard.write([item]);
      setCopyStatus('Copiado!');
    } catch {
      try {
        await navigator.clipboard.writeText(tsv);
        setCopyStatus('Copiado como texto simples!');
      } catch {
        setCopyStatus('Falha ao copiar.');
      }
    }
    setTimeout(() => setCopyStatus(''), 3000);
  };

  const handleCopyRefraction = async () => {
    if (!documentData) return;
    const { rightEye, leftEye, addition } = documentData;

    // Função para formatar valores: substitui ponto por vírgula, MANTÉM sinal +
    const formatValue = (value) => {
      if (!value && value !== 0) return '0,00';
      const str = String(value).trim();
      const num = parseFloat(str);
      
      if (isNaN(num)) return '0,00';
      
      // Formata com 2 casas decimais
      const formatted = num.toFixed(2).replace('.', ',');
      
      // Se for positivo, adiciona o sinal +
      if (num > 0) {
        return `+${formatted}`;
      }
      
      // Se negativo ou zero, retorna como está
      return formatted;
    };

    // Formata valores (COM sinal + se positivo)
    const odEsf = formatValue(rightEye?.esf ?? '0.00');
    const odCil = formatValue(rightEye?.cil ?? '0.00');
    const odEixo = rightEye?.eixo ?? '0';
    
    const oeEsf = formatValue(leftEye?.esf ?? '0.00');
    const oeCil = formatValue(leftEye?.cil ?? '0.00');
    const oeEixo = leftEye?.eixo ?? '0';

    // Linha 1: OD
    // Linha 2: OE
    // Linha 3 (se adição ativa): AD + valor AO
    let text = `${odEsf} ${odCil} ${odEixo}\n${oeEsf} ${oeCil} ${oeEixo}`;
    
    if (addition?.active && addition?.value) {
      const addValue = String(addition.value).replace('.', ',');
      const addSign = addValue.startsWith('+') || addValue.startsWith('-') ? '' : '+ ';
      text += `\nAD ${addSign}${addValue} AO`;
    }

    try {
      await navigator.clipboard.writeText(text);
      setRefractionCopyStatus('Copiado!');
    } catch (err) {
      console.error('Erro ao copiar refração:', err);
      setRefractionCopyStatus('Falha ao copiar.');
    }
    setTimeout(() => setRefractionCopyStatus(''), 3000);
  };

  /* --------- Seleção de paciente --------- */
  const handlePatientSelect = async (patient) => {
    attachPatientListenerById(patient?.id || null, patient?.name || 'Paciente Selecionado');

    if (patient?.id) {
      try {
        await updateDocInFirestore({
          [`selectedPatientId_${userProfile}`]: patient.id,
          [`selectedPatientName_${userProfile}`]: patient.name || '',
          selectedPatientId: patient.id,
          selectedPatientName: patient.name || '',
          selectedBy: userName,
          selectedByProfile: userProfile,
          selectedAt: serverTimestamp(),
        });
      } catch (e) {
        console.error('Erro ao publicar seleção de paciente:', e);
      }
    }
  };

  const handleBackToPatients = async () => {
    attachPatientListenerById(null);
    try {
      await updateDocInFirestore({
        [`selectedPatientId_${userProfile}`]: null,
        [`selectedPatientName_${userProfile}`]: null,
        selectedPatientId: null,
        selectedPatientName: null,
        selectedBy: null,
        selectedByProfile: null,
        selectedAt: serverTimestamp(),
      });
    } catch (e) {
      console.error('Erro ao limpar seleção de paciente:', e);
    }
  };

  const handleArchivePatient = async (patientId) => {
    try {
      await archivePatient(patientId);
      if (currentPatientIdRef.current === patientId) {
        await handleBackToPatients();
      }
    } catch (e) {
      console.error('Erro ao arquivar paciente:', e);
      alert('Erro ao arquivar paciente');
    }
  };

  const handleQuickCare = async () => {
    try {
      const n = Math.floor(Math.random() * 100000);
      const name = `Paciente #${n}`;
      const p = {
        id: `quick_${Date.now()}_${n}`,
        name,
        status: 'active',
        createdAt: new Date(),
        documentId: docId,
        isQuickCare: true,
        exams: { ar: null, tonometry: null }
      };
      try { await createPatient(p.name, docId, p.exams, p.id); } catch (e) { console.error('Erro ao salvar paciente rápido:', e); }
      await handlePatientSelect(p);
    } catch (e) {
      console.error('Erro ao iniciar atendimento rápido:', e);
      alert('Erro ao iniciar atendimento rápido');
    }
  };

  // Baixa o PDF no próprio aparelho (reserva, caso a impressão automática não esteja disponível).
  const handleGeneratePrescription = (options) => {
    setShowPrintDialog(false);
    try {
      if (!selectedPatient) return alert('Nenhum paciente selecionado');
      generatePrescriptionPDF(selectedPatient, documentData, options);
    } catch (e) {
      console.error('Erro ao gerar receita:', e);
      alert('Erro ao gerar receita. Tente novamente.');
    }
  };

  const openPrintDialog = () => {
    if (!selectedPatient) return alert('Nenhum paciente selecionado');
    setShowPrintDialog(true);
  };

  // Envia um PDF para a fila de impressão (o agente no computador da mesa imprime sozinho) e,
  // em paralelo, salva no prontuário. `send` cria o pedido; `setStatus` é o rótulo do botão.
  const printAndSave = async (send, setStatus) => {
    if (!selectedPatient) return alert('Nenhum paciente selecionado');
    if (printWatchRef.current) return; // já há uma impressão em andamento
    const finish = (label) => {
      if (printWatchRef.current) { printWatchRef.current(); printWatchRef.current = null; }
      setStatus(label);
      setTimeout(() => setStatus(''), 4000);
    };
    try {
      setStatus('Enviando...');
      printWatchRef.current = () => {};
      const patientId = selectedPatient.id;
      const { jobRef, ...document } = await send(selectedPatient);

      // Em paralelo, salva a receita no prontuário do ProDoctor. A impressão não espera por isso.
      setProntuarioStatus({ ok: true, text: 'Prontuário: salvando...' });
      saveToProntuario({ patientId, docId, ...document }).then((r) => {
        setProntuarioStatus(
          r.saved
            ? { ok: true, text: r.replaced ? 'Prontuário: receita substituída ✓' : 'Prontuário: receita salva ✓' }
            : { ok: false, text: `Não salvo no prontuário: ${r.message || 'erro desconhecido'}` }
        );
        setTimeout(() => setProntuarioStatus(null), r.saved ? 6000 : 15000);
      });
      printWatchRef.current = watchPrintJob(jobRef, {
        onStatus: (status, job) => {
          if (status === 'pending') setStatus('Aguardando impressora...');
          else if (status === 'printing') setStatus('Imprimindo...');
          else if (status === 'done') finish('Impresso ✓');
          else if (status === 'error') {
            finish('Erro na impressão');
            alert(`A impressora retornou um erro: ${job?.error || 'erro desconhecido'}`);
          }
        },
        onTimeout: () => {
          finish('Sem resposta');
          alert('O computador da mesa não respondeu. Verifique se ele está ligado e com o agente de impressão aberto. A receita não será impressa depois; envie novamente ou use "Baixar PDF" na janela de impressão.');
        },
      });
    } catch (e) {
      console.error('Erro ao enviar receita para impressão:', e);
      finish('Erro ao enviar');
      alert('Erro ao enviar a receita para impressão. Tente novamente.');
    }
  };

  const handlePrintPrescription = (options) => {
    setShowPrintDialog(false);
    return printAndSave((patient) => sendPrescriptionToPrinter(patient, documentData, docId, options), setPrintStatus);
  };

  /* ------------------------- Receita de medicação ------------------------- */
  // Lista de medicamentos do médico, compartilhada entre os aparelhos.
  useEffect(() => {
    if (!docId) return;
    return onSnapshot(
      doc(db, 'medicationCatalogs', docId),
      (snap) => setMedCatalog(snap.exists() ? normalizeCatalog(snap.data().items) : DEFAULT_CATALOG),
      (e) => console.error('Erro ao carregar a lista de medicamentos:', e),
    );
  }, [docId]);

  const saveMedCatalog = (items) =>
    setDoc(doc(db, 'medicationCatalogs', docId), { items, updatedAt: serverTimestamp() });

  const openMedDialog = () => {
    if (!selectedPatient) return alert('Nenhum paciente selecionado');
    setShowMedDialog(true);
  };

  // Medicação já prescrita em cada consulta, para a conduta da evolução. Como a evolução,
  // fica só nesta aba (sessionStorage) e nunca vai para o banco.
  const [medPrescrita, setMedPrescrita] = useState({}); // { [patientId]: [{ nome, linha }] }
  const lerMedPrescrita = (patientId) => {
    if (medPrescrita[patientId]) return medPrescrita[patientId];
    try {
      const salvo = JSON.parse(sessionStorage.getItem(`medicacao:${docId}:${patientId}`));
      return Array.isArray(salvo) ? salvo : [];
    } catch { return []; }
  };
  const registrarMedicacao = ({ items, note }) => {
    const patientId = selectedPatient?.id;
    if (!patientId) return;
    const linhas = juntarMedicacao(lerMedPrescrita(patientId), linhasMedicacao(buildMedicationEntries(items), note));
    try { sessionStorage.setItem(`medicacao:${docId}:${patientId}`, JSON.stringify(linhas)); } catch { /* sem armazenamento: vale até recarregar */ }
    setMedPrescrita((m) => ({ ...m, [patientId]: linhas }));
  };

  const handlePrintMedication = ({ items, note, copies }) => {
    setShowMedDialog(false);
    registrarMedicacao({ items, note });
    return printAndSave((patient) => sendMedicationToPrinter(patient, docId, items, { note, copies }), setMedStatus);
  };

  const handleDownloadMedication = ({ items, note, copies }) => {
    setShowMedDialog(false);
    try {
      generateMedicationPDF(selectedPatient, items, { note, copies });
      registrarMedicacao({ items, note });
    } catch (e) {
      console.error('Erro ao gerar receita de medicação:', e);
      alert('Erro ao gerar a receita. Tente novamente.');
    }
  };

  useEffect(() => () => { if (printWatchRef.current) printWatchRef.current(); }, []);

  const renderArchivedModal = () =>
    showArchivedPatients ? <ArchivedPatients documentId={docId} onClose={() => setShowArchivedPatients(false)} /> : null;

  /* ------------------------- Render ------------------------- */
  if (loading || !documentData) {
    return (
      <>
        <div className="flex justify-center items-center h-screen bg-gradient-to-br from-blue-50 to-indigo-100">
          <div className="text-center">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
            <p className="text-gray-600">Carregando documento...</p>
          </div>
        </div>
        {renderArchivedModal()}
      </>
    );
  }

  if (!docId) {
    return (
      <>
        <div className="flex justify-center items-center h-screen bg-gradient-to-br from-blue-50 to-indigo-100">
          <div className="text-center">
            <p className="text-red-600 text-lg">ID do documento não fornecido.</p>
            <button onClick={() => router.push('/')} className="mt-4 px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700">
              Voltar ao Início
            </button>
          </div>
        </div>
        {renderArchivedModal()}
      </>
    );
  }

  /* ----------------- MÉDICO ----------------- */
  if (userProfile === 'doctor') {
    if (!selectedPatient) {
      return (
        <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100">
          <div className="container mx-auto p-4">
            <div className="flex items-center justify-between mb-6">
              <button onClick={() => router.push('/')} className="flex items-center text-gray-600 hover:text-gray-800">
                <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
                </svg>
                Início
              </button>
              <div className="text-center">
                <h1 className="text-3xl font-bold text-gray-800">Médico</h1>
                <p className="text-gray-600">Documento: {docId}</p>
                <p className="text-sm text-gray-500">Usuário: <span style={{ color: userColor, fontWeight: 'bold' }}>{userName}</span></p>
              </div>

              {/* Botões */}
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setShowArchivedPatients(true)}
                  className="bg-yellow-600 hover:bg-yellow-700 text-white px-3 py-2 rounded-md text-sm font-medium"
                >
                  Ver Arquivados
                </button>
                <button
                  onClick={handleQuickCare}
                  className="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-md text-sm font-medium flex items-center"
                >
                  <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                  Atendimento Rápido
                </button>
              </div>
            </div>

            <PatientSelector
              documentId={docId}
              selectedPatient={selectedPatient}
              onPatientSelect={handlePatientSelect}
              onArchive={handleArchivePatient}
            />
          </div>
          {renderArchivedModal()}
        </div>
      );
    }

    const rotuloEvolucao = evolucaoDe === selectedPatient.id
      ? 'Fechar evolução'
      : temRascunho(docId, selectedPatient.id) ? 'Continuar evolução' : 'Evolução';

    // Interface integrada: Receita + Exames
    return (
      <div className="container mx-auto p-4 flex flex-col min-h-screen bg-gray-100">
        <header className="mb-4">
          <div className="flex flex-wrap md:flex-nowrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={handleBackToPatients}
                className="shrink-0 w-11 h-11 -ml-2 flex items-center justify-center text-gray-500 hover:text-gray-700 transition-colors"
                title="Voltar para lista de pacientes"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
                </svg>
              </button>
              <div className="min-w-0">
                <h1 className="text-xl font-bold leading-tight text-gray-800">
                  {selectedPatient.name}
                  {idade.de === selectedPatient.id && idade.texto && (
                    <span className="ml-2 font-medium text-gray-600 whitespace-nowrap">{idade.texto}</span>
                  )}
                </h1>
                <p className="text-xs text-gray-600 truncate">
                  EyeNote
                  {selectedPatient.isQuickCare && (
                    <span className="ml-2 px-2 py-0.5 bg-green-100 text-green-800 rounded-full">
                      Atendimento Rápido
                    </span>
                  )} | Editando como: <span style={{ color: userColor, fontWeight: 'bold' }}>{userName}</span> | Documento: {docId}
                </p>
              </div>
            </div>

            {/* lado direito do cabeçalho: Chamador */}
            <div className="flex shrink-0 items-end gap-2">
              <button
                type="button"
                onClick={() => setEvolucaoDe(evolucaoDe === selectedPatient.id ? null : selectedPatient.id)}
                aria-expanded={evolucaoDe === selectedPatient.id}
                aria-label={rotuloEvolucao}
                title={rotuloEvolucao}
                className={`relative shrink-0 w-11 h-11 flex items-center justify-center rounded-md border border-blue-600 shadow-sm ${evolucaoDe === selectedPatient.id ? 'bg-blue-600 text-white hover:bg-blue-700' : 'bg-white text-blue-600 hover:bg-blue-50'}`}
              >
                <ClipboardPen className="w-6 h-6" aria-hidden="true" />
                {rotuloEvolucao === 'Continuar evolução' && (
                  <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-amber-500 ring-2 ring-white" aria-hidden="true" />
                )}
              </button>
              <CallPatientBar patient={selectedPatient} compact />
            </div>
          </div>
        </header>

        <div className="flex flex-grow flex-col lg:flex-row gap-4">
          <main className="relative flex-grow lg:w-[62%]">
            {evolucaoDe === selectedPatient.id && (
              <EvolucaoPanel
                key={selectedPatient.id}
                docId={docId}
                patient={selectedPatient}
                documentData={documentData}
                medicacao={textoMedicacao(lerMedPrescrita(selectedPatient.id))}
                onClose={() => setEvolucaoDe(null)}
              />
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <EyeForm
                eyeLabel="Olho Direito (OD)"
                eyeData={documentData.rightEye}
                eyeKey="rightEye"
                onFieldChange={updateField}
                colorClass="border-blue-500"
              />
              <EyeForm
                eyeLabel="Olho Esquerdo (OE)"
                eyeData={documentData.leftEye}
                eyeKey="leftEye"
                onFieldChange={updateField}
                colorClass="border-green-500"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
              {/* Adição */}
              <div className="bg-white px-5 py-3 rounded-lg shadow-lg border-t-4 border-purple-500">
                <h2 className="text-xl font-semibold mb-1.5 text-gray-700">Adição</h2>
                <div className="flex items-center mb-2">
                  <label htmlFor="addition-toggle" className="flex items-center cursor-pointer">
                    <div className="relative">
                      <input
                        type="checkbox"
                        id="addition-toggle"
                        className="sr-only"
                        checked={documentData.addition?.active || false}
                        onChange={handleAdditionToggle}
                      />
                      <div className={`block w-14 h-8 rounded-full ${documentData.addition?.active ? 'bg-purple-600' : 'bg-gray-300'}`}></div>
                      <div className={`dot absolute left-1 top-1 bg-white w-6 h-6 rounded-full transition-transform ${documentData.addition?.active ? 'translate-x-6' : ''}`}></div>
                    </div>
                    <div className="ml-3 text-gray-700 font-medium">Ativar Adição</div>
                  </label>
                </div>
                {documentData.addition?.active && (
                  <div>
                    <label htmlFor="addition-value" className="block text-sm font-medium text-gray-700 mb-1">Valor da Adição</label>
                    <select
                      id="addition-value"
                      value={documentData.addition.value}
                      onChange={(e) => updateField('addition.value', e.target.value)}
                      className="mt-1 block w-full pl-3 pr-10 py-2 text-base border-gray-300 focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm rounded-md shadow-sm text-black"
                    >
                      {additionOptions.map(option => (
                        <option key={`addition-${option.value}`} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Anotações */}
              <div className="bg-white px-5 py-3 rounded-lg shadow-lg border-t-4 border-gray-500">
                <h2 className="text-xl font-semibold mb-1.5 text-gray-700">Anotações</h2>
                <textarea
                  value={documentData.annotations || ''}
                  onChange={(e) => updateField('annotations', e.target.value)}
                  onPaste={handleAnnotationsPaste}
                  placeholder="Digite suas anotações aqui..."
                  className="block w-full h-24 p-3 border border-gray-300 rounded-md shadow-sm focus:ring-indigo-500 focus:border-indigo-500 text-sm text-black resize-none tabular-nums"
                />
              </div>
            </div>

            <div aria-label="Controles" role="group" className="mt-4 bg-white px-5 py-3 rounded-lg shadow-lg border-t-4 border-gray-500">
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={handleReset}
                  className="px-4 min-h-[44px] bg-red-500 hover:bg-red-600 text-white font-semibold rounded-md shadow-sm"
                >
                  Resetar Valores
                </button>
                <button
                  onClick={handleCopy}
                  className="px-4 min-h-[44px] bg-blue-500 hover:bg-blue-600 text-white font-semibold rounded-md shadow-sm"
                >
                  {copyStatus || 'Copiar para Tabela'}
                </button>
                <button
                  onClick={handleCopyRefraction}
                  className="px-4 min-h-[44px] bg-amber-500 hover:bg-amber-600 text-white font-semibold rounded-md shadow-sm"
                >
                  {refractionCopyStatus || 'Copiar Refração'}
                </button>
                <button
                  onClick={() => handleArchivePatient(selectedPatient.id)}
                  className="px-4 min-h-[44px] bg-yellow-600 hover:bg-yellow-700 text-white font-semibold rounded-md shadow-sm"
                >
                  Arquivar Paciente
                </button>
                <button
                  onClick={openPrintDialog}
                  disabled={!!printStatus || !!medStatus}
                  className="px-4 min-h-[44px] bg-green-600 hover:bg-green-700 disabled:opacity-80 text-white font-semibold rounded-md shadow-sm"
                >
                  {printStatus || 'Imprimir Receita'}
                </button>
                <button
                  onClick={openMedDialog}
                  disabled={!!printStatus || !!medStatus}
                  className="px-4 min-h-[44px] bg-teal-600 hover:bg-teal-700 disabled:opacity-80 text-white font-semibold rounded-md shadow-sm"
                >
                  {medStatus || 'Medicação'}
                </button>
              </div>
            </div>

            {prontuarioStatus && (
              <p className={`mt-2 text-sm font-medium ${prontuarioStatus.ok ? 'text-green-700' : 'text-red-600'}`} role="status">
                {prontuarioStatus.text}
              </p>
            )}

            {showPrintDialog && selectedPatient && (
              <PrescriptionPrintDialog
                patient={selectedPatient}
                documentData={documentData}
                onPrint={handlePrintPrescription}
                onDownload={handleGeneratePrescription}
                onClose={() => setShowPrintDialog(false)}
              />
            )}

            {showMedDialog && selectedPatient && (
              <MedicationDialog
                patient={selectedPatient}
                catalog={medCatalog}
                onSaveCatalog={saveMedCatalog}
                onPrint={handlePrintMedication}
                onDownload={handleDownloadMedication}
                onClose={() => setShowMedDialog(false)}
              />
            )}

            {/* Usuários Ativos */}
            <div className="mt-6 bg-white p-6 rounded-lg shadow-lg border-t-4 border-indigo-500">
              <h2 className="text-xl font-semibold mb-4 text-gray-700">Usuários Ativos ({activeUsers.length})</h2>
              <div className="flex flex-wrap gap-3">
                {activeUsers.map(user => (
                  <div
                    key={user.id}
                    className="flex items-center bg-gray-50 hover:bg-gray-100 rounded-full px-4 py-2 transition-colors duration-200 border border-gray-200"
                  >
                    <span
                      className="w-3 h-3 rounded-full mr-3 border border-white shadow-sm"
                      style={{ backgroundColor: user.color || '#6B7280' }}
                    ></span>
                    <span
                      className="text-sm font-medium"
                      style={{ color: user.color || '#374151' }}
                    >
                      {user.name}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </main>

          {/* Sidebar - Exames do Paciente */}
          <aside className="w-full lg:w-[38%] bg-white rounded-lg shadow-md lg:sticky lg:top-6 self-start">
            {/* key: recria o visualizador a cada paciente, sem reaproveitar imagens do anterior */}
            <ExamViewer key={selectedPatient.id} patient={selectedPatient} />
          </aside>
        </div>

        <footer className="mt-8 text-center text-sm text-gray-500 py-4 border-t border-gray-200">
          As alterações são salvas automaticamente.
        </footer>

      </div>
    );
  }

  return null;
}
