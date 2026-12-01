import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, Search, ShieldAlert, UserCheck, UserX } from 'lucide-react';
import { apiRequest, exportRowsToCsv } from '../services/api';
import { AdminUser, OverviewResponse } from '../types/admin';

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const s = (status || '').toLowerCase();
  let cls = 'badge-neutral';
  if (['active', 'confirmed', 'approved', 'succeeded', 'operational', 'paid'].includes(s)) cls = 'badge-success';
  else if (['pending', 'pending_approval', 'pending_review', 'unverified', 'sandbox_fallback', 'test_intent'].includes(s)) cls = 'badge-warning';
  else if (['suspended', 'failed', 'rejected', 'cancelled', 'degraded_missing_key', 'deactivated'].includes(s)) cls = 'badge-danger';
  else if (['affiliate', 'active_feed', 'open'].includes(s)) cls = 'badge-info';

  return <span className={`badge ${cls}`}>{status}</span>;
};

export const OverviewModule: React.FC = () => {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      setError(null);
      setData(await apiRequest<OverviewResponse>('/admin/overview'));
    } catch (e: any) {
      setError(e.message);
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (error) return <div className="card">Error loading overview: {error}</div>;
  if (!data) return <div className="card">Loading real-time platform overview...</div>;

  const { users, bookings, financials, hotels, systemHealth } = data.metrics;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="toolbar">
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 800 }}>Platform Overview</h2>
          <p style={{ fontSize: 13, color: '#64748b' }}>Live operational telemetry from TRAVEL GO Gateway</p>
        </div>
        <button className="btn btn-outline" onClick={load}>
          <RefreshCw size={14} /> Refresh Data
        </button>
      </div>

      <div className="grid-4">
        <div className="metric-card">
          <span className="metric-label">Registered Users</span>
          <span className="metric-value">{users.total}</span>
          <span className="metric-sub">
            {users.verified} verified • {users.unverified} unverified • {users.suspended} suspended
          </span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Total Bookings</span>
          <span className="metric-value">{bookings.total}</span>
          <span className="metric-sub">
            {bookings.confirmed} confirmed • {bookings.pending} pending • {bookings.cancelled} cancelled
          </span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Flights vs Hotels</span>
          <span className="metric-value">
            {bookings.flights} / {bookings.hotels}
          </span>
          <span className="metric-sub">
            {hotels.directPartnerCount} Direct Hotels • {hotels.externalProviderCount} External Feeds
          </span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Gross Revenue & Commissions</span>
          <span className="metric-value">${financials.totalRevenueUSD.toFixed(2)}</span>
          <span className="metric-sub">
            App Commissions: ${financials.totalCommissionsUSD.toFixed(2)} (${financials.standardDirectFeeUSD.toFixed(2)}/direct)
          </span>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3 style={{ fontSize: 15, fontWeight: 700 }}>Recent Registrations</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name / Email</th>
                  <th>Method</th>
                  <th>Role</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.recentRegistrations.map(u => (
                  <tr key={u.id}>
                    <td>
                      <strong>{u.name}</strong>
                      <div style={{ fontSize: 12, color: '#64748b' }}>{u.email}</div>
                    </td>
                    <td>{u.authProvider}</td>
                    <td>{u.role}</td>
                    <td>
                      <StatusBadge status={u.accountStatus} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <h3 style={{ fontSize: 15, fontWeight: 700 }}>Recent Bookings</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Item</th>
                  <th>Total</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.recentBookings.map(b => (
                  <tr key={b.id}>
                    <td>
                      <strong>{b.bookingReference}</strong>
                      <div style={{ fontSize: 11.5, color: '#64748b' }}>{b.provider}</div>
                    </td>
                    <td>{b.itemName}</td>
                    <td>${Number(b.totalAmountUSD || 0).toFixed(2)}</td>
                    <td>
                      <StatusBadge status={b.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="card">
        <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 10 }}>
          System Status & Provider Health ({systemHealth.operationalProviders}/{systemHealth.totalProviders} Operational)
        </h3>
        <div className="grid-4">
          {data.providerHealth.map(p => (
            <div key={p.id} style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <strong style={{ fontSize: 13 }}>{p.name}</strong>
              </div>
              <StatusBadge status={p.status} />
              <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 6 }}>
                Latency: {p.avgResponseMs}ms • {p.rateLimitRemaining}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const UsersModule: React.FC<{
  mode: 'all' | 'verification' | 'customers' | 'hotel_owners';
  currentUser: any;
}> = ({ mode, currentUser }) => {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedDetail, setSelectedDetail] = useState<any | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = async () => {
    try {
      if (mode === 'hotel_owners') {
        const res = await apiRequest('/admin/hotel-owners');
        setUsers(res.hotelOwners || []);
      } else if (mode === 'verification') {
        const res = await apiRequest('/admin/verifications');
        setUsers(res.records || []);
      } else {
        const params = new URLSearchParams();
        if (search.trim()) params.set('search', search.trim());
        const effectiveRole = mode === 'customers' ? 'user' : roleFilter;
        if (effectiveRole !== 'all') params.set('role', effectiveRole);
        if (statusFilter !== 'all') params.set('status', statusFilter);
        const res = await apiRequest(`/admin/users?${params.toString()}`);
        setUsers(res.users || []);
      }
    } catch (e: any) {
      setMessage(e.message);
    }
  };

  useEffect(() => {
    load();
  }, [mode, roleFilter, statusFilter]);

  const handleStatusChange = async (user: AdminUser, newStatus: string) => {
    if (!window.confirm(`Confirm changing status for ${user.email} to "${newStatus}"?`)) return;
    try {
      await apiRequest(`/admin/users/${user.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: newStatus, reason: 'Admin dashboard action' })
      });
      setMessage(`Updated ${user.email} status to ${newStatus}.`);
      load();
    } catch (e: any) {
      setMessage(e.message);
    }
  };

  const handleRoleChange = async (user: AdminUser, newRole: string) => {
    if (!window.confirm(`Confirm changing role for ${user.email} to "${newRole}"?`)) return;
    try {
      await apiRequest(`/admin/users/${user.id}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: newRole })
      });
      setMessage(`Updated ${user.email} role to ${newRole}.`);
      load();
    } catch (e: any) {
      setMessage(e.message);
    }
  };

  const handleOwnerVerify = async (ownerId: string, status: string) => {
    if (!window.confirm(`Confirm hotel owner verification status: ${status}?`)) return;
    try {
      await apiRequest(`/admin/hotel-owners/${ownerId}/verify`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      });
      setMessage(`Partner verification updated to ${status}.`);
      load();
    } catch (e: any) {
      setMessage(e.message);
    }
  };

  const viewProfile = async (userId: string) => {
    try {
      const detail = await apiRequest(`/admin/users/${userId}`);
      setSelectedDetail(detail);
    } catch (e: any) {
      setMessage(e.message);
    }
  };

  const titles: Record<string, string> = {
    all: 'User Account Management',
    verification: 'Email Account Verification Queue',
    customers: 'Customer Accounts',
    hotel_owners: 'Hotel Owners & Partner Verification'
  };

  return (
    <div className="card">
      <div className="toolbar">
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 800 }}>{titles[mode]}</h2>
          <p style={{ fontSize: 12.5, color: '#64748b' }}>Showing {users.length} accounts (passwords & tokens masked)</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {mode === 'all' || mode === 'customers' ? (
            <>
              <div style={{ position: 'relative' }}>
                <Search size={14} style={{ position: 'absolute', left: 10, top: 11, color: '#64748b' }} />
                <input
                  className="input"
                  style={{ paddingLeft: 30 }}
                  placeholder="Search name, email or ID..."
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && load()}
                />
              </div>
              {mode === 'all' && (
                <select className="select" value={roleFilter} onChange={e => setRoleFilter(e.target.value)}>
                  <option value="all">All Roles</option>
                  <option value="user">Customer</option>
                  <option value="partner">Hotel Owner</option>
                  <option value="admin">Admin</option>
                  <option value="super_admin">Super Admin</option>
                </select>
              )}
              <select className="select" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                <option value="all">All Statuses</option>
                <option value="active">Active</option>
                <option value="unverified">Unverified</option>
                <option value="suspended">Suspended</option>
              </select>
            </>
          ) : null}
          <button
            className="btn btn-outline"
            onClick={() =>
              exportRowsToCsv(
                `travelgo-${mode}-users.csv`,
                users.map(u => ({
                  id: u.id,
                  name: u.name,
                  email: u.email,
                  role: u.role,
                  provider: u.authProvider,
                  verified: u.isEmailVerified,
                  status: u.accountStatus,
                  createdAt: u.createdAt
                }))
              )
            }
          >
            <Download size={14} /> Export CSV
          </button>
        </div>
      </div>

      {message && (
        <div style={{ marginBottom: 12, padding: '8px 12px', background: '#e0f2fe', color: '#075985', borderRadius: 8, fontSize: 13 }}>
          {message}
        </div>
      )}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>User</th>
              <th>Method</th>
              <th>Role</th>
              <th>Email Verified</th>
              <th>Status</th>
              <th>Created</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map(u => (
              <tr key={u.id}>
                <td>
                  <strong>{u.name}</strong>
                  <div style={{ fontSize: 12, color: '#64748b' }}>
                    {u.email} • <code>{u.id}</code>
                  </div>
                </td>
                <td>{u.authProvider}</td>
                <td>
                  {currentUser?.role === 'super_admin' && u.id !== currentUser?.id ? (
                    <select
                      className="select"
                      value={u.role}
                      onChange={e => handleRoleChange(u, e.target.value)}
                    >
                      <option value="user">Customer</option>
                      <option value="partner">Hotel Owner</option>
                      <option value="admin">Admin</option>
                      <option value="super_admin">Super Admin</option>
                    </select>
                  ) : (
                    <span className="badge badge-neutral">{u.role}</span>
                  )}
                </td>
                <td>
                  <StatusBadge status={u.isEmailVerified ? 'active' : 'unverified'} />
                </td>
                <td>
                  <StatusBadge status={u.accountStatus} />
                </td>
                <td style={{ fontSize: 12 }}>{new Date(u.createdAt).toLocaleDateString()}</td>
                <td>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button className="btn btn-outline btn-sm" onClick={() => viewProfile(u.id)}>
                      Profile
                    </button>
                    {mode === 'hotel_owners' ? (
                      <>
                        <button className="btn btn-teal btn-sm" onClick={() => handleOwnerVerify(u.id, 'approved')}>
                          Approve
                        </button>
                        <button className="btn btn-danger btn-sm" onClick={() => handleOwnerVerify(u.id, 'suspended')}>
                          Suspend
                        </button>
                      </>
                    ) : u.accountStatus === 'suspended' ? (
                      <button className="btn btn-teal btn-sm" onClick={() => handleStatusChange(u, 'active')}>
                        <UserCheck size={12} /> Activate
                      </button>
                    ) : (
                      u.id !== currentUser?.id && (
                        <button className="btn btn-danger btn-sm" onClick={() => handleStatusChange(u, 'suspended')}>
                          <UserX size={12} /> Suspend
                        </button>
                      )
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selectedDetail && (
        <div className="modal-backdrop" onClick={() => setSelectedDetail(null)}>
          <div className="modal-box" onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ fontSize: 18, fontWeight: 800 }}>{selectedDetail.user.name}</h3>
              <button className="btn btn-outline btn-sm" onClick={() => setSelectedDetail(null)}>
                Close
              </button>
            </div>
            <p style={{ fontSize: 13, color: '#475569' }}>
              Email: <strong>{selectedDetail.user.email}</strong> • Role: <strong>{selectedDetail.user.role}</strong> • Provider:{' '}
              <strong>{selectedDetail.user.authProvider}</strong>
            </p>
            <p style={{ fontSize: 12.5, color: '#64748b', marginTop: 4 }}>
              Last Login: {selectedDetail.user.lastLoginAt ? new Date(selectedDetail.user.lastLoginAt).toLocaleString() : 'Never'}
            </p>
            <h4 style={{ marginTop: 18, marginBottom: 8, fontSize: 14 }}>Booking History ({selectedDetail.bookings.length})</h4>
            {selectedDetail.bookings.length === 0 ? (
              <p style={{ fontSize: 13, color: '#64748b' }}>No bookings associated with this account.</p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Type</th>
                    <th>Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedDetail.bookings.map((b: any) => (
                    <tr key={b.id}>
                      <td>{b.bookingReference}</td>
                      <td>{b.bookingType}</td>
                      <td>${Number(b.totalAmountUSD || 0).toFixed(2)}</td>
                      <td>
                        <StatusBadge status={b.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
