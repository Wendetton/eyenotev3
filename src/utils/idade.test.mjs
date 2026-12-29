// node --test src/utils/idade.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { idadePorExtenso } from './idade.js';

test('idade no fuso da clínica, antes e depois do aniversário', () => {
  const em = (s) => new Date(s);
  assert.equal(idadePorExtenso('30/12/1964', em('2026-12-29T15:00:00Z')), '61 anos');
  assert.equal(idadePorExtenso('30/12/1964', em('2026-12-30T15:00:00Z')), '62 anos');
  assert.equal(idadePorExtenso('30/12/1964', em('2026-12-30T01:00:00Z')), '61 anos'); // ainda dia 29 no Brasil
  assert.equal(idadePorExtenso('15/11/2026', em('2026-12-29T15:00:00Z')), '1 mês');
  assert.equal(idadePorExtenso('20/04/2025', em('2026-12-29T15:00:00Z')), '20 meses');
  assert.equal(idadePorExtenso('20/12/2024', em('2026-12-29T15:00:00Z')), '2 anos');
});
test('data ausente ou absurda não vira idade', () => {
  for (const x of [null, '', '1964-12-30', '00/00/0000', '30/12/2030', '01/01/1800']) assert.equal(idadePorExtenso(x, new Date('2026-12-29T15:00:00Z')), '', String(x));
});
