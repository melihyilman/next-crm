import type { DatabaseSync } from 'node:sqlite';
import { findById, insertCrmEvent, markSent } from '../leads/repository.ts';
import { now } from '../shared/clock.ts';
import { log } from '../shared/log.ts';
import { appError, err, ok } from '../shared/result.ts';
import type { Result } from '../shared/result.ts';

type CrmEvent = {
  id: string;
  type: string;
  data: { id: string; external_ref: string | null };
};

function parseEvent(body: unknown): Result<CrmEvent> {
  const event = body as Partial<CrmEvent> | null;
  if (!event || typeof event.id !== 'string' || typeof event.type !== 'string') {
    return err(appError('validation', 'Webhook gövdesi tanınmadı'));
  }
  const data = event.data as Partial<CrmEvent['data']> | undefined;
  if (!data || typeof data.id !== 'string') return err(appError('validation', 'Webhook data.id eksik'));
  return ok({ id: event.id, type: event.type, data: { id: data.id, external_ref: data.external_ref ?? null } });
}

export function handleCrmWebhook(db: DatabaseSync, body: unknown): Result<{ leadId: string | null }> {
  const parsed = parseEvent(body);
  if (!parsed.ok) return parsed;
  const event = parsed.value;
  if (event.type !== 'lead.created' || !event.data.external_ref) return ok({ leadId: null });

  const found = findById(db, event.data.external_ref);
  if (!found.ok) return found;
  if (!found.value) return ok({ leadId: null });
  const lead = found.value;

  const at = now();
  const recorded = insertCrmEvent(db, event.id, lead.id, event.type, at);
  if (!recorded.ok) {
    if (recorded.error.code === 'SQLITE_CONSTRAINT') return ok({ leadId: lead.id });
    log.warn('crm.webhook_failed', { event: event.id, lead: lead.id, code: recorded.error.code });
    return recorded;
  }
  if (!lead.consent) return ok({ leadId: lead.id });
  const saved = markSent(db, lead.id, event.data.id, at);
  if (!saved.ok) return saved;
  log.info('crm.webhook', { event: event.id, lead: lead.id, crm_id: event.data.id });
  return ok({ leadId: lead.id });
}
