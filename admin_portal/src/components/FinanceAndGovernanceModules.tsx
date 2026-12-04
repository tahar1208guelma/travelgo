import React, { useEffect, useState } from 'react';
import { Download, RotateCcw, Shield, Sparkles } from 'lucide-react';
import { apiRequest, exportRowsToCsv } from '../services/api';
import { StatusBadge } from './OverviewAndUsersModules';

export const FinancialsModule: React.FC<{ focus: 'payments' | 'commissions'; currentUser: any }> = ({
  focus,
  currentUser
}) => {
  const [data, setData] = useState<any | null>(null);
  const [directFee, setDirectFee] = useState('1.00');
  const [pctRate, setPctRate] = useState('0.0075');
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    const res = await apiRequest('/admin/payments');
    setData(res);
    setDirectFee(String(res.commissionRules.standardDirectFeeUSD));
    setPctRate(String(res.commissionRules.defaultPercentageRate));
  };

  useEffect(() => {
    load();
  }, []);

  const saveCommission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!window.confirm('Confirm updating platform commission rules?')) return;
    try {
      await apiRequest('/admin/commission-config', {
        method: 'PUT',
        body: JSON.stringify({
          standardDirectFeeUSD: parseFloat(directFee),
          standardAffiliateFeeUSD: 0.0,
          defaultPercentageRate: parseFloat(pctRate)
        })
      });
      setMsg('Commission rules updated and logged.');
      load();
    } catch (e: any) {
      setMsg(e.message);
    }
  };

  if (!data) return <div className="card">Loading financial ledger...</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="grid-4">
        <div className="metric-card">
          <span className="metric-label">Total Settled Revenue</span>
          <span className="metric-value">${data.summary.totalGrossUSD.toFixed(2)}</span>
          <span className="metric-sub">{data.summary.succeededCount} succeeded payments</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Platform Commissions</span>
          <span className="metric-value">${data.summary.totalCommissionsUSD.toFixed(2)}</span>
          <span className="metric-sub">${data.commissionRules.standardDirectFeeUSD.toFixed(2)} direct • 0.75% tier • 12% partner</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Flight vs Hotel Revenue</span>
          <span className="metric-value">${data.summary.flightRevenueUSD.toFixed(0)} / ${data.summary.hotelRevenueUSD.toFixed(0)}</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Refunds Issued</span>
          <span className="metric-value">${data.summary.totalRefundedUSD.toFixed(2)}</span>
          <span className="metric-sub">{data.summary.refundedCount} refund transactions</span>
        </div>
      </div>

      {msg && <div className="card" style={{ background: '#e0f2fe', color: '#075985' }}>{msg}</div>}

      {focus === 'commissions' && (
        <div className="card">
          <h3 style={{ fontSize: 16, fontWeight: 800, marginBottom: 8 }}>Commission Rules Configuration</h3>
          <p style={{ fontSize: 12.5, color: '#64748b', marginBottom: 14 }}>
            Affiliate redirections always enforce $0.00 markup. Only Super Admins can modify platform fee structure.
          </p>
          <form onSubmit={saveCommission} style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'end' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
              Standard Direct Fee (USD)
              <input className="input" type="number" step="0.01" value={directFee} onChange={e => setDirectFee(e.target.value)} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
              Percentage Model Rate (0.0075 = 0.75%)
              <input className="input" type="number" step="0.0001" value={pctRate} onChange={e => setPctRate(e.target.value)} />
            </label>
            {currentUser?.role === 'super_admin' && (
              <button className="btn btn-primary" type="submit">Save Commission Rules</button>
            )}
          </form>
        </div>
      )}

      <div className="card">
        <div className="toolbar">
          <h3 style={{ fontSize: 16, fontWeight: 800 }}>Payment & Ledger Transaction History</h3>
          <button className="btn btn-outline" onClick={() => exportRowsToCsv('travelgo-payments.csv', data.transactions)}>
            <Download size={14} /> Export Ledger CSV
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Tx ID</th>
                <th>Booking Ref</th>
                <th>Gateway</th>
                <th>Amount USD</th>
                <th>Commission</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.transactions.map((t: any) => (
                <tr key={t.id}>
                  <td><code>{t.id}</code></td>
                  <td>{t.bookingReference}</td>
                  <td>{t.provider}</td>
                  <td>${Number(t.amountUSD).toFixed(2)}</td>
                  <td>${Number(t.commissionUSD || 0).toFixed(2)}</td>
                  <td><StatusBadge status={t.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export const ProvidersModule: React.FC = () => {
  const [providers, setProviders] = useState<any[]>([]);

  const load = async () => {
    const res = await apiRequest('/admin/providers');
    setProviders(res.providers || []);
  };

  useEffect(() => {
    load();
  }, []);

  const toggleProvider = async (p: any) => {
    await apiRequest(`/admin/providers/${p.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled: !p.enabled })
    });
    load();
  };

  return (
    <div className="card">
      <h2 style={{ fontSize: 18, fontWeight: 800 }}>API Providers Monitoring & Health</h2>
      <p style={{ fontSize: 12.5, color: '#64748b', marginBottom: 14 }}>
        All private API keys remain strictly isolated on the backend gateway and are never sent to browser clients.
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Provider</th>
              <th>Category</th>
              <th>Mode</th>
              <th>Status</th>
              <th>Latency</th>
              <th>Errors</th>
              <th>Control</th>
            </tr>
          </thead>
          <tbody>
            {providers.map(p => (
              <tr key={p.id}>
                <td><strong>{p.name}</strong></td>
                <td>{p.category}</td>
                <td><code>{p.mode}</code></td>
                <td><StatusBadge status={p.status} /></td>
                <td>{p.avgResponseMs}ms</td>
                <td style={{ fontSize: 12, color: '#64748b' }}>{(p.recentErrors || []).join('; ') || 'None'}</td>
                <td>
                  <button className="btn btn-outline btn-sm" onClick={() => toggleProvider(p)}>
                    {p.enabled ? 'Disable' : 'Enable'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const ReportsModule: React.FC = () => {
  const [report, setReport] = useState<any | null>(null);

  useEffect(() => {
    apiRequest('/admin/reports').then(setReport);
  }, []);

  if (!report) return <div className="card">Generating real-time analytics...</div>;

  return (
    <div className="card">
      <div className="toolbar">
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 800 }}>Reports & Analytics</h2>
          <p style={{ fontSize: 12.5, color: '#64748b' }}>Generated {new Date(report.generatedAt).toLocaleString()}</p>
        </div>
        <button
          className="btn btn-primary"
          onClick={() =>
            exportRowsToCsv('travelgo-executive-report.csv', [
              {
                totalUsers: report.userGrowth.totalUsers,
                verifiedRatioPercent: report.userGrowth.verifiedRatioPercent,
                totalBookings: report.bookingActivity.total,
                cancellationRatePercent: report.bookingActivity.cancellationRatePercent,
                grossRevenueUSD: report.financials.totalGrossUSD,
                commissionsUSD: report.financials.totalCommissionsUSD
              }
            ])
          }
        >
          <Download size={14} /> Download Report CSV
        </button>
      </div>

      <div className="grid-4" style={{ marginTop: 12 }}>
        <div className="metric-card">
          <span className="metric-label">Verification Conversion</span>
          <span className="metric-value">{report.userGrowth.verifiedRatioPercent}%</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Cancellation Rate</span>
          <span className="metric-value">{report.bookingActivity.cancellationRatePercent}%</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Gross Revenue</span>
          <span className="metric-value">${report.financials.totalGrossUSD.toFixed(2)}</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Commissions Earned</span>
          <span className="metric-value">${report.financials.totalCommissionsUSD.toFixed(2)}</span>
        </div>
      </div>
    </div>
  );
};

export const GovernanceModules: React.FC<{
  view: 'settings' | 'roles' | 'audit_logs' | 'management_center';
  currentUser: any;
}> = ({ view, currentUser }) => {
  const [settings, setSettings] = useState<any>(null);
  const [rolesData, setRolesData] = useState<any>(null);
  const [logs, setLogs] = useState<any[]>([]);
  const [remoteConfigs, setRemoteConfigs] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);
  const [coupons, setCoupons] = useState<any[]>([]);
  const [fraudAlerts, setFraudAlerts] = useState<any[]>([]);
  const [insights, setInsights] = useState<any | null>(null);
  const [newAdmin, setNewAdmin] = useState({ name: '', email: '', password: '', role: 'admin' });
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    try {
      if (view === 'settings') {
        const s = await apiRequest('/admin/settings');
        const rc = await apiRequest('/admin/remote-config');
        setSettings(s.settings);
        setRemoteConfigs(rc.configs || []);
      } else if (view === 'roles') {
        setRolesData(await apiRequest('/admin/roles'));
      } else if (view === 'audit_logs') {
        const res = await apiRequest('/admin/audit-logs?limit=100');
        setLogs(res.logs || []);
      } else if (view === 'management_center') {
        const [t, c, f, ai] = await Promise.all([
          apiRequest('/admin/support'),
          apiRequest('/admin/coupons'),
          apiRequest('/admin/fraud-alerts'),
          apiRequest('/admin/ai-insights')
        ]);
        setTickets(t.tickets || []);
        setCoupons(c.coupons || []);
        setFraudAlerts(f.alerts || []);
        setInsights(ai);
      }
    } catch (e: any) {
      setMsg(e.message);
    }
  };

  useEffect(() => {
    load();
  }, [view]);

  const toggleFlag = async (flag: any) => {
    await apiRequest('/admin/remote-config', {
      method: 'PUT',
      body: JSON.stringify({ key: flag.key, value: !flag.value })
    });
    load();
  };

  const rollbackFlag = async (key: string) => {
    await apiRequest('/admin/remote-config/rollback', {
      method: 'POST',
      body: JSON.stringify({ key })
    });
    setMsg(`Rolled back '${key}' to previous version.`);
    load();
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/admin/admins', {
        method: 'POST',
        body: JSON.stringify(newAdmin)
      });
      setMsg(`Created administrator ${newAdmin.email}`);
      setNewAdmin({ name: '', email: '', password: '', role: 'admin' });
      load();
    } catch (e: any) {
      setMsg(e.message);
    }
  };

  if (view === 'settings') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {msg && <div className="card" style={{ background: '#e0f2fe', color: '#075985' }}>{msg}</div>}
        <div className="card">
          <h2 style={{ fontSize: 18, fontWeight: 800, marginBottom: 12 }}>Remote Configuration & Feature Flags (Auditable with Rollback)</h2>
          <table>
            <thead>
              <tr>
                <th>Flag Key</th>
                <th>Description</th>
                <th>Value</th>
                <th>Version</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {remoteConfigs.map(rc => (
                <tr key={rc.key}>
                  <td><code>{rc.key}</code></td>
                  <td style={{ fontSize: 12.5 }}>{rc.description}</td>
                  <td><StatusBadge status={rc.value ? 'active' : 'suspended'} /></td>
                  <td>v{rc.version}</td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn btn-outline btn-sm" onClick={() => toggleFlag(rc)}>Toggle</button>
                      <button className="btn btn-outline btn-sm" onClick={() => rollbackFlag(rc.key)}>
                        <RotateCcw size={12} /> Rollback
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (view === 'roles') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {msg && <div className="card" style={{ background: '#e0f2fe', color: '#075985' }}>{msg}</div>}
        {currentUser?.role === 'super_admin' && (
          <div className="card">
            <h3 style={{ fontSize: 16, fontWeight: 800, marginBottom: 10 }}>Create Administrator (Super Admin Only)</h3>
            <form onSubmit={handleCreateAdmin} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <input className="input" placeholder="Full Name" required value={newAdmin.name} onChange={e => setNewAdmin({ ...newAdmin, name: e.target.value })} />
              <input className="input" type="email" placeholder="Admin Email" required value={newAdmin.email} onChange={e => setNewAdmin({ ...newAdmin, email: e.target.value })} />
              <input className="input" type="password" placeholder="Strong Password (8+ chars)" required value={newAdmin.password} onChange={e => setNewAdmin({ ...newAdmin, password: e.target.value })} />
              <select className="select" value={newAdmin.role} onChange={e => setNewAdmin({ ...newAdmin, role: e.target.value })}>
                <option value="admin">Operations Admin</option>
                <option value="super_admin">Super Admin</option>
              </select>
              <button className="btn btn-primary" type="submit">Provision Admin</button>
            </form>
          </div>
        )}
        <div className="card">
          <h3 style={{ fontSize: 16, fontWeight: 800, marginBottom: 10 }}>Authorized Administrators</h3>
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {(rolesData?.administrators || []).map((a: any) => (
                <tr key={a.id}>
                  <td><strong>{a.name}</strong></td>
                  <td>{a.email}</td>
                  <td><span className="badge badge-info">{a.role}</span></td>
                  <td><StatusBadge status={a.accountStatus} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (view === 'audit_logs') {
    return (
      <div className="card">
        <div className="toolbar">
          <h2 style={{ fontSize: 18, fontWeight: 800 }}>Security Center & Audit Logs ({logs.length})</h2>
          <button className="btn btn-outline" onClick={() => exportRowsToCsv('travelgo-audit-logs.csv', logs)}>
            <Download size={14} /> Export Audit Logs
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Action</th>
                <th>Actor / User</th>
                <th>Entity</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l, i) => (
                <tr key={i}>
                  <td style={{ fontSize: 12 }}>{new Date(l.timestamp).toLocaleString()}</td>
                  <td><strong>{l.action}</strong></td>
                  <td><code>{l.userId || 'system'}</code></td>
                  <td>{l.entityType} {l.entityId ? `(${l.entityId})` : ''}</td>
                  <td><StatusBadge status={l.status || 'success'} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <Sparkles size={18} color="#0d9488" />
          <h2 style={{ fontSize: 18, fontWeight: 800 }}>AI Business Assistant (Data-Grounded)</h2>
        </div>
        <p style={{ fontSize: 12.5, color: '#64748b', marginBottom: 12 }}>{insights?.disclaimer}</p>
        <div className="grid-2">
          {(insights?.insights || []).map((ins: any) => (
            <div key={ins.id} style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 14 }}>
              <span className={`badge ${ins.type === 'ESTIMATE' ? 'badge-warning' : 'badge-info'}`}>{ins.type}</span>
              <h4 style={{ fontSize: 14, marginTop: 8 }}>{ins.title}</h4>
              <p style={{ fontSize: 12.5, color: '#475569', marginTop: 4 }}>{ins.recommendation}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 10 }}>Customer Support & Complaints ({tickets.length})</h3>
          {tickets.length === 0 && (
            <div style={{ fontSize: 13, color: '#64748b' }}>No support or contact messages received yet.</div>
          )}
          {tickets.map(t => (
            <div key={t.id} style={{ padding: '12px 0', borderBottom: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <strong>{t.ticketNumber}: {t.subject}</strong>
                <StatusBadge status={t.status} />
              </div>
              <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                {t.customerName || 'Visitor'} ({t.customerEmail || 'no-email'})
                {t.bookingReference ? ` • Ref: ${t.bookingReference}` : ''} • Priority: {t.priority}
              </div>
              {t.description && (
                <p style={{ fontSize: 13, color: '#334155', margin: '6px 0 8px', whiteSpace: 'pre-wrap' }}>
                  {t.description}
                </p>
              )}
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="btn btn-outline btn-sm"
                  onClick={async () => {
                    await apiRequest(`/admin/support/${t.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ status: t.status === 'resolved' ? 'open' : 'resolved' })
                    });
                    load();
                  }}
                >
                  {t.status === 'resolved' ? 'Reopen Ticket' : 'Mark Resolved'}
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="card">
          <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 10 }}>
            <Shield size={15} style={{ display: 'inline', marginRight: 6 }} />
            Fraud Alerts ({fraudAlerts.length}) & Active Coupons ({coupons.length})
          </h3>
          {fraudAlerts.map(a => (
            <div key={a.id} style={{ padding: '8px 0', borderBottom: '1px solid #e2e8f0', fontSize: 13 }}>
              <strong>{a.ruleTriggered}</strong> — {a.userEmail} (Score: {a.riskScore}/100) <StatusBadge status={a.status} />
            </div>
          ))}
          {coupons.map(c => (
            <div key={c.id} style={{ padding: '8px 0', fontSize: 13 }}>
              Coupon <code>{c.code}</code> — {c.discountValue}% off ({c.currentUses}/{c.maxUses} used)
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
