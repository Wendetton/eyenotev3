// node --test src/utils/medication.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CATALOG, autoInstruction, buildInstruction, buildMedicationEntries, medicationSummary,
  needsTwoCopies, normalizeCatalog, normalizeItem, toSelection,
} from './medication.js';

test('redação do modo de uso segue os modelos da clínica', () => {
  const colirio = { name: 'X', form: 'colirio', eye: 'OD', freq: 4, duration: 'dias', days: 7 };
  assert.equal(autoInstruction(colirio), 'Pingar 01 gota em olho direito a cada 4 horas por 07 dias.');
  assert.equal(autoInstruction({ ...colirio, duration: 'continuo' }), 'Pingar 01 gota em olho direito a cada 4 horas - Uso Contínuo.');
  assert.equal(autoInstruction({ ...colirio, duration: 'irritacao' }), 'Pingar 01 gota em olho direito a cada 4 horas em caso de irritação ocular.');
  assert.equal(autoInstruction({ ...colirio, form: 'pomada', freq: 8 }), 'Aplicar em olho direito a cada 8 horas por 07 dias.');
  assert.equal(autoInstruction({ ...colirio, eye: 'AO', freq: 1, duration: 'dias', days: 1 }), 'Pingar 01 gota em ambos os olhos a cada 1 hora por 01 dia.');
  assert.equal(autoInstruction({ ...colirio, eye: 'OE', freq: 24, duration: 'dias', days: 30 }), 'Pingar 01 gota em olho esquerdo uma vez ao dia por 30 dias.');
  assert.equal(autoInstruction({ ...colirio, form: 'pomada', freq: 'noite', duration: 'livre' }), 'Aplicar em olho direito à noite, ao deitar.');
  assert.equal(autoInstruction({ form: 'outro', text: ' Fazer a higienização dos cílios diariamente. ' }), 'Fazer a higienização dos cílios diariamente.');
});

test('texto escrito à mão vence o automático; nulo volta ao automático', () => {
  const item = toSelection(DEFAULT_CATALOG[0]);
  assert.equal(buildInstruction(item), autoInstruction(item));
  assert.equal(buildInstruction({ ...item, customText: ' Pingar 02 gotas. ' }), 'Pingar 02 gotas.');
  assert.equal(buildInstruction({ ...item, customText: '' }), '');
});

test('dados estranhos do banco viram itens válidos', () => {
  const m = normalizeItem({ name: ' Teste ', form: 'xarope', eye: 'ZZ', freq: 5, duration: '?', days: 9999, twoCopies: 1 });
  assert.deepEqual(
    { name: m.name, form: m.form, eye: m.eye, freq: m.freq, duration: m.duration, days: m.days, twoCopies: m.twoCopies },
    { name: 'Teste', form: 'colirio', eye: 'AO', freq: 4, duration: 'dias', days: 7, twoCopies: true },
  );
  assert.ok(m.id);
  assert.deepEqual(normalizeCatalog('lixo'), []);
  assert.equal(normalizeCatalog([{ name: '  ' }, { name: 'A' }]).length, 1);
  assert.equal(new Set(DEFAULT_CATALOG.map((x) => x.id)).size, DEFAULT_CATALOG.length);
  assert.deepEqual(normalizeCatalog(DEFAULT_CATALOG), DEFAULT_CATALOG);
});

test('itens da receita, duas vias e resumo para o prontuário', () => {
  const items = [toSelection(DEFAULT_CATALOG[0]), { ...toSelection({ name: '' }) }, toSelection({ name: 'Tobrex', twoCopies: true })];
  assert.deepEqual(buildMedicationEntries(items).map((e) => e.name), ['Hyabak', 'Tobrex']);
  assert.equal(medicationSummary(items), 'Hyabak; Tobrex');
  assert.equal(needsTwoCopies(items), true);
  assert.equal(needsTwoCopies(items.slice(0, 1)), false);
});
