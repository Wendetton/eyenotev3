'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  PRESCRIPTION_TYPES, buildRefractionRows, buildSpecLines, defaultPrescriptionOptions,
  formatAddition, getPrescriptionType,
} from '@/utils/prescription';

// Sugestões de lente digitadas à mão ficam guardadas neste aparelho para reuso com um toque.
const RECENT_KEY = (type) => `eyenote.receita.lentes.${type}`;
const MAX_RECENT = 6;

const loadRecent = (type) => {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY(type)) || '[]');
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
  } catch { return []; }
};

const saveRecent = (type, lens) => {
  try {
    const list = [lens, ...loadRecent(type).filter((x) => x !== lens)].slice(0, MAX_RECENT);
    localStorage.setItem(RECENT_KEY(type), JSON.stringify(list));
  } catch { /* sem armazenamento local: só não lembra */ }
};

const Toggle = ({ on, onClick, children, tone = 'blue' }) => {
  const active = tone === 'amber' ? 'bg-amber-500 border-amber-500 text-white' : 'bg-blue-600 border-blue-600 text-white';
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`px-4 py-3 rounded-lg border-2 font-semibold text-left transition-colors ${on ? active : 'bg-white border-gray-300 text-gray-500'}`}
    >
      <span className="mr-2">{on ? '✓' : '○'}</span>{children}
    </button>
  );
};

const Chip = ({ selected, onClick, children }) => (
  <button
    type="button"
    onClick={onClick}
    className={`px-3 py-2 rounded-full border text-sm font-medium ${selected ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'}`}
  >
    {children}
  </button>
);

/**
 * Janela aberta ao tocar em "Imprimir Receita": já vem com o padrão mais usado, então o
 * caminho comum é só confirmar. As variações se resolvem com um ou dois toques.
 */
export default function PrescriptionPrintDialog({ patient, documentData, onPrint, onDownload, onClose }) {
  const type = getPrescriptionType(documentData);
  const spec = PRESCRIPTION_TYPES[type];
  const [options, setOptions] = useState(() => defaultPrescriptionOptions(type));
  const [recent, setRecent] = useState([]);

  useEffect(() => { setRecent(loadRecent(type)); }, [type]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const set = (patch) => setOptions((o) => ({ ...o, ...patch }));
  const lines = useMemo(() => buildSpecLines(type, options), [type, options]);
  const rows = useMemo(() => buildRefractionRows(documentData), [documentData]);

  // Óculos de segurança normalmente dispensa os opcionais; dá para religar com um toque.
  const toggleSafety = () =>
    set(options.safety ? { safety: false, blueFilter: true, photo: true } : { safety: true, blueFilter: false, photo: false });

  const finish = (action) => {
    const lens = options.lens.trim();
    if (!options.safety && lens && lens !== spec.defaultLens) saveRecent(type, lens);
    action(options);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Imprimir receita"
        className="bg-white rounded-xl shadow-2xl w-full max-w-2xl max-h-[95vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 pt-4 pb-3 border-b">
          <p className="text-sm text-gray-500">{patient?.name}</p>
          <h2 className="text-lg font-bold text-gray-900">{spec.title}</h2>
          <p className="text-xs text-gray-500 mt-1">
            {type === 'prog'
              ? 'Adição marcada: lentes progressivas.'
              : 'Sem adição: lentes monofocais. Para progressivas, marque a adição antes de imprimir.'}
          </p>
        </div>

        <div className="px-5 py-4 space-y-4">
          <div className="text-sm text-gray-700 bg-gray-50 rounded-lg px-3 py-2 font-mono">
            {rows.map((r) => <div key={r[0]}>{r[0] === 'Olho Direito' ? 'OD' : 'OE'}: {r[1]} / {r[2]}{r[3] ? ` / ${r[3]}` : ''}</div>)}
            {type === 'prog' && <div>{formatAddition(documentData).replace(/\s+/g, ' ')}</div>}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Toggle on={options.blueFilter} onClick={() => set({ blueFilter: !options.blueFilter })}>Filtro azul</Toggle>
            <Toggle on={options.photo} onClick={() => set({ photo: !options.photo })}>Fotossensível</Toggle>
            <Toggle on={options.highIndex} onClick={() => set({ highIndex: !options.highIndex })}>Alto índice</Toggle>
            <Toggle on={options.safety} onClick={toggleSafety} tone="amber">Óculos de segurança</Toggle>
          </div>

          {!options.safety && (
            <div>
              <label htmlFor="rx-lens" className="block text-sm font-semibold text-gray-700 mb-1">Sugestão de lente</label>
              <div className="flex flex-wrap gap-2 mb-2">
                <Chip selected={options.lens === spec.defaultLens} onClick={() => set({ lens: spec.defaultLens })}>Padrão</Chip>
                {recent.map((lens) => (
                  <Chip key={lens} selected={options.lens === lens} onClick={() => set({ lens })}>{lens}</Chip>
                ))}
                <Chip selected={!options.lens.trim()} onClick={() => set({ lens: '' })}>Sem sugestão</Chip>
              </div>
              <input
                id="rx-lens"
                type="text"
                value={options.lens}
                onChange={(e) => set({ lens: e.target.value })}
                placeholder="Escreva outra lente, ex.: Lentes ZEISS SmartLife"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-gray-900"
              />
            </div>
          )}

          <div>
            <label htmlFor="rx-note" className="block text-sm font-semibold text-gray-700 mb-1">Observação (opcional)</label>
            <input
              id="rx-note"
              type="text"
              value={options.note}
              onChange={(e) => set({ note: e.target.value })}
              placeholder="Linha extra na receita"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-gray-900"
            />
          </div>

          <div className="border rounded-lg px-4 py-3">
            <p className="text-xs font-semibold text-gray-500 uppercase mb-2">Vai sair na receita</p>
            {lines.map((line, i) => <p key={i} className="text-gray-900 leading-7">{line}</p>)}
          </div>
        </div>

        <div className="px-5 py-3 border-t flex items-center gap-2 sticky bottom-0 bg-white rounded-b-xl">
          <button type="button" onClick={onClose} className="px-4 py-3 rounded-lg border border-gray-300 text-gray-700 font-semibold">Cancelar</button>
          <button type="button" onClick={() => finish(onDownload)} className="px-4 py-3 rounded-lg border border-green-600 text-green-700 font-semibold">Baixar PDF</button>
          <button type="button" onClick={() => finish(onPrint)} autoFocus className="flex-1 px-6 py-3 rounded-lg bg-green-600 hover:bg-green-700 text-white font-bold text-lg">Imprimir</button>
        </div>
      </div>
    </div>
  );
}
