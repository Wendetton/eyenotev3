// Regras do texto da evolução (sem tela e sem rede; testadas em evolucao.test.mjs).
// A evolução é texto comum: cada campo é localizado pelo rótulo do modelo do médico.

export const MODELO = `QP: ROTINA

HP: NEGA
HOP: NEGA
ÓCULOS: 

AV CC OD: 20/20 OE: 20/20

BIO
OD: SEM ALT
OE: SEM ALT

FO OD: ESCV FISIO    OE: ESCV FISIO
TONO OD: 12               OE: 12

CONDUTA:
PRESCREVO RX / ORIENTO ADAPTAÇÃO`;

export const LINHA_RX = 'PRESCREVO RX / ORIENTO ADAPTAÇÃO';
export const MARCA_RX = '[GRAU DO EYENOTE]';

// id -> nome curto mostrado ao médico e significado explicado à IA
export const CAMPOS = {
  qp: ['QP', 'queixa principal e história da queixa atual'],
  hp: ['HP', 'história patológica, medicações em uso e alergias'],
  hop: ['HOP', 'história oftalmológica pregressa e história familiar ocular'],
  oc: ['óculos', 'grau dos óculos que o paciente já usa'],
  avd: ['AV', 'acuidade visual com correção, OD'],
  ave: ['AV', 'acuidade visual com correção, OE'],
  biod: ['BIO', 'biomicroscopia, OD'],
  bioe: ['BIO', 'biomicroscopia, OE'],
  fod: ['FO', 'fundo de olho, OD'],
  foe: ['FO', 'fundo de olho, OE'],
  td: ['TONO', 'pressão intraocular em mmHg, OD'],
  te: ['TONO', 'pressão intraocular em mmHg, OE'],
  cd: ['conduta', 'conduta, incluindo hipóteses diagnósticas'],
};

const SECOES = [
  [/^QP:/m, 'qp'], [/^HP:/m, 'hp'], [/^HOP:/m, 'hop'], [/^ÓCULOS(?: EM USO)?:/m, 'oc'],
  [/^AV CC(?= OD:)/m, 'avd', 'ave'], [/^BIO\b:?/m, 'biod', 'bioe'], [/^FO(?= OD:)/m, 'fod', 'foe'],
  [/^TONO(?= OD:)/m, 'td', 'te'], [/^CONDUTA:/m, 'cd'],
];

// Texto -> { id: { ini, fim, valor } }. Campo cujo rótulo foi apagado não aparece.
export function lerCampos(texto) {
  const achadas = [];
  let de = 0;
  for (const [re, ...ids] of SECOES) {
    const m = texto.slice(de).match(re);
    if (!m) continue;
    achadas.push({ ids, rotulo: de + m.index, corpo: de + m.index + m[0].length });
    de += m.index + m[0].length;
  }
  const campos = {};
  const guardar = (id, a, b) => {
    const bruto = texto.slice(a, b);
    const valor = bruto.trim();
    const ini = valor ? a + bruto.indexOf(valor) : a + (bruto.match(/^ /) ? 1 : 0);
    campos[id] = { ini, fim: ini + valor.length, valor };
  };
  achadas.forEach((s, i) => {
    const fim = achadas[i + 1]?.rotulo ?? texto.length;
    if (s.ids.length === 1) return guardar(s.ids[0], s.corpo, fim);
    const corpo = texto.slice(s.corpo, fim);
    const od = corpo.match(/\bOD:/);
    const oe = corpo.match(/\bOE:/);
    if (!od || !oe || oe.index < od.index) return;
    guardar(s.ids[0], s.corpo + od.index + 3, s.corpo + oe.index);
    guardar(s.ids[1], s.corpo + oe.index + 3, fim);
  });
  return campos;
}

export function trocarCampo(texto, id, valor) {
  const c = lerCampos(texto)[id];
  if (!c) return texto;
  let antes = texto.slice(0, c.ini);
  // Conduta vazia: recomeça na linha própria, sem acumular linhas em branco.
  if (id === 'cd' && !c.valor) return `${antes.trimEnd()}\n${valor}`;
  if (/:$/.test(antes)) antes += ' ';
  return antes + valor + texto.slice(c.fim);
}

// Campos cujo valor também sai em negrito (os demais ficam em letra normal), como no modelo do médico.
const VALOR_EM_NEGRITO = ['qp', 'hp', 'hop', 'oc', 'avd', 'ave', 'cd'];

// Texto em pedaços, na ordem: rótulos (o que fica entre os campos) e valores dos campos.
// Cada pedaço diz se é negrito.
export function partesDoTexto(texto) {
  const partes = [];
  let i = 0;
  for (const [id, c] of Object.entries(lerCampos(texto)).sort((a, b) => a[1].ini - b[1].ini)) {
    if (c.ini > i) partes.push({ t: texto.slice(i, c.ini), rotulo: true, negrito: true });
    if (c.fim > c.ini) partes.push({ t: texto.slice(c.ini, c.fim), id, negrito: VALOR_EM_NEGRITO.includes(id) });
    i = c.fim;
  }
  if (i < texto.length) partes.push({ t: texto.slice(i) });
  return partes;
}

// A evolução em HTML simples (negrito como na tela), para colar em editores que aceitam formatação.
export function evolucaoEmHtml(texto) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/ {2,}/g, (m) => `${'&nbsp;'.repeat(m.length - 1)} `).replace(/\n/g, '<br>');
  let html = '';
  let aberto = false;
  for (const p of partesDoTexto(texto)) {
    const negrito = !!p.negrito;
    if (negrito !== aberto) html += negrito ? '<b>' : '</b>';
    aberto = negrito;
    html += esc(p.t);
  }
  return html + (aberto ? '</b>' : '');
}

const PADRAO = lerCampos(MODELO);

// Campos que ainda estão exatamente como vieram do modelo e que ninguém confirmou.
export function camposDoModelo(texto, confirmados = []) {
  const campos = lerCampos(texto);
  return Object.keys(campos).filter((id) => id !== 'cd' && !confirmados.includes(id) && campos[id].valor === PADRAO[id].valor);
}

export function camposAlterados(antes, depois) {
  const a = lerCampos(antes);
  const b = lerCampos(depois);
  return Object.keys(b).filter((id) => a[id] && a[id].valor !== b[id].valor);
}

/* ---------- Grau prescrito no EyeNote ---------- */
const numero = (v) => {
  const n = parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const dioptria = (n) => `${n > 0 ? '+' : n < 0 ? '-' : ''}${Math.abs(n).toFixed(2).replace('.', ',')}`;

// Grau todo zerado costuma ser ficha não preenchida: devolve vazio.
export function textoRefracao(dados) {
  const olho = (o) => {
    const cil = numero(o?.cil);
    return `${dioptria(numero(o?.esf))}${cil ? ` ${dioptria(cil)} x ${numero(o?.eixo)}°` : ''}`;
  };
  const od = dados?.rightEye;
  const oe = dados?.leftEye;
  const add = dados?.addition?.active ? Math.abs(numero(dados.addition.value)) : 0;
  if (![od?.esf, od?.cil, oe?.esf, oe?.cil].some((v) => numero(v)) && !add) return '';
  return [`OD: ${olho(od)}`, `OE: ${olho(oe)}`, add ? `ADIÇÃO ${dioptria(add)} AO` : ''].filter(Boolean).join('\n');
}

// Atualiza o grau na conduta. ok=false: o médico mexeu nesse trecho e ele não foi tocado.
export function aplicarRefracao(texto, anterior, nova) {
  if (anterior === nova) return { texto, ok: true };
  if (anterior && texto.includes(`\n${anterior}`)) return { texto: texto.replace(`\n${anterior}`, () => (nova ? `\n${nova}` : '')), ok: true };
  if (!anterior && texto.includes(LINHA_RX)) return { texto: texto.replace(LINHA_RX, () => `${LINHA_RX}\n${nova}`), ok: true };
  // Sem a linha de prescrição não há onde pôr o grau: ele não prescreveu óculos.
  return { texto, ok: !texto.includes('PRESCREVO RX') };
}

/* ---------- Medicação prescrita no EyeNote ---------- */
export const TITULO_MEDICACAO = 'PRESCREVO MEDICAÇÃO:';
const maiusculas = (s) => String(s ?? '').trim().toLocaleUpperCase('pt-BR');

// Itens da receita ([{ name, instruction }]) e observação -> linhas da conduta, no estilo do médico.
export function linhasMedicacao(itens, observacao = '') {
  const linhas = (itens || [])
    .filter((e) => maiusculas(e?.name))
    .map((e) => ({ nome: maiusculas(e.name), linha: [maiusculas(e.name), maiusculas(e.instruction)].filter(Boolean).join(': ') }));
  if (maiusculas(observacao)) linhas.push({ nome: '', linha: maiusculas(observacao) });
  return linhas;
}

// Junta uma nova receita ao que já foi prescrito na consulta: o mesmo medicamento (reimpressão
// ou correção) troca de lugar com o anterior; medicamento novo entra na lista; a observação
// que vale é a última.
export function juntarMedicacao(antes, novas) {
  const nomes = new Set(novas.map((l) => l.nome));
  const mantidas = (antes || []).filter((l) => l.nome && !nomes.has(l.nome));
  const observacao = novas.find((l) => !l.nome) || (antes || []).find((l) => !l.nome);
  return [...mantidas, ...novas.filter((l) => l.nome), ...(observacao ? [observacao] : [])];
}

export const textoMedicacao = (linhas) =>
  (linhas?.length ? [TITULO_MEDICACAO, ...linhas.map((l) => l.linha)].join('\n') : '');

// Põe a medicação no fim da conduta, ou troca a que estava. ok=false: o médico mexeu no
// trecho anterior; a nova entra no fim e ele precisa conferir se algo ficou repetido.
export function aplicarMedicacao(texto, anterior, nova) {
  if (anterior === nova) return { texto, ok: true };
  if (anterior && texto.includes(anterior)) {
    return { texto: nova ? texto.replace(anterior, () => nova) : texto.replace(anterior, '').replace(/\n+$/, ''), ok: true };
  }
  if (!nova) return { texto, ok: true };
  const cd = lerCampos(texto).cd;
  const novo = cd ? trocarCampo(texto, 'cd', cd.valor ? `${cd.valor}\n${nova}` : nova) : `${texto.trimEnd()}\n${nova}`;
  return { texto: novo, ok: !anterior };
}

/* ---------- Óculos em uso ---------- */
// "-125 -075 180 / -1 -050 170 ad 2" -> "OD -1,25 -0,75 x 180°    OE -1,00 -0,50 x 170°    AD +2,00"
// Só organiza. Na dúvida devolve avisos (ou null, se não entendeu) e nada é trocado.
export function organizarGrau(bruto) {
  let t = ` ${bruto.toUpperCase().replace(/[−–]/g, '-').replace(/([+-])\s+(?=\d)/g, '$1').replace(/\bPL(ANO)?\b/g, ' 0,00 ')} `;
  const avisos = [];
  const ler = (x, nome, sinal) => {
    const s = x.replace(',', '.');
    const semVirgula = /^[+-]?\d+$/.test(s) && (Math.abs(+s) >= 25 || /^[+-]?0\d/.test(s));
    let v = semVirgula ? +s / 100 : +s;
    if (v && !/^[+-]/.test(s)) {
      if (sinal) v *= sinal;
      else avisos.push(`${nome} sem sinal (+ ou -)`);
    }
    if (Math.abs(v) > 30 || Math.round(Math.abs(v) * 100) % 25) avisos.push(`${nome} ${x} não existe em passos de 0,25`);
    return v;
  };
  let adicao = '';
  t = t.replace(/(?:^|\s)(?:ADIÇÃO|ADICAO|ADD|AD)\s*:?\s*([+-]?\d+(?:[.,]\d+)?)/, (_, x) => {
    const v = ler(x, 'adição', 1);
    if (v < 0.5 || v > 4) avisos.push(`adição ${x} fora do comum`);
    adicao = `AD ${dioptria(v)}`;
    return ' ';
  });
  const NUM = /[+-]?\d+(?:[.,]\d+)?/g;
  const rotulado = t.match(/^(.*?)\bO\.?D\.?(?![A-Z])(.*?)\bO\.?E\.?(?![A-Z])(.*)$/s);
  let olhos = null;
  if (rotulado) olhos = [rotulado[2], rotulado[3]];
  else if (/\bAO\b/.test(t)) olhos = [t, t];
  else if (/[/;\n]/.test(t.trim())) olhos = t.trim().split(/[/;\n]+/);
  else {
    const q = t.match(NUM) || [];
    if (q.length === 6) olhos = [q.slice(0, 3).join(' '), q.slice(3).join(' ')];
  }
  if (!olhos || olhos.length !== 2) return null;
  // Palavras que não são de grau: é um comentário do médico, e nada pode se perder.
  if (/[A-ZÀ-Ú]{3,}/.test(t.replace(/GRAUS|ESF|CIL|EIXO/g, ''))) return null;
  const linhas = olhos.map((x, i) => {
    const nome = i ? 'OE' : 'OD';
    const q = x.match(NUM) || [];
    if (q.length !== 1 && q.length !== 3) return null;
    let s = `${nome} ${dioptria(ler(q[0], `${nome}: esférico`))}`;
    if (q.length === 3) {
      const cil = ler(q[1], `${nome}: cilindro`, -1);
      if (!/^\d+$/.test(q[2]) || +q[2] > 180) avisos.push(`${nome}: eixo ${q[2]} fora de 0 a 180`);
      if (cil) s += ` ${dioptria(cil)} x ${+q[2]}°`;
    }
    return s;
  });
  if (linhas.includes(null)) return null;
  return { texto: [...linhas, adicao].filter(Boolean).join('    '), avisos: [...new Set(avisos)] };
}

export const pareceGrau = (s) => /[+-]\s*\d|\d{3}|\bO\.?[DE]\b.*\d/i.test(s);

/* ---------- Mudanças pedidas à IA ---------- */
// O grau do EyeNote vai para a IA como marca: ela pode mantê-lo ou tirá-lo, nunca reescrevê-lo.
export function camposParaIA(texto, rx) {
  const r = {};
  for (const [id, c] of Object.entries(lerCampos(texto))) r[id] = id === 'cd' && rx ? c.valor.replace(rx, () => MARCA_RX) : c.valor;
  return r;
}

// Aplica só o que não mudou enquanto a IA pensava. Devolve também o que ficou de fora.
export function aplicarMudancas(texto, enviados, mudancas, rx) {
  const aplicados = [];
  const pulados = [];
  let t = texto;
  for (const { id, texto: valor } of mudancas) {
    if (!(id in enviados)) continue;
    const atual = camposParaIA(t, rx)[id];
    if (atual !== enviados[id] || (!enviados[id].includes(MARCA_RX) && valor.includes(MARCA_RX))) { pulados.push(id); continue; }
    t = trocarCampo(t, id, valor.trim().replace(MARCA_RX, () => rx).replaceAll(MARCA_RX, ''));
    aplicados.push(id);
  }
  return { texto: t, aplicados, pulados };
}
