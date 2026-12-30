'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  DAY_CHOICES, EYES, FORMS, FREQUENCIES, MAX_ITEMS, MED_TITLE,
  autoInstruction, buildInstruction, frequencyLabel, needsTwoCopies, normalizeCatalog,
  normalizeItem, toSelection,
} from '@/utils/medication';

const FORM_ORDER = ['colirio', 'pomada', 'outro'];
const DURATION_LABELS = { continuo: 'Contínuo', irritacao: 'Se irritar', livre: 'Sem prazo' };
const EYE_PICK = { OD: '!bg-emerald-600 !border-emerald-600', OE: '!bg-violet-600 !border-violet-600', AO: '!bg-gray-800 !border-gray-800' };

// Botão de escolha: alvo de toque confortável no iPad sem gastar altura.
const Pick = ({ on, onClick, children, className = '', title }) => (
  <button
    type="button"
    title={title}
    onClick={onClick}
    aria-pressed={on}
    className={`h-9 min-w-[42px] px-2 rounded-md border text-sm font-semibold whitespace-nowrap transition-colors ${
      on ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-gray-300 text-gray-700 active:bg-gray-100'
    } ${className}`}
  >
    {children}
  </button>
);

const RowLabel = ({ children }) => (
  <span className="w-12 shrink-0 text-xs font-semibold text-gray-500 uppercase">{children}</span>
);

/**
 * Olho, intervalo e duração de um colírio ou pomada. Usado no item da receita e também no
 * cadastro, para definir o modo de uso que já vem pronto ao tocar no medicamento.
 */
function UseControls({ value, onChange }) {
  const customDays = value.duration === 'dias' && !DAY_CHOICES.includes(value.days);
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1 flex-wrap">
        {Object.keys(EYES).map((eye) => (
          <Pick key={eye} on={value.eye === eye} onClick={() => onChange({ eye })} title={EYES[eye]} className={value.eye === eye ? EYE_PICK[eye] : ''}>{eye}</Pick>
        ))}
        <span className="w-px h-6 bg-gray-200 mx-1" aria-hidden="true" />
        {FREQUENCIES.map((freq) => (
          <Pick key={freq} on={value.freq === freq} onClick={() => onChange({ freq })}>{frequencyLabel(freq)}</Pick>
        ))}
      </div>
      <div className="flex items-center gap-1 flex-wrap">
        {DAY_CHOICES.map((days) => (
          <Pick
            key={days}
            on={value.duration === 'dias' && value.days === days}
            onClick={() => onChange({ duration: 'dias', days })}
          >
            {days}d
          </Pick>
        ))}
        <label
          className={`h-9 flex items-center gap-1 px-2 rounded-md border text-sm font-semibold ${
            customDays ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-gray-300 text-gray-500'
          }`}
        >
          <input
            type="number"
            inputMode="numeric"
            min="1"
            max="365"
            aria-label="Outro número de dias"
            placeholder="outro"
            value={customDays ? value.days : ''}
            onChange={(e) => {
              const days = Math.round(Number(e.target.value));
              if (days >= 1 && days <= 365) onChange({ duration: 'dias', days });
            }}
            className={`w-12 bg-transparent text-center outline-none placeholder:font-normal ${
              customDays ? 'placeholder:text-blue-200' : 'text-gray-900 placeholder:text-gray-400'
            }`}
          />
          d
        </label>
        <span className="w-px h-6 bg-gray-200 mx-1" aria-hidden="true" />
        {Object.entries(DURATION_LABELS).map(([duration, label]) => (
          <Pick key={duration} on={value.duration === duration} onClick={() => onChange({ duration })}>{label}</Pick>
        ))}
      </div>
    </div>
  );
}

// Um item da receita. Só o item aberto mostra as escolhas; os demais ficam em uma linha com
// o texto que vai para o papel, para a receita inteira caber na tela sem rolar.
function SelectedItem({ index, item, open, onOpen, onChange, onRemove }) {
  // Mexer nas escolhas volta para o texto automático; escrever na linha vale como texto manual.
  const changeUse = (patch) => onChange({ ...patch, customText: null });
  const free = item.form === 'outro';
  const edited = !free && typeof item.customText === 'string';
  const number = (
    <span className="w-6 h-6 shrink-0 rounded-full bg-gray-800 text-white text-xs font-bold flex items-center justify-center">{index + 1}</span>
  );
  const twoCopies = item.twoCopies && (
    <span className="shrink-0 text-xs font-bold text-amber-700 bg-amber-100 rounded px-1.5 py-0.5">2 vias</span>
  );
  const removeButton = (
    <button
      type="button"
      onClick={onRemove}
      aria-label={`Remover ${item.name || 'item'}`}
      className="shrink-0 w-9 h-9 rounded-md text-gray-500 hover:bg-red-50 hover:text-red-600 text-xl leading-none"
    >
      ×
    </button>
  );

  if (!open) {
    return (
      <div className="flex items-center gap-2 border border-gray-200 rounded-lg pl-3 pr-1 bg-white shadow-sm">
        <button type="button" onClick={onOpen} className="flex-1 min-w-0 flex items-center gap-2 py-1.5 text-left min-h-[44px]">
          {number}
          <span className="min-w-0">
            <span className="block font-bold text-gray-900 leading-tight truncate">{item.name || 'Sem nome'}</span>
            <span className="block text-sm text-gray-600 leading-tight">{buildInstruction(item) || 'Sem modo de uso'}</span>
          </span>
        </button>
        {twoCopies}
        {removeButton}
      </div>
    );
  }

  return (
    <div className="border-2 border-blue-500 rounded-lg px-3 py-2 bg-white shadow">
      <div className="flex items-center gap-2 mb-1">
        {number}
        {item.adhoc ? (
          <input
            type="text"
            autoFocus
            value={item.name}
            onChange={(e) => onChange({ name: e.target.value })}
            placeholder="Nome do medicamento"
            aria-label="Nome do medicamento"
            className="flex-1 min-w-0 h-9 border border-gray-300 rounded-md px-2 font-bold text-gray-900"
          />
        ) : (
          <span className="flex-1 min-w-0 truncate font-bold text-gray-900">{item.name}</span>
        )}
        {item.adhoc && (
          <div className="flex shrink-0 rounded-md border border-gray-300 overflow-hidden text-xs font-semibold">
            {FORM_ORDER.map((form) => (
              <button
                key={form}
                type="button"
                aria-pressed={item.form === form}
                onClick={() => changeUse({ form })}
                className={`px-2 h-8 ${item.form === form ? 'bg-gray-800 text-white' : 'bg-white text-gray-600'}`}
              >
                {FORMS[form].label}
              </button>
            ))}
          </div>
        )}
        {twoCopies}
        {removeButton}
      </div>

      {!free && (
        // Com texto escrito à mão as escolhas ficam apagadas: tocar em uma delas volta ao automático.
        <div className={edited ? 'opacity-50' : ''}><UseControls value={item} onChange={changeUse} /></div>
      )}

      <div className="flex items-center gap-1 mt-1">
        <input
          type="text"
          value={free ? item.text : (edited ? item.customText : autoInstruction(item))}
          onChange={(e) => onChange(free ? { text: e.target.value } : { customText: e.target.value })}
          placeholder={free ? 'Orientação, ex.: Fazer a higienização dos cílios diariamente.' : 'Modo de uso'}
          aria-label={`Modo de uso de ${item.name || 'item'}`}
          className={`flex-1 min-w-0 h-9 rounded-md px-2 text-sm text-gray-900 border ${
            edited ? 'border-amber-400 bg-amber-50' : 'border-gray-200 bg-gray-50'
          }`}
        />
        {edited && (
          <button
            type="button"
            onClick={() => onChange({ customText: null })}
            className="shrink-0 h-9 px-2 rounded-md border border-amber-400 text-amber-700 text-xs font-semibold"
          >
            Voltar ao automático
          </button>
        )}
      </div>
    </div>
  );
}

// Cadastro dos medicamentos que ficam à disposição na janela. Só grava ao tocar em "Salvar lista".
function CatalogEditor({ catalog, onSave, onBack }) {
  const [draft, setDraft] = useState(() => normalizeCatalog(catalog));
  const [currentId, setCurrentId] = useState(() => catalog[0]?.id || null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const current = draft.find((m) => m.id === currentId) || null;

  const patch = (changes) => setDraft((d) => d.map((m) => (m.id === currentId ? { ...m, ...changes } : m)));
  const add = () => {
    const fresh = { ...normalizeItem({}), name: '' };
    setDraft((d) => [...d, fresh]);
    setCurrentId(fresh.id);
  };
  const remove = () => {
    const i = draft.findIndex((m) => m.id === currentId);
    const next = draft.filter((m) => m.id !== currentId);
    setDraft(next);
    setCurrentId(next[Math.min(i, next.length - 1)]?.id || null);
  };
  const move = (step) => setDraft((d) => {
    const i = d.findIndex((m) => m.id === currentId);
    const j = i + step;
    if (i < 0 || j < 0 || j >= d.length) return d;
    const next = [...d];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await onSave(normalizeCatalog(draft));
      onBack();
    } catch (e) {
      console.error('Erro ao salvar a lista de medicamentos:', e);
      setError('Não foi possível salvar. Verifique a conexão e tente de novo.');
      setSaving(false);
    }
  };

  return (
    <>
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        <div className="lg:w-80 shrink-0 max-h-[40%] lg:max-h-none overflow-y-auto border-b lg:border-b-0 lg:border-r p-2 space-y-1 bg-gray-50">
          {draft.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setCurrentId(m.id)}
              className={`w-full flex items-center gap-2 text-left px-3 h-10 rounded-md border text-sm ${
                m.id === currentId ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-gray-200 text-gray-800'
              }`}
            >
              <span className="flex-1 truncate font-semibold">{m.name || 'Novo medicamento'}</span>
              <span className={`text-xs ${m.id === currentId ? 'text-blue-100' : 'text-gray-500'}`}>
                {FORMS[m.form].label}{m.twoCopies ? ' · 2 vias' : ''}
              </span>
            </button>
          ))}
          <button type="button" onClick={add} className="w-full h-10 rounded-md border-2 border-dashed border-gray-300 text-gray-600 font-semibold text-sm">
            + Novo medicamento
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4">
          {!current ? (
            <p className="text-gray-500 text-sm">Toque em um medicamento para editar, ou em “+ Novo medicamento”.</p>
          ) : (
            <div className="space-y-3">
              <div>
                <label htmlFor="med-name" className="block text-sm font-semibold text-gray-700 mb-1">Nome (como sai na receita)</label>
                <input
                  id="med-name"
                  type="text"
                  value={current.name}
                  onChange={(e) => patch({ name: e.target.value })}
                  placeholder="Ex.: Hyabak"
                  className="w-full h-10 border border-gray-300 rounded-lg px-3 text-gray-900 font-semibold"
                />
              </div>
              <div className="flex items-center gap-1 flex-wrap">
                <RowLabel>Tipo</RowLabel>
                {FORM_ORDER.map((form) => (
                  <Pick key={form} on={current.form === form} onClick={() => patch({ form })}>{FORMS[form].label}</Pick>
                ))}
                <span className="w-px h-6 bg-gray-200 mx-1" aria-hidden="true" />
                <Pick
                  on={current.twoCopies}
                  onClick={() => patch({ twoCopies: !current.twoCopies })}
                  className={current.twoCopies ? '!bg-amber-500 !border-amber-500' : ''}
                >
                  {current.twoCopies ? '✓ ' : ''}Imprimir em 2 vias
                </Pick>
              </div>
              {current.form === 'outro' ? (
                <div>
                  <label htmlFor="med-text" className="block text-sm font-semibold text-gray-700 mb-1">Orientação</label>
                  <input
                    id="med-text"
                    type="text"
                    value={current.text}
                    onChange={(e) => patch({ text: e.target.value })}
                    placeholder="Ex.: Fazer a higienização dos cílios diariamente."
                    className="w-full h-10 border border-gray-300 rounded-lg px-3 text-gray-900"
                  />
                </div>
              ) : (
                <div>
                  <p className="text-sm font-semibold text-gray-700 mb-1">Modo de uso que já vem marcado</p>
                  <UseControls value={current} onChange={patch} />
                  <p className="mt-2 text-sm text-gray-900 bg-gray-50 border border-gray-200 rounded-md px-2 py-2">{autoInstruction(current)}</p>
                </div>
              )}
              <div className="flex items-center gap-2 pt-1">
                <button type="button" onClick={() => move(-1)} className="h-9 px-3 rounded-md border border-gray-300 text-gray-700 text-sm font-semibold">↑ Subir</button>
                <button type="button" onClick={() => move(1)} className="h-9 px-3 rounded-md border border-gray-300 text-gray-700 text-sm font-semibold">↓ Descer</button>
                <button type="button" onClick={remove} className="ml-auto h-9 px-3 rounded-md border border-red-300 text-red-600 text-sm font-semibold">Excluir da lista</button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="px-4 py-2 border-t flex items-center gap-2">
        {error && <p className="text-sm text-red-600 font-medium" role="alert">{error}</p>}
        <button type="button" onClick={onBack} className="ml-auto h-11 px-4 rounded-lg border border-gray-300 text-gray-700 font-semibold">Voltar sem salvar</button>
        <button type="button" onClick={save} disabled={saving} className="h-11 px-6 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-70 text-white font-bold">
          {saving ? 'Salvando...' : 'Salvar lista'}
        </button>
      </div>
    </>
  );
}

/**
 * Janela aberta ao tocar em "Medicação": à esquerda os medicamentos cadastrados (um toque
 * adiciona), à direita os itens da receita com o modo de uso. Tudo cabe em uma tela de iPad.
 */
export default function MedicationDialog({ patient, catalog, onSaveCatalog, onPrint, onDownload, onClose }) {
  const [items, setItems] = useState([]);
  const [note, setNote] = useState('');
  const [copiesChoice, setCopiesChoice] = useState(null); // null = segue o cadastro dos itens
  const [managing, setManaging] = useState(false);
  const [openId, setOpenId] = useState(null); // item com as escolhas à mostra

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const groups = useMemo(
    () => FORM_ORDER.map((form) => ({ form, list: catalog.filter((m) => m.form === form) })).filter((g) => g.list.length),
    [catalog],
  );

  const full = items.length >= MAX_ITEMS;
  const add = (selection) => {
    if (full) return;
    setItems((list) => [...list, selection]);
    setOpenId(selection.id);
  };
  const remove = (id) => setItems((list) => list.filter((m) => m.id !== id));
  const toggle = (med) => (items.some((m) => m.id === med.id) ? remove(med.id) : add(toSelection(med)));
  const addBlank = () => add({ ...toSelection({ form: 'colirio' }), name: '', adhoc: true });
  const change = (id, patch) => setItems((list) => list.map((m) => (m.id === id ? { ...m, ...patch } : m)));

  const copies = copiesChoice ?? (needsTwoCopies(items) ? 2 : 1);
  const ready = items.length > 0 && items.every((m) => m.name.trim() && buildInstruction(m));
  const finish = (action) => { if (ready) action({ items, note: note.trim(), copies }); };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-3" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Receita de medicação"
        className="bg-white rounded-xl shadow-2xl w-full max-w-6xl h-[96dvh] max-h-[820px] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-2 border-b flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-bold text-gray-900 leading-tight">
              {managing ? 'Medicamentos cadastrados' : `Receita de medicação · ${MED_TITLE}`}
            </h2>
            <p className="text-sm text-gray-500 truncate">
              {managing ? 'A lista vale para todos os aparelhos.' : patient?.name}
            </p>
          </div>
          {!managing && (
            <button type="button" onClick={() => setManaging(true)} className="h-9 px-3 rounded-md border border-gray-300 text-gray-700 text-sm font-semibold">
              Gerenciar lista
            </button>
          )}
        </div>

        {managing ? (
          <CatalogEditor catalog={catalog} onSave={onSaveCatalog} onBack={() => setManaging(false)} />
        ) : (
          <>
            <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
              <div className="lg:w-72 shrink-0 max-h-[38%] lg:max-h-none overflow-y-auto border-b lg:border-b-0 lg:border-r px-3 py-2 bg-gray-50">
                {groups.map(({ form, list }) => (
                  <div key={form} className="mb-2">
                    <p className="text-xs font-semibold text-gray-500 uppercase mb-1">{FORMS[form].plural}</p>
                    <div className="flex flex-wrap gap-1">
                      {list.map((med) => {
                        const on = items.some((m) => m.id === med.id);
                        return (
                          <Pick
                            key={med.id}
                            on={on}
                            onClick={() => toggle(med)}
                            className={`max-w-full !h-auto min-h-[36px] py-1 !whitespace-normal text-left ${!on && full ? 'opacity-40' : ''}`}
                          >
                            {on ? '✓ ' : ''}{med.name}
                          </Pick>
                        );
                      })}
                    </div>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={addBlank}
                  disabled={full}
                  className="w-full h-9 rounded-md border-2 border-dashed border-gray-300 text-gray-600 font-semibold text-sm disabled:opacity-40"
                >
                  + Outro (digitar)
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-2 bg-gray-100">
                {items.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-center text-gray-500 px-6">
                    <p>Toque nos medicamentos da lista para montar a receita.<br />O modo de uso já vem preenchido e pode ser ajustado.</p>
                  </div>
                ) : (
                  items.map((item, i) => (
                    <SelectedItem
                      key={item.id}
                      index={i}
                      item={item}
                      open={item.id === openId}
                      onOpen={() => setOpenId(item.id)}
                      onChange={(patch) => change(item.id, patch)}
                      onRemove={() => remove(item.id)}
                    />
                  ))
                )}
              </div>
            </div>

            <div className="px-3 py-2 border-t flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Observação (opcional), ex.: Retorno em 30 dias"
                aria-label="Observação"
                className="flex-1 min-w-[220px] h-11 border border-gray-300 rounded-lg px-3 text-gray-900"
              />
              <button
                type="button"
                aria-pressed={copies === 2}
                onClick={() => setCopiesChoice(copies === 2 ? 1 : 2)}
                className={`h-11 px-3 rounded-lg border-2 font-semibold ${
                  copies === 2 ? 'bg-amber-500 border-amber-500 text-white' : 'bg-white border-gray-300 text-gray-600'
                }`}
              >
                {copies === 2 ? '✓ 2 vias' : '1 via'}
              </button>
              <button type="button" onClick={onClose} className="h-11 px-4 rounded-lg border border-gray-300 text-gray-700 font-semibold">Cancelar</button>
              <button type="button" onClick={() => finish(onDownload)} disabled={!ready} className="h-11 px-4 rounded-lg border border-green-600 text-green-700 font-semibold disabled:opacity-40">Baixar PDF</button>
              <button type="button" onClick={() => finish(onPrint)} disabled={!ready} className="h-11 px-8 rounded-lg bg-green-600 hover:bg-green-700 disabled:opacity-40 text-white font-bold text-lg">Imprimir</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
