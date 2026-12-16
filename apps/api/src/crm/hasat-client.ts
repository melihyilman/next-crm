import type { Lead } from '../leads/repository.ts';
import { log } from '../shared/log.ts';
import { appError, err, ok } from '../shared/result.ts';
import type { AppError, Result } from '../shared/result.ts';

export type CrmSettings = { crmUrl: string; crmApiKey: string };
export type PushResult = { crmId: string | null; status: number };
export type CrmError = AppError & { retryMs?: number; permanent?: boolean };

const REQUEST_TIMEOUT_MS = 2000;

export function toHasatPayload(lead: Lead): Record<string, unknown> {
  return {
    external_ref: lead.id,
    full_name: lead.name,
    email: lead.email,
    phone: lead.phone,
    company: lead.company,
    note: lead.messages.join('\n\n'),
    priority: lead.urgent ? 'high' : 'normal',
    due_at: lead.respond_by,
  };
}

function describe(e: unknown): string {
  const cause = (e as { cause?: unknown }).cause;
  if (cause instanceof Error) return cause.message;
  return e instanceof Error ? e.message : String(e);
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  try {
    const body = await res.json();
    return typeof body === 'object' && body !== null ? body : {};
  } catch {
    return {};
  }
}

function failStatus(res: Response, body: Record<string, unknown>): CrmError {
  if (res.status === 429) {
    const sec = Math.max(1, Number(res.headers.get('retry-after')) || 5);
    return { code: 'crm_rate_limited', message: `Hasat 429 (${sec} sn)`, retryMs: Math.ceil(sec * 1000) };
  }
  if (res.status >= 500) return appError('crm_unavailable', `Hasat CRM ${res.status}`);
  if (res.status === 400 || res.status === 422) {
    return { code: 'crm_validation', message: typeof body.message === 'string' ? body.message : `Hasat ${res.status}`, permanent: true };
  }
  return appError('crm_error', `Hasat CRM ${res.status}`);
}

export async function pushLead(settings: CrmSettings, lead: Lead): Promise<Result<PushResult, CrmError>> {
  let res: Response;
  try {
    res = await fetch(`${settings.crmUrl}/v1/leads`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${settings.crmApiKey}`,
        'idempotency-key': lead.id,
      },
      body: JSON.stringify(toHasatPayload(lead)),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (e) {
    return err(appError('crm_unreachable', describe(e)));
  }
  const body = res.status >= 500 || res.status === 429 ? {} : await readJson(res);
  if (!res.ok) return err(failStatus(res, body));
  const crmId = typeof body.id === 'string' && body.id ? body.id : null;
  if (!crmId) return err(appError('crm_error', 'Hasat id eksik'));
  log.info('crm.push', { lead: lead.id, status: res.status, crm_id: crmId });
  return ok({ crmId, status: res.status });
}

export async function callHasat(s: CrmSettings, path: string): Promise<Result<Record<string, unknown>, CrmError>> {
  try {
    const res = await fetch(`${s.crmUrl}${path}`, { headers: { authorization: `Bearer ${s.crmApiKey}` }, signal: AbortSignal.timeout(5000) });
    const body = res.status >= 500 || res.status === 429 ? {} : await readJson(res);
    return res.ok ? ok(body) : err(failStatus(res, body));
  } catch (e) {
    return err(appError('crm_unreachable', describe(e)));
  }
}
