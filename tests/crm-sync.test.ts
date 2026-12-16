import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { syncPendingLeads } from '../apps/api/src/crm/sync-worker.ts';
import { handleCrmWebhook } from '../apps/api/src/crm/webhook.ts';
import { openDatabase } from '../apps/api/src/db.ts';
import { createApp } from '../apps/api/src/http/server.ts';
import { submitLead } from '../apps/api/src/leads/intake.ts';
import { findById, markSent } from '../apps/api/src/leads/repository.ts';
import { createHasatServer } from '../mock-crm/server.ts';
import { freshDb, sampleLead, setNow } from './helpers.ts';

const crm = createHasatServer({ apiKey: 'test-key', webhookUrl: null, testMode: true, chaos: false });
let crmUrl = '';

before(async () => {
  await new Promise<void>((resolve) => crm.listen(0, '127.0.0.1', resolve));
  crmUrl = `http://127.0.0.1:${(crm.address() as AddressInfo).port}`;
});
after(() => {
  crm.closeAllConnections();
  crm.close();
});
beforeEach(async () => {
  setNow('2026-10-27T10:00:00.000Z');
  await fetch(`${crmUrl}/__test/reset`, { method: 'POST' });
});

async function crmRecords(): Promise<{ id: string; email: string }[]> {
  const res = await fetch(`${crmUrl}/__test/records`);
  return (await res.json()).records;
}

test('onaylı talep CRM\'e gönderilir ve crm_id kaydedilir', async () => {
  const db = freshDb();
  const created = submitLead(db, sampleLead);
  assert.ok(created.ok);
  const synced = await syncPendingLeads(db, { crmUrl, crmApiKey: 'test-key' });
  assert.ok(synced.ok);
  const records = await crmRecords();
  assert.equal(records.length, 1);
  const lead = findById(db, created.value.lead.id);
  assert.ok(lead.ok && lead.value);
  assert.equal(lead.value.crm_status, 'sent');
  assert.equal(lead.value.crm_id, records[0].id);
});

test('CRM\'e ulaşılamazsa talep bekliyor durumunda kalır ve hata kaydedilir', async () => {
  const db = freshDb();
  const created = submitLead(db, sampleLead);
  assert.ok(created.ok);
  await syncPendingLeads(db, { crmUrl: 'http://127.0.0.1:9', crmApiKey: 'test-key' });
  const lead = findById(db, created.value.lead.id);
  assert.ok(lead.ok && lead.value);
  assert.equal(lead.value.crm_status, 'pending');
  assert.equal(lead.value.crm_attempts, 1);
  assert.ok(lead.value.crm_last_error);
});

test('rıza vermeyen talep CRM\'e gönderilmez', async () => {
  const db = freshDb();
  submitLead(db, { ...sampleLead, consent: false });
  await syncPendingLeads(db, { crmUrl, crmApiKey: 'test-key' });
  assert.equal((await crmRecords()).length, 0);
});

test('yinelenen webhook talebi failed yapmaz ve dosya DB WAL/busy_timeout ile açılır', () => {
  const db = freshDb();
  const c = submitLead(db, sampleLead);
  assert.ok(c.ok);
  const evt = { id: 'evt_1', type: 'lead.created', data: { id: 'hl_1', external_ref: c.value.lead.id } };
  assert.ok(handleCrmWebhook(db, evt).ok && handleCrmWebhook(db, evt).ok);
  const l = findById(db, c.value.lead.id);
  assert.ok(l.ok && l.value?.crm_status === 'sent' && l.value.crm_id === 'hl_1');
  const dir = mkdtempSync(join(tmpdir(), 'nr-'));
  try {
    const fdb = openDatabase(join(dir, 't.db'));
    assert.ok(fdb.ok);
    assert.equal((fdb.value.prepare('PRAGMA busy_timeout').get() as { timeout: number }).timeout, 5000);
    assert.equal((fdb.value.prepare('PRAGMA journal_mode').get() as { journal_mode: string }).journal_mode, 'wal');
    fdb.value.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const post = (u: string, b?: unknown) =>
  fetch(u, { method: 'POST', headers: b ? { 'content-type': 'application/json' } : {}, body: b ? JSON.stringify(b) : undefined });

test('429, dropResponses, 422, T1 retry/reconcile ve T3 anlık aktarım çalışır', async () => {
  const db = freshDb(), cfg = { crmUrl, crmApiKey: 'test-key' };
  const add = (p = {}) => { const r = submitLead(db, { ...sampleLead, ...p }); assert.ok(r.ok); return r.value.lead; };
  const get = (id: string) => { const r = findById(db, id); assert.ok(r.ok && r.value); return r.value; };

  const l1 = add();
  add({ email: 'b@p.example' });
  await post(`${crmUrl}/__test/config`, { force429: { count: 1, retryAfter: 10 } });
  await syncPendingLeads(db, cfg);
  assert.equal(get(l1.id).crm_status, 'pending');
  await syncPendingLeads(db, cfg);
  assert.equal((await (await fetch(`${crmUrl}/__test/requests`)).json()).requests.length, 1);

  setNow('2026-10-27T10:00:15.000Z');
  await post(`${crmUrl}/__test/config`, { dropResponses: 1 });
  await syncPendingLeads(db, cfg);
  await syncPendingLeads(db, cfg);
  assert.equal((await crmRecords()).length, 2);

  const l3 = add({ email: 'c@p.example' });
  await post(`${crmUrl}/__test/config`, { failCreates: { status: 422, message: 'Hatalı', count: 1 } });
  await syncPendingLeads(db, cfg);
  assert.equal(get(l3.id).crm_status, 'failed');

  const ok1 = add({ email: 'd@p.example' }), no1 = add({ email: 'no@p.example', consent: false });
  const app = createApp({ db, crm: cfg, instantSync: true });
  await new Promise<void>((r) => app.listen(0, '127.0.0.1', r));
  const api = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  try {
    assert.equal((await post(`${api}/api/leads/ld_yok/retry`)).status, 404);
    assert.equal((await post(`${api}/api/leads/${no1.id}/retry`)).status, 400);
    await post(`${crmUrl}/__test/config`, { force429: { count: 1, retryAfter: 1 } });
    const [r1, r2] = await Promise.all([post(`${api}/api/leads/${ok1.id}/retry`), post(`${api}/api/leads/${ok1.id}/retry`)]);
    assert.ok(r1.status === 200 && (await r2.json()).crm_status === 'sent' && (await crmRecords()).length === 3);

    const pend = add({ email: 'v@p.example' }), ghost = add({ email: 'g@p.example' });
    markSent(db, ghost.id, 'hl_x', new Date('2026-10-27T10:00:00.000Z'));
    await post(`${crmUrl}/__test/config`, { maxPageSize: 2, rateLimit: { limit: 2, windowMs: 300 } });
    const rec = await (await post(`${crmUrl}/__test/records`, { full_name: 'A', email: 'v@p.example', external_ref: pend.id })).json();
    assert.equal((await post(`${api}/api/crm/reconcile`)).status, 200);
    assert.ok(get(pend.id).crm_id === rec.id && get(ghost.id).crm_status !== 'sent' && get(ghost.id).crm_last_error);

    await post(`${crmUrl}/__test/reset`);
    assert.equal((await post(`${api}/api/leads`, { ...sampleLead, email: 'anlik@p.example' })).status, 201);
    for (let i = 0; i < 20 && (await crmRecords()).length === 0; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal((await crmRecords()).length, 1);
  } finally {
    app.closeAllConnections();
    app.close();
  }
});
