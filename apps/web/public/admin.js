import { isAfterHours, sortLeads } from './admin-sort.js';

const tbody = document.querySelector('#leads tbody');
const summary = document.querySelector('#summary');
const [qEl, urgEl, dayEl] = ['#q', '#urg', '#day'].map((s) => document.querySelector(s));
const when = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' });
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' });
const CRM = { pending: ['Bekliyor', 'pending'], sent: ['Gönderildi', 'sent'], failed: ['Hata', 'urgent'] };
let all = [], note = '';

function cell(text, className) {
  const td = document.createElement('td');
  td.textContent = text;
  if (className) td.className = className;
  return td;
}

function badge(text, kind) {
  const span = document.createElement('span');
  span.className = `badge ${kind}`;
  span.textContent = text;
  return span;
}

function refresh() {
  const q = (qEl?.value ?? '').trim().toLocaleLowerCase('tr');
  render(sortLeads(all).filter((l) =>
    (!q || (l.email ?? '').toLocaleLowerCase('tr').includes(q) || (l.company ?? '').toLocaleLowerCase('tr').includes(q)) &&
    (!urgEl?.checked || l.urgent) && (!dayEl?.value || dayFmt.format(new Date(l.created_at)) === dayEl.value),
  ));
}

function render(leads) {
  const nowMs = Date.now();
  tbody.replaceChildren(
    ...leads.map((lead) => {
      const tr = document.createElement('tr');
      const flags = cell(''), crm = cell(''), act = cell('');
      if (lead.urgent) flags.append(badge('Acil', 'urgent'));
      if (isAfterHours(lead.created_at)) flags.append(badge('Mesai dışı', 'after'));
      if (Date.parse(lead.respond_by) < nowMs) flags.append(badge('Süresi geçti', 'late'));
      const [lbl, knd] = CRM[lead.crm_status] ?? CRM.pending;
      crm.append(badge(lbl, knd));
      if (lead.crm_last_error) crm.append(Object.assign(document.createElement('div'), { className: 'crm-err', textContent: lead.crm_last_error }));
      if (lead.consent && lead.crm_status !== 'sent') {
        const btn = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Yeniden dene' });
        btn.onclick = async () => {
          btn.disabled = true;
          const r = await fetch(`/api/leads/${encodeURIComponent(lead.id)}/retry`, { method: 'POST' });
          const b = await r.json().catch(() => ({}));
          if (!r.ok) note = b.error?.message ?? `HTTP ${r.status}`;
          else { all = all.map((x) => (x.id === b.id ? b : x)); note = b.crm_status === 'sent' ? `Gönderildi (${b.crm_id})` : (b.crm_last_error || 'Kuyrukta'); }
          refresh();
        };
        act.append(btn);
      }
      tr.append(
        cell(when.format(new Date(lead.created_at))),
        cell(lead.name),
        cell(lead.email),
        cell(lead.company ?? '–'),
        cell(lead.messages.at(-1) ?? '', 'message'),
        flags,
        cell(when.format(new Date(lead.respond_by))),
        crm,
        act,
      );
      return tr;
    }),
  );
  summary.textContent = `${leads.length} talep${note ? ` · ${note}` : ''}`;
}

async function load() {
  try {
    const res = await fetch('/api/leads');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { leads } = await res.json();
    all = leads;
    refresh();
  } catch (e) {
    summary.textContent = `Talepler yüklenemedi (${e.message}).`;
  }
}

document.querySelector('#refresh').addEventListener('click', () => { note = ''; void load(); });
document.querySelector('#reconcile')?.addEventListener('click', async () => {
  const r = await fetch('/api/crm/reconcile', { method: 'POST' });
  const b = await r.json().catch(() => ({}));
  note = r.ok ? `Mutabakat: CRM ${b.total_crm}, eşitlenen ${b.marked_sent}, kuyruğa alınan ${b.demoted}` : (b.error?.message ?? `HTTP ${r.status}`);
  await load();
});
for (const el of [qEl, urgEl, dayEl]) el?.addEventListener(el === qEl ? 'input' : 'change', refresh);
void load();
