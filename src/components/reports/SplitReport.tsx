'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { ChevronDown, ChevronRight, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import ClientSelector from '@/components/ClientSelector';
import { useSelectedClient } from '@/components/SelectedClientProvider';
import {
  reports as reportsApi,
  users as usersApi,
  partner as partnerApi,
  type SplitReportEntry,
  type SplitConfig,
} from '@/lib/api';
import { formatCurrency, toISODate } from '@/lib/utils';

type Status = 'unbilled' | 'billed' | 'paid';
type Preset = 'week' | 'lastWeek' | 'month' | 'lastMonth' | 'quarter' | 'ytd' | 'lastYear' | 'all';

const PRESETS: { key: Preset; label: string }[] = [
  { key: 'week', label: 'This Week' },
  { key: 'lastWeek', label: 'Last Week' },
  { key: 'month', label: 'This Month' },
  { key: 'lastMonth', label: 'Last Month' },
  { key: 'quarter', label: 'This Quarter' },
  { key: 'ytd', label: 'YTD' },
  { key: 'lastYear', label: 'Last Year' },
  { key: 'all', label: 'All Time' },
];

const STATUSES: { key: Status; label: string; on: string }[] = [
  { key: 'unbilled', label: 'Unbilled', on: 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-900/40 dark:text-amber-300 dark:border-amber-700' },
  { key: 'billed', label: 'Billed (unpaid)', on: 'bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-900/40 dark:text-blue-300 dark:border-blue-700' },
  { key: 'paid', label: 'Paid', on: 'bg-green-100 text-green-800 border-green-300 dark:bg-green-900/40 dark:text-green-300 dark:border-green-700' },
];

/** Date range for a preset. Weeks run Monday–Sunday, matching the time-entry grid. */
function presetRange(p: Preset): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const addDays = (d: Date, n: number) => { const r = new Date(d); r.setDate(d.getDate() + n); return r; };
  switch (p) {
    case 'week': return { from: toISODate(monday), to: toISODate(addDays(monday, 6)) };
    case 'lastWeek': return { from: toISODate(addDays(monday, -7)), to: toISODate(addDays(monday, -1)) };
    case 'month': return { from: toISODate(new Date(y, m, 1)), to: toISODate(new Date(y, m + 1, 0)) };
    case 'lastMonth': return { from: toISODate(new Date(y, m - 1, 1)), to: toISODate(new Date(y, m, 0)) };
    case 'quarter': {
      const q = Math.floor(m / 3) * 3;
      return { from: toISODate(new Date(y, q, 1)), to: toISODate(new Date(y, q + 3, 0)) };
    }
    case 'ytd': return { from: toISODate(new Date(y, 0, 1)), to: toISODate(now) };
    case 'lastYear': return { from: toISODate(new Date(y - 1, 0, 1)), to: toISODate(new Date(y - 1, 11, 31)) };
    case 'all': return { from: '', to: '' };
  }
}

function statusOf(e: SplitReportEntry): Status {
  if (e.isPaid) return 'paid';
  if (e.isBilled) return 'billed';
  return 'unbilled';
}

interface ClientShare { clientId: string; clientName: string; asTech: number; asHolder: number }

interface PartnerRow {
  id: string;
  name: string;
  hours: number;
  asTech: number;
  asHolder: number;
  byStatus: Record<Status, number>;
  total: number;
  clients: ClientShare[];
}

export default function SplitReport() {
  const { selectedClientId, setSelectedClientId } = useSelectedClient();
  const [preset, setPreset] = useState<Preset | null>('month');
  const [dateFrom, setDateFrom] = useState(() => presetRange('month').from);
  const [dateTo, setDateTo] = useState(() => presetRange('month').to);
  const [statuses, setStatuses] = useState<Set<Status>>(new Set(['unbilled', 'billed', 'paid']));
  const [entries, setEntries] = useState<SplitReportEntry[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [config, setConfig] = useState<SplitConfig>({ techPercent: 73, holderPercent: 27 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  useEffect(() => {
    usersApi.list()
      .then((list) => setNames(Object.fromEntries(list.map((u) => [u.id, u.displayName]))))
      .catch((err) => console.error('Failed to load users:', err));
    partnerApi.getSplits().then(setConfig).catch((err) => console.error('Failed to load split config:', err));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setEntries(await reportsApi.splitEntries({
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        clientId: selectedClientId || undefined,
      }));
    } catch (err) {
      console.error('Failed to load split report:', err);
      setError(err instanceof Error ? err.message : 'Failed to load report');
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, selectedClientId]);

  useEffect(() => { load(); }, [load]);

  function applyPreset(p: Preset) {
    const r = presetRange(p);
    setPreset(p);
    setDateFrom(r.from);
    setDateTo(r.to);
  }

  function toggleStatus(s: Status) {
    setStatuses((prev) => {
      const next = new Set(prev);
      if (next.has(s)) next.delete(s); else next.add(s);
      return next;
    });
  }

  function toggleExpanded(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  // Same rules as the invoice_split RPC: if the client has no account holder, or the
  // tech *is* the holder, the tech keeps 100%; otherwise tech gets techPercent and the
  // holder gets holderPercent.
  const { rows, totals } = useMemo(() => {
    const ts = config.techPercent / 100;
    const hs = config.holderPercent / 100;
    const map = new Map<string, PartnerRow & { clientMap: Map<string, ClientShare> }>();
    const get = (id: string) => {
      let r = map.get(id);
      if (!r) {
        r = {
          id, name: names[id] ?? 'Unknown user', hours: 0, asTech: 0, asHolder: 0,
          byStatus: { unbilled: 0, billed: 0, paid: 0 }, total: 0, clients: [], clientMap: new Map(),
        };
        map.set(id, r);
      }
      return r;
    };
    const credit = (id: string, e: SplitReportEntry, amount: number, as: 'asTech' | 'asHolder') => {
      const r = get(id);
      r[as] += amount;
      r.byStatus[statusOf(e)] += amount;
      r.total += amount;
      let c = r.clientMap.get(e.clientId);
      if (!c) { c = { clientId: e.clientId, clientName: e.clientName, asTech: 0, asHolder: 0 }; r.clientMap.set(e.clientId, c); }
      c[as] += amount;
    };

    const t = { revenue: 0, hours: 0, count: 0, byStatus: { unbilled: 0, billed: 0, paid: 0 } as Record<Status, number> };
    for (const e of entries) {
      const status = statusOf(e);
      if (!statuses.has(status)) continue;
      const revenue = e.hours * e.rate;
      t.revenue += revenue;
      t.hours += e.hours;
      t.count += 1;
      t.byStatus[status] += revenue;
      get(e.techId).hours += e.hours;
      const sole = !e.holderId || e.holderId === e.techId;
      if (sole) {
        credit(e.techId, e, revenue, 'asTech');
      } else {
        credit(e.techId, e, revenue * ts, 'asTech');
        credit(e.holderId!, e, revenue * hs, 'asHolder');
      }
    }

    const out: PartnerRow[] = [...map.values()]
      .map(({ clientMap, ...r }) => ({
        ...r,
        clients: [...clientMap.values()].sort((a, b) => (b.asTech + b.asHolder) - (a.asTech + a.asHolder)),
      }))
      .sort((a, b) => b.total - a.total);
    return { rows: out, totals: t };
  }, [entries, statuses, names, config]);

  const splitTotal = rows.reduce((s, r) => s + r.total, 0);
  const visibleStatuses = STATUSES.filter((s) => statuses.has(s.key));

  function exportCsv() {
    const esc = (v: unknown) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const headers = ['Partner', 'Client', 'Hours (as tech)', 'As Tech', 'As Holder', ...visibleStatuses.map((s) => s.label), 'Total'];
    const lines = [headers.join(',')];
    for (const r of rows) {
      lines.push([r.name, 'ALL', r.hours.toFixed(2), r.asTech.toFixed(2), r.asHolder.toFixed(2),
        ...visibleStatuses.map((s) => r.byStatus[s.key].toFixed(2)), r.total.toFixed(2)].map(esc).join(','));
      for (const c of r.clients) {
        lines.push([r.name, c.clientName, '', c.asTech.toFixed(2), c.asHolder.toFixed(2),
          ...visibleStatuses.map(() => ''), (c.asTech + c.asHolder).toFixed(2)].map(esc).join(','));
      }
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `split-report-${dateFrom || 'all'}-to-${dateTo || 'all'}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  const th = 'px-4 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase';

  return (
    <div>
      {/* Filters */}
      <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4 mb-4 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              onClick={() => applyPreset(p.key)}
              className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                preset === p.key
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'border-gray-300 text-gray-600 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-gray-500 dark:text-gray-400">From</label>
            <Input type="date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPreset(null); }} className="w-40" />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-gray-500 dark:text-gray-400">To</label>
            <Input type="date" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setPreset(null); }} className="w-40" />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-gray-500 dark:text-gray-400">Client</label>
            <ClientSelector value={selectedClientId} onChange={setSelectedClientId} allowAll className="w-56" />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-gray-500 dark:text-gray-400">Include time entries that are</label>
            <div className="flex flex-wrap gap-1.5">
              {STATUSES.map((s) => (
                <button
                  key={s.key}
                  onClick={() => toggleStatus(s.key)}
                  className={`h-9 px-3 rounded-md text-sm border transition-colors ${
                    statuses.has(s.key)
                      ? s.on
                      : 'border-gray-300 text-gray-400 line-through dark:border-gray-600 dark:text-gray-500'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          <Button variant="outline" onClick={exportCsv} disabled={rows.length === 0} className="ml-auto">
            <Download className="w-4 h-4 mr-2" />
            Export CSV
          </Button>
        </div>
        <p className="text-xs text-gray-400 dark:text-gray-500">
          Split: tech {config.techPercent}% / account holder {config.holderPercent}%. When the tech is the account holder
          (or the client has none), the tech keeps 100%. Labor only — parts on invoices aren&apos;t time entries and aren&apos;t split.
        </p>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
          <div className="text-sm text-gray-500 dark:text-gray-400 mb-1">Labor Revenue</div>
          <div className="text-xl font-bold text-gray-900 dark:text-gray-100">{formatCurrency(totals.revenue)}</div>
          <div className="text-xs text-gray-400 dark:text-gray-500 mt-1">{totals.count} entries · {totals.hours.toFixed(2)}h</div>
        </div>
        {STATUSES.map((s) => (
          <div key={s.key} className={`bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4 ${statuses.has(s.key) ? '' : 'opacity-40'}`}>
            <div className="text-sm text-gray-500 dark:text-gray-400 mb-1">{s.label}</div>
            <div className={`text-xl font-bold ${s.key === 'unbilled' ? 'text-amber-600' : s.key === 'billed' ? 'text-blue-600' : 'text-green-600'}`}>
              {statuses.has(s.key) ? formatCurrency(totals.byStatus[s.key]) : '—'}
            </div>
          </div>
        ))}
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-gray-500 dark:text-gray-400">Loading...</div>
        ) : error ? (
          <div className="p-6 text-center text-red-600">{error}</div>
        ) : statuses.size === 0 ? (
          <div className="p-6 text-center text-gray-500 dark:text-gray-400">Select at least one status to include.</div>
        ) : rows.length === 0 ? (
          <div className="p-6 text-center text-gray-500 dark:text-gray-400">No time entries match these filters</div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-50 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
                <th className={`${th} text-left`}>Partner</th>
                <th className={`${th} text-right`}>Hours</th>
                <th className={`${th} text-right`}>As Tech</th>
                <th className={`${th} text-right`}>As Holder</th>
                {visibleStatuses.map((s) => (
                  <th key={s.key} className={`${th} text-right`}>{s.label}</th>
                ))}
                <th className={`${th} text-right`}>Total Share</th>
                <th className={`${th} text-right`}>%</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
              {rows.map((r) => {
                const open = expanded.has(r.id);
                return (
                  <React.Fragment key={r.id}>
                    <tr className="hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer" onClick={() => toggleExpanded(r.id)}>
                      <td className="px-4 py-3 font-medium text-gray-900 dark:text-gray-100">
                        <span className="inline-flex items-center gap-1">
                          {open ? <ChevronDown className="w-4 h-4 text-gray-400" /> : <ChevronRight className="w-4 h-4 text-gray-400" />}
                          {r.name}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right text-gray-600 dark:text-gray-400">{r.hours.toFixed(2)}h</td>
                      <td className="px-4 py-3 text-right text-gray-700 dark:text-gray-300">{formatCurrency(r.asTech)}</td>
                      <td className="px-4 py-3 text-right text-gray-700 dark:text-gray-300">{formatCurrency(r.asHolder)}</td>
                      {visibleStatuses.map((s) => (
                        <td key={s.key} className={`px-4 py-3 text-right ${s.key === 'unbilled' ? 'text-amber-600' : s.key === 'billed' ? 'text-blue-600' : 'text-green-600'}`}>
                          {formatCurrency(r.byStatus[s.key])}
                        </td>
                      ))}
                      <td className="px-4 py-3 text-right font-semibold text-gray-900 dark:text-gray-100">{formatCurrency(r.total)}</td>
                      <td className="px-4 py-3 text-right text-gray-500 dark:text-gray-400">
                        {splitTotal > 0 ? `${((r.total / splitTotal) * 100).toFixed(1)}%` : '-'}
                      </td>
                    </tr>
                    {open && r.clients.map((c) => (
                      <tr key={`${r.id}-${c.clientId}`} className="bg-gray-50/60 dark:bg-gray-900/30 text-xs">
                        <td className="pl-10 pr-4 py-2 text-gray-600 dark:text-gray-400">{c.clientName}</td>
                        <td />
                        <td className="px-4 py-2 text-right text-gray-600 dark:text-gray-400">{c.asTech ? formatCurrency(c.asTech) : '-'}</td>
                        <td className="px-4 py-2 text-right text-gray-600 dark:text-gray-400">{c.asHolder ? formatCurrency(c.asHolder) : '-'}</td>
                        {visibleStatuses.map((s) => <td key={s.key} />)}
                        <td className="px-4 py-2 text-right font-medium text-gray-700 dark:text-gray-300">{formatCurrency(c.asTech + c.asHolder)}</td>
                        <td />
                      </tr>
                    ))}
                  </React.Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-gray-50 dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 font-semibold">
                <td className="px-4 py-3 text-gray-700 dark:text-gray-300">Total</td>
                <td className="px-4 py-3 text-right text-gray-700 dark:text-gray-300">{totals.hours.toFixed(2)}h</td>
                <td className="px-4 py-3 text-right text-gray-700 dark:text-gray-300">{formatCurrency(rows.reduce((s, r) => s + r.asTech, 0))}</td>
                <td className="px-4 py-3 text-right text-gray-700 dark:text-gray-300">{formatCurrency(rows.reduce((s, r) => s + r.asHolder, 0))}</td>
                {visibleStatuses.map((s) => (
                  <td key={s.key} className="px-4 py-3 text-right text-gray-700 dark:text-gray-300">
                    {formatCurrency(rows.reduce((sum, r) => sum + r.byStatus[s.key], 0))}
                  </td>
                ))}
                <td className="px-4 py-3 text-right text-gray-900 dark:text-gray-100">{formatCurrency(splitTotal)}</td>
                <td className="px-4 py-3 text-right text-gray-500 dark:text-gray-400">100%</td>
              </tr>
            </tfoot>
          </table>
        )}
      </div>
    </div>
  );
}
