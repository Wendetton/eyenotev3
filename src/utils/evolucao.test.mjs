// node --test src/utils/evolucao.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as e from './evolucao.js';

const v = (t, id) => e.lerCampos(t)[id]?.valor;

test('lê todos os campos do modelo', () => {
  const c = e.lerCampos(e.MODELO);
  assert.deepEqual(Object.keys(c), Object.keys(e.CAMPOS));
  assert.equal(c.hp.valor, 'NEGA'); assert.equal(c.oc.valor, ''); assert.equal(c.biod.valor, 'SEM ALT'); assert.equal(c.te.valor, '12');
  assert.equal(c.cd.valor, e.LINHA_RX);
});
test('trocar um campo não mexe no resto, mesmo depois de esvaziado', () => {
  for (const id of Object.keys(e.CAMPOS)) {
    const vazio = e.trocarCampo(e.MODELO, id, '');
    const t = e.trocarCampo(vazio, id, 'X\nY');
    assert.equal(v(t, id), 'X\nY', id);
    assert.deepEqual(e.camposAlterados(e.MODELO, t), [id]);
    assert.equal(e.trocarCampo(t, id, v(e.MODELO, id)), e.MODELO, id);
  }
});
test('OD: e OE: escritos na queixa não confundem os exames', () => {
  const t = e.trocarCampo(e.MODELO, 'qp', 'DOR OD: 2 DIAS OE: BEM');
  assert.equal(v(t, 'avd'), '20/20'); assert.equal(v(t, 'qp'), 'DOR OD: 2 DIAS OE: BEM');
});
test('rótulo apagado some sem estragar os vizinhos', () => {
  const t = e.MODELO.replace('HOP: NEGA\n', '');
  assert.equal(v(t, 'hop'), undefined); assert.equal(v(t, 'hp'), 'NEGA'); assert.equal(e.trocarCampo(t, 'hop', 'X'), t);
});
test('pedaços remontam o texto e o HTML sai com o negrito do modelo', () => {
  const t = e.trocarCampo(e.MODELO, 'qp', 'BAV <2 ANOS> & DOR');
  assert.equal(e.partesDoTexto(t).map((p) => p.t).join(''), t);
  const h = e.evolucaoEmHtml(t);
  assert.ok(h.startsWith('<b>QP: BAV &lt;2 ANOS&gt; &amp; DOR<br><br>HP: NEGA<br>HOP: NEGA<br>ÓCULOS: <br><br>AV CC OD: 20/20 OE: 20/20<br><br>BIO<br>OD: </b>SEM ALT<b><br>OE: </b>SEM ALT<b><br><br>FO OD: </b>ESCV FISIO<b>'));
  assert.ok(h.endsWith('CONDUTA:<br>PRESCREVO RX / ORIENTO ADAPTAÇÃO</b>') && !h.includes('\n') && !h.includes('  '));
  // rascunho antigo, com o rótulo anterior, continua sendo lido
  assert.equal(e.lerCampos('QP: X\nÓCULOS EM USO: -1,00\nCONDUTA:\nY').oc.valor, '-1,00');
  assert.equal(h.replace(/<br>/g, '\n').replace(/<\/?b>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'), t);
});
test('sabe o que ainda é do modelo', () => {
  assert.equal(e.camposDoModelo(e.MODELO).length, 12);
  assert.ok(!e.camposDoModelo(e.trocarCampo(e.MODELO, 'td', '16')).includes('td'));
  assert.ok(!e.camposDoModelo(e.MODELO, ['hp']).includes('hp'));
});
test('grau do EyeNote entra, muda e sai da conduta', () => {
  const rx = e.textoRefracao({ rightEye: { esf: '+0.50', cil: '-0.75', eixo: '90' }, leftEye: { esf: '-1,25', cil: '0.00', eixo: '0' }, addition: { active: true, value: '+2.25' } });
  assert.equal(rx, 'OD: +0,50 -0,75 x 90°\nOE: -1,25\nADIÇÃO +2,25 AO');
  assert.equal(e.textoRefracao({ rightEye: { esf: '0.00', cil: '0.00', eixo: '0' }, leftEye: {} }), '');
  const com = e.aplicarRefracao(e.MODELO, '', rx).texto;
  assert.ok(com.endsWith(`${e.LINHA_RX}\n${rx}`));
  assert.ok(e.aplicarRefracao(com, rx, 'OD: -1,00\nOE: -1,00').texto.endsWith('ADAPTAÇÃO\nOD: -1,00\nOE: -1,00'));
  assert.equal(e.aplicarRefracao(com, rx, '').texto, e.MODELO);
  assert.equal(e.aplicarRefracao(com.replace('+0,50', '+0,75'), rx, 'OD: 0,00').ok, false);
  assert.deepEqual(e.aplicarRefracao(e.trocarCampo(com, 'cd', 'MANTER RX'), rx, 'OD: 0,00').ok, true);
});
test('organiza o grau dos óculos e nunca adivinha', () => {
  const g = (s) => e.organizarGrau(s);
  assert.equal(g('-125 -075 180 / -1 -050 170 ad 2').texto, 'OD -1,25 -0,75 x 180°    OE -1,00 -0,50 x 170°    AD +2,00');
  assert.equal(g('OD: -1,25 -0,75x180 OE: plano').texto, 'OD -1,25 -0,75 x 180°    OE 0,00');
  assert.equal(g('-6 -2 10 -650 -225 170 ad +2,25').texto, 'OD -6,00 -2,00 x 10°    OE -6,50 -2,25 x 170°    AD +2,25');
  assert.equal(g('AO -3').texto, 'OD -3,00    OE -3,00');
  for (const s of ['-1 -1', '-1,25 -0,75 180', 'não usa', '-1 / -2 só para longe']) assert.equal(g(s), null, s);
  assert.ok(g('1,25 / -1').avisos.length); assert.ok(g('-1,30 / -1').avisos.length); assert.ok(g('-1 -050 190 / -1').avisos.length);
  const pronto = g('-125 -075 180 / -1 ad 2').texto;
  assert.equal(g(pronto).texto, pronto);
});
test('a IA não altera o grau do EyeNote e não passa por cima do que foi digitado', () => {
  const rx = 'OD: -1,00\nOE: -1,00';
  const t = e.aplicarRefracao(e.MODELO, '', rx).texto;
  const env = e.camposParaIA(t, rx);
  assert.ok(env.cd.includes(e.MARCA_RX) && !env.cd.includes('-1,00'));
  const r = e.aplicarMudancas(t, env, [{ id: 'cd', texto: `${env.cd}\n\nRETORNO EM 6 MESES` }, { id: 'xx', texto: 'Z' }], rx);
  assert.ok(r.texto.endsWith(`${rx}\n\nRETORNO EM 6 MESES`)); assert.deepEqual(r.aplicados, ['cd']);
  const mexeu = e.aplicarMudancas(e.trocarCampo(t, 'hp', 'HAS'), env, [{ id: 'hp', texto: 'DM' }, { id: 'td', texto: '15' }], rx);
  assert.equal(v(mexeu.texto, 'hp'), 'HAS'); assert.equal(v(mexeu.texto, 'td'), '15'); assert.deepEqual(mexeu.pulados, ['hp']);
});

test('medicação impressa entra na conduta, é trocada na reimpressão e soma receitas diferentes', () => {
  const hyabak = { name: 'Hyabak', instruction: 'Pingar 01 gota em ambos os olhos a cada 4 horas - Uso Contínuo.' };
  const l1 = e.linhasMedicacao([hyabak], 'Retorno em 30 dias.');
  const t1 = e.textoMedicacao(l1);
  assert.equal(t1, 'PRESCREVO MEDICAÇÃO:\nHYABAK: PINGAR 01 GOTA EM AMBOS OS OLHOS A CADA 4 HORAS - USO CONTÍNUO.\nRETORNO EM 30 DIAS.');
  assert.equal(e.textoMedicacao([]), '');

  const r1 = e.aplicarMedicacao(e.MODELO, '', t1);
  assert.ok(r1.ok && r1.texto.endsWith(`PRESCREVO RX / ORIENTO ADAPTAÇÃO\n${t1}`));
  assert.equal(e.lerCampos(r1.texto).cd.valor, `PRESCREVO RX / ORIENTO ADAPTAÇÃO\n${t1}`);
  assert.deepEqual(e.aplicarMedicacao(r1.texto, t1, t1), { texto: r1.texto, ok: true });

  // Correção do mesmo colírio troca a linha; outro medicamento entra; a observação antiga fica.
  const l2 = e.juntarMedicacao(l1, e.linhasMedicacao([{ ...hyabak, instruction: 'Pingar 01 gota em olho direito a cada 6 horas.' }, { name: 'Epitezan', instruction: 'Aplicar à noite.' }]));
  assert.deepEqual(l2.map((l) => l.linha), ['HYABAK: PINGAR 01 GOTA EM OLHO DIREITO A CADA 6 HORAS.', 'EPITEZAN: APLICAR À NOITE.', 'RETORNO EM 30 DIAS.']);
  const r2 = e.aplicarMedicacao(r1.texto, t1, e.textoMedicacao(l2));
  assert.ok(r2.ok && !r2.texto.includes('4 HORAS') && r2.texto.split('PRESCREVO MEDICAÇÃO:').length === 2);

  // Conduta vazia, conduta apagada e trecho editado pelo médico.
  assert.equal(e.aplicarMedicacao('QP: X\nCONDUTA:\n', '', t1).texto, `QP: X\nCONDUTA:\n${t1}`);
  assert.equal(e.aplicarMedicacao('QP: X', '', t1).texto, `QP: X\n${t1}`);
  const editado = e.aplicarMedicacao('CONDUTA:\nHYABAK SE NECESSÁRIO', t1, 'PRESCREVO MEDICAÇÃO:\nEPITEZAN: X');
  assert.equal(editado.ok, false);
  assert.ok(editado.texto.endsWith('HYABAK SE NECESSÁRIO\nPRESCREVO MEDICAÇÃO:\nEPITEZAN: X'));
  // O grau do EyeNote continua sendo atualizado com a medicação depois dele.
  const comGrau = e.aplicarRefracao(r1.texto, '', 'OD: -1,00\nOE: -1,00');
  assert.ok(comGrau.ok && comGrau.texto.includes('ADAPTAÇÃO\nOD: -1,00\nOE: -1,00\nPRESCREVO MEDICAÇÃO:'));
});
