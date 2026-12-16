// Regras do conteúdo da receita de óculos: tipo, título e linhas de especificação.
// O desenho do PDF fica em pdfGenerator.js; a janela de opções usa estas mesmas regras
// para mostrar a prévia.

export const DOCTOR = {
  name: 'Dr. FERNANDO DE AZEVEDO GONÇALVES',
  crm: 'CRM PA 15207',
};

// Cada tipo segue a redação e o tamanho de letra do respectivo modelo do ProDoctor.
export const PRESCRIPTION_TYPES = {
  mono: {
    title: 'ÓCULOS COM LENTES MONOFOCAIS E ANTIRREFLEXO',
    defaultLens: 'Lentes HOYA NULUX / HILUX',
    highIndex: 'Lentes de ALTO ÍNDICE',
    blueFilter: 'Opcional FILTRO AZUL',
    photo: 'Opcional FOTOSSENSÍVEL',
    measure: 'FAVOR MEDIR D.N.P.',
    specFontSize: 9.75,
  },
  prog: {
    title: 'ÓCULOS COM LENTES PROGRESSIVAS E ANTIRREFLEXO',
    defaultLens: 'Lentes Progressivas HOYA Argos ou Daynamic',
    highIndex: 'Lentes de Alto Índice',
    blueFilter: 'Opcional Filtro Azul',
    photo: 'Opcional Fotossensível',
    measure: 'FAVOR MEDIR A.C.O. e D.N.P.',
    specFontSize: 12,
  },
};

export const SAFETY_LINE = 'ÓCULOS DE SEGURANÇA';

// Adição marcada = lentes progressivas; desmarcada = monofocais.
export const getPrescriptionType = (documentData) =>
  documentData?.addition?.active ? 'prog' : 'mono';

// O padrão é o que mais se usa: lente sugerida, filtro azul e fotossensível opcionais.
export const defaultPrescriptionOptions = (type) => ({
  lens: PRESCRIPTION_TYPES[type].defaultLens, // texto da sugestão de lente; vazio = sem sugestão
  highIndex: false,
  blueFilter: true,
  photo: true,
  safety: false, // troca a sugestão de lente por "ÓCULOS DE SEGURANÇA"
  note: '',      // linha livre opcional
});

export const buildSpecLines = (type, options) => {
  const t = PRESCRIPTION_TYPES[type];
  const o = { ...defaultPrescriptionOptions(type), ...options };
  const lines = [];
  if (o.safety) lines.push(SAFETY_LINE);
  else if (o.lens?.trim()) lines.push(o.lens.trim());
  if (o.highIndex) lines.push(t.highIndex);
  if (o.blueFilter) lines.push(t.blueFilter);
  if (o.photo) lines.push(t.photo);
  if (o.note?.trim()) lines.push(o.note.trim());
  lines.push(t.measure);
  return lines;
};

const toNumber = (value) => {
  const n = parseFloat(String(value ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

// "+1,25", "-0,75", "0,00"
export const formatDiopter = (value) => {
  const n = toNumber(value);
  const txt = Math.abs(n).toFixed(2).replace('.', ',');
  if (n > 0) return `+${txt}`;
  if (n < 0) return `-${txt}`;
  return txt;
};

// Linhas da tabela de grau. Sem cilindro não existe eixo, então o eixo fica em branco.
export const buildRefractionRows = (documentData) => {
  const eye = (label, e) => {
    const hasCyl = toNumber(e?.cil) !== 0;
    return [label, formatDiopter(e?.esf), formatDiopter(e?.cil), hasCyl ? `${toNumber(e?.eixo)}°` : ''];
  };
  return [
    eye('Olho Direito', documentData?.rightEye),
    eye('Olho Esquerdo', documentData?.leftEye),
  ];
};

export const formatAddition = (documentData) =>
  `Adição +${Math.abs(toNumber(documentData?.addition?.value)).toFixed(2).replace('.', ',')}   AO`;

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

// "16 de dezembro de 2026"
export const formatLongDate = (date = new Date()) =>
  `${date.getDate()} de ${MONTHS[date.getMonth()]} de ${date.getFullYear()}`;
