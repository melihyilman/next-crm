import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAfterHours, sortLeads } from '../apps/web/public/admin-sort.js';
import { closingMessage, nextReply, startConversation } from '../apps/web/public/chatbot.js';

function converse(inputs: string[]) {
  let { state } = startConversation();
  let last: ReturnType<typeof nextReply> | undefined;
  for (const input of inputs) {
    last = nextReply(state, input);
    state = last.state;
  }
  return last;
}

test('sohbet botu bütün adımlardan sonra talebi hazırlar', () => {
  const result = converse(['Deniz Tunç', 'deniz.tunc@pelikan.example', 'geç', 'Pelikan', 'Servis randevusu', 'hayır', 'evet']);
  assert.equal(result?.done, true);
  assert.deepEqual(result?.lead, {
    name: 'Deniz Tunç',
    email: 'deniz.tunc@pelikan.example',
    phone: null,
    company: 'Pelikan',
    message: 'Servis randevusu',
    urgent: false,
    consent: true,
  });
});

test('sohbet botu anlaşılmayan evet/hayır cevabında soruyu yineler', () => {
  const result = converse(['Deniz Tunç', 'deniz.tunc@pelikan.example', 'geç', 'geç', 'Pompa arızası', 'belki']);
  assert.equal(result?.done, false);
  assert.equal(result?.state.step, 'urgent');
});

test('yönetici listesinde yanıt süresi yakın olan acil talep üstte', () => {
  const leads = [
    { id: 'a', urgent: false, created_at: '2026-10-27T07:00:00.000Z' },
    { id: 'b', urgent: true, created_at: '2026-10-27T07:00:00.000Z' },
  ];
  assert.deepEqual(sortLeads(leads).map((l: { id: string }) => l.id), ['b', 'a']);
});

test('kapanış mesajı saat diliminden bağımsız İstanbul mesaisini kullanır', () => {
  const de = closingMessage(new Date('2026-10-26T16:00:00.000Z')); // Pazartesi 17:00 CET = 19:00 İstanbul
  assert.ok(de.includes('mesai dışındayız') && de.includes('Salı'));
  const fri = closingMessage(new Date('2026-10-23T15:30:00.000Z')); // Cuma 18:30 İstanbul
  assert.ok(fri.includes('mesai dışındayız') && fri.includes('Pazartesi'));
  const morning = closingMessage(new Date('2026-10-27T05:30:00.000Z')); // Salı 08:30 İstanbul
  assert.ok(morning.includes('mesai dışındayız') && morning.includes('Salı'));
  assert.equal(closingMessage(new Date('2026-10-27T06:15:00.000Z')).includes('mesai dışı'), false);
});

test('T2: acil ve mesai dışı talepler üstte gruplanır, grup içi sıra korunur', () => {
  const leads = [
    { id: 'n', urgent: false, created_at: '2026-10-27T07:00:00.000Z' },
    { id: 'm', urgent: false, created_at: '2026-10-27T17:00:00.000Z' },
    { id: 'a', urgent: true, created_at: '2026-10-28T07:00:00.000Z' },
  ];
  assert.equal(isAfterHours('2026-10-27T17:00:00.000Z'), true);
  assert.deepEqual(sortLeads(leads).map((l: { id: string }) => l.id), ['a', 'm', 'n']);
});
