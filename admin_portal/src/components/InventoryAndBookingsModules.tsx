import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { apiRequest, exportRowsToCsv } from '../services/api';
import { StatusBadge } from './OverviewAndUsersModules';

export const HotelsModule: React.FC = () => {
  const [data, setData] = useState<{ directInventory: any[]; externalInventory: any[] } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    setData(await apiRequest('/admin/hotels'));
  };

  useEffect(() => {
    load();
  }, []);

  const updateStatus = async (hotelId: string, status: string) => {
    if (!window.confirm(`Confirm setting property status to "${status}"?`)) return;
    try {
      await apiRequest(`/admin/hotels/${hotelId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      });
      setMsg(`Hotel ${hotelId} updated to ${status}.`);
      load();
    } catch (e: any) {
      setMsg(e.message);
    }
  };

  if (!data) return <div className="card">Loading hotel inventory...</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {msg && <div className="card" style={{ background: '#e0f2fe', color: '#075985' }}>{msg}</div>}

      <div className="card">
        <h2 style={{ fontSize: 18, fontWeight: 800 }}>Directly Managed Partner Hotels ({data.directInventory.length})</h2>
        <p style={{ fontSize: 12.5, color: '#64748b' }}>Properties registered via Hotel Owner portal (12% partner commission tier)</p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Hotel Name</th>
                <th>Owner</th>
                <th>Location</th>
                <th>Rate / Night</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.directInventory.map(h => (
                <tr key={h.id}>
                  <td><strong>{h.name}</strong></td>
                  <td>{h.ownerName || h.ownerId}</td>
                  <td>{h.city}, {h.country}</td>
                  <td>${Number(h.baseRateUSD || 0).toFixed(2)}</td>
                  <td><StatusBadge status={h.status} /></td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn btn-teal btn-sm" onClick={() => updateStatus(h.id, 'approved')}>Approve</button>
                      <button className="btn btn-danger btn-sm" onClick={() => updateStatus(h.id, 'suspended')}>Suspend</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h2 style={{ fontSize: 18, fontWeight: 800 }}>External Provider Inventory ({data.externalInventory.length})</h2>
        <p style={{ fontSize: 12.5, color: '#64748b' }}>Read-only inventory supplied by licensed external travel aggregators</p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Property</th>
                <th>Upstream Provider</th>
                <th>Location</th>
                <th>Feed Rate</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.externalInventory.map(h => (
                <tr key={h.id}>
                  <td><strong>{h.name}</strong></td>
                  <td>{h.providerName}</td>
                  <td>{h.city}, {h.country}</td>
                  <td>${Number(h.baseRateUSD || 0).toFixed(2)}</td>
                  <td><StatusBadge status={h.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export const FlightsModule: React.FC = () => {
  const [data, setData] = useState<any | null>(null);

  useEffect(() => {
    apiRequest('/admin/flights').then(setData);
  }, []);

  if (!data) return <div className="card">Loading flight search & booking telemetry...</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="grid-4">
        <div className="metric-card">
          <span className="metric-label">Flight Searches Logged</span>
          <span className="metric-value">{data.summary.totalSearches}</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Search Failures</span>
          <span className="metric-value">{data.summary.failedSearches}</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Flight Bookings</span>
          <span className="metric-value">{data.summary.totalFlightBookings}</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Flight Complaints</span>
          <span className="metric-value">{data.summary.flightComplaints}</span>
        </div>
      </div>

      <div className="card">
        <h3 style={{ fontSize: 16, fontWeight: 700 }}>Recent Flight Search Activity & Failures</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Route</th>
                <th>Provider</th>
                <th>Offers</th>
                <th>Latency</th>
                <th>Status</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {data.searchLogs.map((l: any) => (
                <tr key={l.id}>
                  <td><strong>{l.origin} → {l.destination}</strong></td>
                  <td>{l.provider}</td>
                  <td>{l.resultsCount}</td>
                  <td>{l.responseMs}ms</td>
                  <td><StatusBadge status={l.status} /></td>
                  <td style={{ fontSize: 12, color: '#64748b' }}>{l.error || 'OK'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export const BookingsModule: React.FC = () => {
  const [bookings, setBookings] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    const p = new URLSearchParams();
    if (search.trim()) p.set('search', search.trim());
    if (typeFilter !== 'all') p.set('type', typeFilter);
    const res = await apiRequest(`/admin/bookings?${p.toString()}`);
    setBookings(res.bookings || []);
  };

  useEffect(() => {
    load();
  }, [typeFilter]);

  const handleCancel = async (b: any) => {
    if (!window.confirm(`Cancel booking ${b.bookingReference} and compute deterministic refund?`)) return;
    try {
      const res = await apiRequest(`/admin/bookings/${b.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ waiveFee: false })
      });
      setMsg(`Cancelled ${b.bookingReference}. Refund: $${res.refundDetails.customerRefundAmount.toFixed(2)}`);
      load();
    } catch (e: any) {
      setMsg(e.message);
    }
  };

  return (
    <div className="card">
      <div className="toolbar">
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 800 }}>Central Booking Management ({bookings.length})</h2>
          <p style={{ fontSize: 12.5, color: '#64748b' }}>Bookings reflect actual provider status; deterministic refunds preserve ledger auditability</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            className="input"
            placeholder="Search reference, email, provider..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && load()}
          />
          <select className="select" value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>
            <option value="all">All Types</option>
            <option value="flight">Flights</option>
            <option value="hotel">Hotels</option>
          </select>
          <button
            className="btn btn-outline"
            onClick={() => exportRowsToCsv('travelgo-bookings.csv', bookings)}
          >
            <Download size={14} /> Export CSV
          </button>
        </div>
      </div>

      {msg && <div style={{ marginBottom: 12, padding: 10, background: '#e0f2fe', color: '#075985', borderRadius: 8 }}>{msg}</div>}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Reference</th>
              <th>Customer</th>
              <th>Item & Provider</th>
              <th>Total USD</th>
              <th>Booking Status</th>
              <th>Payment</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {bookings.map(b => (
              <tr key={b.id}>
                <td><strong>{b.bookingReference}</strong></td>
                <td>{b.contactDetails?.email || b.userId}</td>
                <td>
                  {b.itemName}
                  <div style={{ fontSize: 11.5, color: '#64748b' }}>{b.provider} ({b.bookingType})</div>
                </td>
                <td>${Number(b.totalAmountUSD || 0).toFixed(2)}</td>
                <td><StatusBadge status={b.status} /></td>
                <td><StatusBadge status={b.paymentStatus} /></td>
                <td>
                  {b.status !== 'cancelled' && (
                    <button className="btn btn-danger btn-sm" onClick={() => handleCancel(b)}>
                      Cancel & Refund
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
