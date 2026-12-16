import { jsPDF } from 'jspdf';
import { RECEITA_SANS_TTF_BASE64 } from '@/utils/fonts/receitaSans';
import {
  DOCTOR, PRESCRIPTION_TYPES, buildRefractionRows, buildSpecLines,
  formatAddition, formatLongDate, getPrescriptionType,
} from '@/utils/prescription';

// Layout copiado dos modelos de receita do ProDoctor (A4, medidas em pontos, y = linha de
// base do texto). O topo fica em branco para o papel timbrado.
const L = {
  left: 56.7,
  nameY: 157.5,
  titleY: 192.35,
  table: { cols: [56.6, 176.75, 297.1, 417.5, 537.6], top: 221.6, rowH: 18.75, lineW: 0.75, padX: 2.9, baseline: 13.9, addX: 205 },
  specGap: 65.3,   // do fim da tabela até a 1ª linha de especificação
  specPitch: 27,
  dateY: 658.4,
  sign: { x1: 307.3, x2: 492.5, y: 659.6, centerX: 400, nameY: 688.5, crmY: 703.3 },
};

const SANS = 'ReceitaSans';

// Monta o PDF da receita sem salvar nem imprimir. Retorna o documento e o nome do arquivo.
// `options` são as escolhas da janela de impressão (ver defaultPrescriptionOptions).
export const buildPrescriptionPDF = (patientData, documentData, options = {}, date = new Date()) => {
  const type = getPrescriptionType(documentData);
  const spec = PRESCRIPTION_TYPES[type];

  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  pdf.addFileToVFS('ReceitaSans-Regular.ttf', RECEITA_SANS_TTF_BASE64);
  pdf.addFont('ReceitaSans-Regular.ttf', SANS, 'normal');
  pdf.setTextColor(0, 0, 0);
  pdf.setDrawColor(0, 0, 0);

  // Paciente
  pdf.setFont(SANS, 'normal');
  pdf.setFontSize(12);
  pdf.text(`Nome: ${(patientData?.name || '').toUpperCase()}`, L.left, L.nameY);

  // Título
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.text(spec.title, L.left, L.titleY);

  // Tabela de grau
  const t = L.table;
  const rows = [['', 'Esférico', 'Cilindro', 'Eixo'], ...buildRefractionRows(documentData)];
  const hasAddition = type === 'prog';
  const totalRows = rows.length + (hasAddition ? 1 : 0);
  const right = t.cols[t.cols.length - 1];
  const rowTop = (i) => t.top + i * t.rowH;

  pdf.setLineWidth(t.lineW);
  for (let i = 0; i <= totalRows; i++) pdf.line(t.cols[0], rowTop(i), right, rowTop(i));
  pdf.line(t.cols[0], t.top, t.cols[0], rowTop(totalRows));
  pdf.line(right, t.top, right, rowTop(totalRows));
  // As divisões internas não entram na linha da adição, que ocupa a largura toda.
  for (const x of t.cols.slice(1, -1)) pdf.line(x, t.top, x, rowTop(rows.length));

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(12);
  rows.forEach((row, i) => {
    row.forEach((cell, j) => { if (cell) pdf.text(cell, t.cols[j] + t.padX, rowTop(i) + t.baseline); });
  });
  if (hasAddition) {
    const y = rowTop(rows.length) + t.baseline;
    pdf.text('Para perto', t.cols[0] + t.padX, y);
    pdf.text(formatAddition(documentData), t.addX, y);
  }

  // Especificações das lentes
  pdf.setFontSize(spec.specFontSize);
  let y = rowTop(totalRows) + t.lineW / 2 + L.specGap;
  for (const line of buildSpecLines(type, options)) {
    pdf.text(line, L.left, y);
    y += L.specPitch;
  }

  // Data e assinatura
  pdf.setFont(SANS, 'normal');
  pdf.setFontSize(11.25);
  pdf.text(formatLongDate(date), L.left, L.dateY);
  pdf.setLineWidth(0.6);
  pdf.line(L.sign.x1, L.sign.y, L.sign.x2, L.sign.y);
  pdf.text(DOCTOR.name, L.sign.centerX, L.sign.nameY, { align: 'center' });
  pdf.text(DOCTOR.crm, L.sign.centerX, L.sign.crmY, { align: 'center' });

  const safeName = (patientData?.name || 'paciente').trim().replace(/\s+/g, '_');
  const d = date.toLocaleDateString('pt-BR').replace(/\//g, '-');
  return { pdf, fileName: `receita_${safeName}_${d}.pdf` };
};

// Baixa o PDF da receita no próprio aparelho.
export const generatePrescriptionPDF = (patientData, documentData, options = {}) => {
  const { pdf, fileName } = buildPrescriptionPDF(patientData, documentData, options);
  pdf.save(fileName);
  return fileName;
};
