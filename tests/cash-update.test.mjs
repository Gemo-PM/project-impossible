import test from 'node:test';
import assert from 'node:assert/strict';
import { guessCat, commonNotes, smallSpend, cashGap } from '../src/plan.js';

test('guessCat reads everyday notes', () => {
  assert.equal(guessCat('Jeep pauwi'), 'fare');
  assert.equal(guessCat('candy'), 'food');
  assert.equal(guessCat('Tubig'), 'food');
  assert.equal(guessCat('load 50'), 'load');
  assert.equal(guessCat('gamot'), 'health');
  assert.equal(guessCat('random thing'), null);
  assert.equal(guessCat(''), null);
});

test('smallSpend counts centavos and ignores big items', () => {
  const t = (amount, occurred_on, note) => ({ kind: 'expense', amount, occurred_on, note, category: 'food' });
  const txs = [t(0.5, '2026-12-15', 'Candy'), t(13, '2026-12-15', 'Jeep'), t(13, '2026-12-14', 'Jeep'), t(500, '2026-12-15', 'Grocery'),
    t(20, '2026-11-30', 'Tubig'), { kind: 'income', amount: 10, occurred_on: '2026-12-15' }];
  const s = smallSpend(txs, new Date(2026, 11, 15));
  assert.deepEqual(s.today, { count: 2, total: 13.5 });
  assert.deepEqual(s.month, { count: 3, total: 26.5 });
  assert.deepEqual(s.top[0], { note: 'Jeep', total: 26 });
});

test('commonNotes ranks the notes used most', () => {
  const t = (note, d) => ({ kind: 'expense', amount: 10, occurred_on: d, note, category: 'food' });
  const r = commonNotes([t('Kape', '2026-12-01'), t('kape', '2026-12-02'), t('Jeep', '2026-12-03'), { ...t('Big', '2026-12-03'), amount: 900 }]);
  assert.equal(r[0].note, 'kape');
  assert.equal(r[0].n, 2);
  assert.equal(r.length, 2);
});

test('cashGap turns a cash count into one entry', () => {
  assert.deepEqual(cashGap(500, 437.25), { kind: 'expense', amount: 62.75 });
  assert.deepEqual(cashGap(100, 120), { kind: 'income', amount: 20 });
  assert.equal(cashGap(100, 100), null);
});
