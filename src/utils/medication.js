// Regras da receita de medicação (colírios, pomadas e orientações): lista padrão,
// redação do modo de uso e validação. O desenho do PDF fica em pdfGenerator.js; a janela
// "Medicação" usa estas mesmas regras para mostrar o texto que vai sair no papel.

export const MED_TITLE = 'USO OCULAR';

// Quantos itens cabem com folga numa folha, entre o nome do paciente e a assinatura.
export const MAX_ITEMS = 6;

// colirio: "Pingar 01 gota em ..."; pomada: "Aplicar em ..."; outro: texto livre.
export const FORMS = {
  colirio: { label: 'Colírio', plural: 'Colírios' },
  pomada: { label: 'Pomada', plural: 'Pomadas' },
  outro: { label: 'Outro', plural: 'Outros' },
};

export const EYES = {
  OD: 'olho direito',
  OE: 'olho esquerdo',
  AO: 'ambos os olhos',
};

// Intervalos em horas; 24 = uma vez ao dia; 'noite' = ao deitar.
export const FREQUENCIES = [1, 2, 3, 4, 6, 8, 12, 24, 'noite'];
export const DAY_CHOICES = [3, 5, 7, 10, 14, 30];
// dias: "por 07 dias"; continuo: "Uso Contínuo"; irritacao: "em caso de irritação ocular";
// livre: sem complemento.
export const DURATIONS = ['dias', 'continuo', 'irritacao', 'livre'];

export const frequencyLabel = (freq) =>
  freq === 'noite' ? 'À noite' : freq === 24 ? '1x/dia' : `${freq}/${freq}h`;

const DEFAULT_USE = { eye: 'AO', freq: 4, duration: 'dias', days: 7 };

// Lista inicial, usada até o médico salvar a própria em "Gerenciar lista".
const item = (id, name, form, use = {}, extra = {}) => ({
  id, name, form, twoCopies: false, text: '', ...DEFAULT_USE, ...use, ...extra,
});
export const DEFAULT_CATALOG = [
  item('hyabak', 'Hyabak', 'colirio', { duration: 'continuo' }),
  item('lacrifilm', 'Lacrifilm', 'colirio', { duration: 'continuo' }),
  item('systane-ul', 'Systane UL', 'colirio', { duration: 'irritacao' }),
  item('patanol-s', 'Patanol S', 'colirio', { freq: 24, duration: 'dias', days: 30 }),
  item('florate', 'Florate', 'colirio', { freq: 6 }),
  item('tobrex', 'Tobrex', 'colirio', { freq: 4 }, { twoCopies: true }),
  item('vigamox', 'Vigamox', 'colirio', { freq: 4 }, { twoCopies: true }),
  item('tobradex', 'Tobradex', 'colirio', { freq: 6 }, { twoCopies: true }),
  item('epitezan', 'Epitezan', 'pomada', { freq: 8 }),
  item('tobradex-pomada', 'Tobradex pomada', 'pomada', { freq: 'noite' }, { twoCopies: true }),
  item('higiene-cilios', 'Shampoo Neutro infantil / Hiluropt Clean', 'outro', {}, {
    text: 'Fazer a higienização dos cílios diariamente.',
  }),
];

const text = (v) => (typeof v === 'string' ? v.trim() : '');
const pad2 = (n) => String(n).padStart(2, '0');

// Aceita qualquer coisa vinda do banco ou da tela e devolve um item bem formado.
export const normalizeItem = (raw = {}) => {
  const form = FORMS[raw.form] ? raw.form : 'colirio';
  const days = Math.round(Number(raw.days));
  return {
    id: text(raw.id) || `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: text(raw.name),
    form,
    eye: EYES[raw.eye] ? raw.eye : DEFAULT_USE.eye,
    freq: FREQUENCIES.includes(raw.freq) ? raw.freq : DEFAULT_USE.freq,
    duration: DURATIONS.includes(raw.duration) ? raw.duration : DEFAULT_USE.duration,
    days: days >= 1 && days <= 365 ? days : DEFAULT_USE.days,
    text: typeof raw.text === 'string' ? raw.text : '',
    twoCopies: !!raw.twoCopies,
  };
};

export const normalizeCatalog = (items) =>
  (Array.isArray(items) ? items : []).map(normalizeItem).filter((m) => m.name);

const frequencyText = (freq) => {
  if (freq === 'noite') return 'à noite, ao deitar';
  if (freq === 24) return 'uma vez ao dia';
  return `a cada ${freq} ${freq === 1 ? 'hora' : 'horas'}`;
};

const durationText = (m) => {
  if (m.duration === 'dias') return ` por ${pad2(m.days)} ${m.days === 1 ? 'dia' : 'dias'}`;
  if (m.duration === 'continuo') return ' - Uso Contínuo';
  if (m.duration === 'irritacao') return ' em caso de irritação ocular';
  return '';
};

// Modo de uso montado pelas escolhas (olho, intervalo, duração).
export const autoInstruction = (raw) => {
  const m = normalizeItem(raw);
  if (m.form === 'outro') return m.text.trim();
  const start = m.form === 'pomada' ? 'Aplicar em' : 'Pingar 01 gota em';
  return `${start} ${EYES[m.eye]} ${frequencyText(m.freq)}${durationText(m)}.`;
};

// Modo de uso que vai para o papel. `customText` nulo = texto automático; qualquer texto
// (mesmo vazio) = linha escrita à mão na janela, que vence o automático.
export const buildInstruction = (m) =>
  (typeof m?.customText === 'string' ? m.customText.trim() : autoInstruction(m));

// Item do catálogo -> item da receita.
export const toSelection = (catalogItem) => ({ ...normalizeItem(catalogItem), customText: null });

// O que o PDF desenha: [{ name, instruction }].
export const buildMedicationEntries = (items) =>
  (items || [])
    .map((m) => ({ name: text(m.name), instruction: buildInstruction(m) }))
    .filter((e) => e.name);

export const needsTwoCopies = (items) => (items || []).some((m) => m.twoCopies);

// Resumo de uma linha para as anotações do documento no prontuário.
export const medicationSummary = (items) =>
  buildMedicationEntries(items).map((e) => e.name).join('; ');
