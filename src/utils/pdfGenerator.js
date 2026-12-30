import { jsPDF } from 'jspdf';
import { RECEITA_SANS_TTF_BASE64 } from '@/utils/fonts/receitaSans';
import {
  DOCTOR, PRESCRIPTION_TYPES, buildRefractionRows, buildSpecLines,
  formatAddition, formatLongDate, getPrescriptionType,
} from '@/utils/prescription';
import { MED_TITLE, buildMedicationEntries } from '@/utils/medication';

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
  // Receita de medicação: mesmas margens da de óculos (esquerda = nome, direita = tabela).
  med: { right: 537.6, top: 226, bottom: 622, indent: 17 },
};

const SANS = 'ReceitaSans';

const newPdf = () => {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  pdf.addFileToVFS('ReceitaSans-Regular.ttf', RECEITA_SANS_TTF_BASE64);
  pdf.addFont('ReceitaSans-Regular.ttf', SANS, 'normal');
  pdf.setTextColor(0, 0, 0);
  pdf.setDrawColor(0, 0, 0);
  return pdf;
};

// Nome do paciente e título, nas posições do modelo.
const drawHeader = (pdf, patientData, title) => {
  pdf.setFont(SANS, 'normal');
  pdf.setFontSize(12);
  pdf.text(`Nome: ${(patientData?.name || '').toUpperCase()}`, L.left, L.nameY);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.text(title, L.left, L.titleY);
};

// Data e assinatura
const drawFooter = (pdf, date) => {
  pdf.setFont(SANS, 'normal');
  pdf.setFontSize(11.25);
  pdf.text(formatLongDate(date), L.left, L.dateY);
  pdf.setLineWidth(0.6);
  pdf.line(L.sign.x1, L.sign.y, L.sign.x2, L.sign.y);
  pdf.text(DOCTOR.name, L.sign.centerX, L.sign.nameY, { align: 'center' });
  pdf.text(DOCTOR.crm, L.sign.centerX, L.sign.crmY, { align: 'center' });
};

const fileNameFor = (prefix, patientData, date) => {
  const safeName = (patientData?.name || 'paciente').trim().replace(/\s+/g, '_');
  const d = date.toLocaleDateString('pt-BR').replace(/\//g, '-');
  return `${prefix}_${safeName}_${d}.pdf`;
};

// Monta o PDF da receita sem salvar nem imprimir. Retorna o documento e o nome do arquivo.
// `options` são as escolhas da janela de impressão (ver defaultPrescriptionOptions).
export const buildPrescriptionPDF = (patientData, documentData, options = {}, date = new Date()) => {
  const type = getPrescriptionType(documentData);
  const spec = PRESCRIPTION_TYPES[type];

  const pdf = newPdf();
  drawHeader(pdf, patientData, spec.title);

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

  drawFooter(pdf, date);
  return { pdf, fileName: fileNameFor('receita', patientData, date) };
};

// Baixa o PDF da receita no próprio aparelho.
export const generatePrescriptionPDF = (patientData, documentData, options = {}) => {
  const { pdf, fileName } = buildPrescriptionPDF(patientData, documentData, options);
  pdf.save(fileName);
  return fileName;
};

// Distribui os itens da receita de medicação na área útil da folha. Começa com letra 12 e,
// se a receita for longa, diminui até caber acima da data e da assinatura.
const layoutMedication = (pdf, entries, note) => {
  const m = L.med;
  const width = m.right - L.left;
  let plan;
  for (const size of [12, 11, 10, 9]) {
    const pitch = size * 1.4;
    const gap = size * 1.25;
    const blocks = entries.map((e, i) => {
      pdf.setFontSize(size);
      pdf.setFont('helvetica', 'bold');
      const name = pdf.splitTextToSize(e.name, width - m.indent);
      pdf.setFont('helvetica', 'normal');
      const instruction = e.instruction ? pdf.splitTextToSize(e.instruction, width - m.indent) : [];
      return { number: `${i + 1})`, name, instruction };
    });
    pdf.setFont('helvetica', 'normal');
    const noteLines = note ? pdf.splitTextToSize(note, width) : [];
    const lines = blocks.reduce((n, b) => n + b.name.length + b.instruction.length, 0) + noteLines.length;
    const gaps = Math.max(blocks.length - 1, 0) + (noteLines.length && blocks.length ? 1.5 : 0);
    const height = (lines - 1) * pitch + gaps * gap;
    plan = { size, pitch, gap, blocks, noteLines };
    if (m.top + height <= m.bottom) break;
  }
  return plan;
};

// Monta o PDF da receita de medicação. `items` são os itens escolhidos na janela "Medicação"
// (ver medication.js); `copies: 2` repete a mesma folha para receitas em duas vias.
export const buildMedicationPDF = (patientData, items, { note = '', copies = 1 } = {}, date = new Date()) => {
  const pdf = newPdf();
  const entries = buildMedicationEntries(items);
  const plan = layoutMedication(pdf, entries, note.trim());
  const m = L.med;

  for (let copy = 0; copy < Math.max(1, copies); copy++) {
    if (copy > 0) pdf.addPage();
    drawHeader(pdf, patientData, MED_TITLE);

    pdf.setFontSize(plan.size);
    let y = m.top;
    plan.blocks.forEach((b, i) => {
      if (i > 0) y += plan.gap;
      pdf.setFont('helvetica', 'bold');
      pdf.text(b.number, L.left, y);
      for (const line of b.name) { pdf.text(line, L.left + m.indent, y); y += plan.pitch; }
      pdf.setFont('helvetica', 'normal');
      for (const line of b.instruction) { pdf.text(line, L.left + m.indent, y); y += plan.pitch; }
    });
    if (plan.noteLines.length) {
      if (plan.blocks.length) y += plan.gap * 1.5;
      pdf.setFont('helvetica', 'normal');
      for (const line of plan.noteLines) { pdf.text(line, L.left, y); y += plan.pitch; }
    }

    drawFooter(pdf, date);
  }

  return { pdf, fileName: fileNameFor('medicacao', patientData, date) };
};

// Baixa o PDF da receita de medicação no próprio aparelho.
export const generateMedicationPDF = (patientData, items, options = {}) => {
  const { pdf, fileName } = buildMedicationPDF(patientData, items, options);
  pdf.save(fileName);
  return fileName;
};
