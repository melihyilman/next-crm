import type { DatabaseSync } from 'node:sqlite';
import { findById, listDueForSync, listLeads, markFailed, markSent, recordSyncFailure, setPendingNote } from '../leads/repository.ts';
import type { Lead } from '../leads/repository.ts';
import { now } from '../shared/clock.ts';
import { log } from '../shared/log.ts';
import { appError, err, ok } from '../shared/result.ts';
import type { Result } from '../shared/result.ts';
import { callHasat, pushLead } from './hasat-client.ts';
import type { CrmSettings } from './hasat-client.ts';

const BATCH_SIZE = 20;
export const MAX_ATTEMPTS = 5;

export type SyncWorker = { stop: () => void };

const locks = new WeakMap<DatabaseSync, Map<string, Promise<unknown>>>();
const waits = new WeakMap<DatabaseSync, Map<string, { w: number; c: number; ms: number }>>();
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function withLock<T>(db: DatabaseSync, k: string, fn: () => Promise<T>): Promise<T> {
  let m = locks.get(db);
  if (!m) locks.set(db, (m = new Map()));
  const cur = m.get(k) as Promise<T> | undefined;
  if (cur) return cur;
  const p = fn().finally(() => m!.delete(k));
  return (m.set(k, p), p);
}

function waitLeft(db: DatabaseSync, u: string): number {
  const k = u.replace(/\/+$/, ''), s = waits.get(db)?.get(k);
  if (!s) return 0;
  const dt = Math.max(0, Date.now() - s.w, now().getTime() - s.c);
  return dt >= s.ms ? (waits.get(db)?.delete(k), 0) : s.ms - dt;
}

function blockFor(db: DatabaseSync, u: string, ms: number): void {
  if (ms <= waitLeft(db, u)) return;
  let m = waits.get(db);
  if (!m) waits.set(db, (m = new Map()));
  m.set(u.replace(/\/+$/, ''), { w: Date.now(), c: now().getTime(), ms });
}

export async function syncPendingLeads(db: DatabaseSync, settings: CrmSettings): Promise<Result<number>> {
  if (waitLeft(db, settings.crmUrl) > 0) return ok(0);
  const due = listDueForSync(db, BATCH_SIZE);
  if (!due.ok) {
    log.warn('sync.tick_skipped', { code: due.error.code, reason: due.error.message });
    return due;
  }
  let sent = 0;
  for (const lead of due.value) {
    if (waitLeft(db, settings.crmUrl) > 0) break;
    const out = await pushOne(db, settings, lead.id);
    if (out.ok && out.value.sent) sent += 1;
    if (out.ok && out.value.rl) break;
  }
  return ok(sent);
}

export function startSyncWorker(db: DatabaseSync, settings: CrmSettings, intervalMs: number): SyncWorker {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await syncPendingLeads(db, settings);
    } finally {
      running = false;
    }
  }, intervalMs);
  return { stop: () => clearInterval(timer) };
}

export function pushOne(db: DatabaseSync, s: CrmSettings, id: string, reset = false): Promise<Result<{ sent: boolean; rl?: number }>> {
  return withLock(db, `p:${id}`, async () => {
    let f = findById(db, id);
    if (!f.ok || !f.value || !f.value.consent) return f.ok ? ok({ sent: false }) : f;
    if (f.value.crm_status === 'sent' && f.value.crm_id) return ok({ sent: true });
    if (reset && (f.value.crm_status === 'failed' || !f.value.crm_id)) {
      setPendingNote(db, id, f.value.crm_last_error, true, now());
      f = findById(db, id);
      if (!f.ok || !f.value) return f.ok ? ok({ sent: false }) : f;
    }
    const w = waitLeft(db, s.crmUrl);
    if (w > 0) return (setPendingNote(db, id, `Hasat 429 (${Math.ceil(w / 1000)} sn)`, false, now()), ok({ sent: false, rl: w }));
    const p = await pushLead(s, f.value);
    if (p.ok) return ok({ sent: markSent(db, id, p.value.crmId, now()).ok });
    if (p.error.code === 'crm_rate_limited') {
      const ms = p.error.retryMs ?? 5000;
      return (blockFor(db, s.crmUrl, ms), setPendingNote(db, id, p.error.message, false, now()), ok({ sent: false, rl: ms }));
    }
    log.warn('crm.push_failed', { lead: id, code: p.error.code, error: p.error.message });
    if (p.error.permanent) markFailed(db, id, p.error.message, now());
    else recordSyncFailure(db, id, p.error.message, MAX_ATTEMPTS, now());
    return ok({ sent: false });
  });
}

export async function retryLead(db: DatabaseSync, s: CrmSettings, id: string): Promise<Result<Lead>> {
  const f = findById(db, id);
  if (!f.ok || !f.value) return f.ok ? err(appError('not_found', 'Talep yok')) : f;
  if (!f.value.consent) return err(appError('validation', 'Açık rıza yok'));
  if (f.value.crm_status === 'sent' && f.value.crm_id) return ok(f.value);
  return withLock(db, `r:${id}`, async () => {
    const w = waitLeft(db, s.crmUrl);
    if (w > 0 && w <= 2500) await sleep(w + 30);
    const out = await pushOne(db, s, id, true);
    if (out.ok && !out.value.sent && out.value.rl && out.value.rl <= 2500) {
      await sleep(out.value.rl + 30);
      await pushOne(db, s, id, true);
    }
    const cur = findById(db, id);
    return !cur.ok ? cur : cur.value ? ok(cur.value) : err(appError('not_found', 'Talep yok'));
  });
}

export function reconcileCrm(db: DatabaseSync, s: CrmSettings): Promise<Result<{ ok: true; total_crm: number; marked_sent: number; demoted: number }>> {
  return withLock(db, 'reconcile', async () => {
    const byRef = new Map<string, string>();
    let cur = '', total = 0;
    do {
      let b: Record<string, unknown> | null = null;
      for (let i = 0; i <= 3 && !b; i++) {
        const w = waitLeft(db, s.crmUrl);
        if (w > 5000) return err(appError('crm_rate_limited', 'Hasat 429'));
        if (w > 0) await sleep(w + 30);
        const r = await callHasat(s, `/v1/leads?limit=50${cur ? `&cursor=${encodeURIComponent(cur)}` : ''}`);
        if (r.ok) b = r.value;
        else if (r.error.code === 'crm_rate_limited') {
          const ms = r.error.retryMs ?? 5000;
          blockFor(db, s.crmUrl, ms);
          if (ms > 5000 || i === 3) return err(appError('crm_rate_limited', r.error.message));
          await sleep(ms + 30);
        } else return err(appError(r.error.code, r.error.message));
      }
      if (!b || !Array.isArray(b.data)) return err(appError('crm_error', 'Liste hatası'));
      total += b.data.length;
      for (const x of b.data as Record<string, unknown>[]) {
        if (x && typeof x.id === 'string' && typeof x.external_ref === 'string' && !byRef.has(x.external_ref)) byRef.set(x.external_ref, x.id);
      }
      cur = typeof b.next_cursor === 'string' && b.next_cursor !== '0' ? b.next_cursor : '';
    } while (cur);
    const local = listLeads(db);
    if (!local.ok) return local;
    const at = now();
    let marked = 0, demoted = 0;
    for (const l of local.value) {
      const cid = byRef.get(l.id);
      if (cid && l.consent && (l.crm_status !== 'sent' || l.crm_id !== cid || l.crm_last_error !== null)) (markSent(db, l.id, cid, at), marked++);
      else if (!cid && l.crm_status === 'sent') {
        const m = "Hasat CRM'de kayıt yok";
        (l.consent ? setPendingNote(db, l.id, m, true, at) : markFailed(db, l.id, m, at), demoted++);
      }
    }
    return ok({ ok: true, total_crm: total, marked_sent: marked, demoted });
  });
}
