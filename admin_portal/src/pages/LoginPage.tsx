import React, { useState } from 'react';
import { Lock, Mail, ShieldCheck, AlertCircle } from 'lucide-react';
import { API_BASE_URL, apiRequest, saveAdminSession } from '../services/api';

interface LoginPageProps {
  onSuccess: (user: any) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onSuccess }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest('/auth/admin/login', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password })
      });
      saveAdminSession(data.accessToken, data.user, data.permissions || []);
      onSuccess({ ...data.user, permissions: data.permissions || [] });
    } catch (err: any) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-shell">
      <div className="login-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
          <div className="brand-logo" style={{ color: '#fff', width: 44, height: 44 }}>
            <ShieldCheck size={24} />
          </div>
          <div>
            <h1 style={{ fontSize: 20, fontWeight: 800, color: '#0a2540' }}>TRAVEL GO</h1>
            <p style={{ fontSize: 12.5, color: '#64748b', fontWeight: 600 }}>
              Administration Control Center
            </p>
          </div>
        </div>

        <p style={{ fontSize: 13.5, color: '#475569', marginBottom: 20 }}>
          Sign in with an authorized administrator or Super Admin account. Ordinary customer accounts are strictly blocked server-side.
        </p>

        {error && (
          <div
            style={{
              background: '#fee2e2',
              border: '1px solid #fecaca',
              color: '#991b1b',
              borderRadius: 10,
              padding: '10px 12px',
              marginBottom: 16,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 13
            }}
          >
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
            Administrator Email
            <div style={{ position: 'relative' }}>
              <Mail size={16} style={{ position: 'absolute', left: 12, top: 11, color: '#64748b' }} />
              <input
                className="input"
                style={{ width: '100%', paddingLeft: 36 }}
                type="email"
                required
                placeholder="admin@yourdomain.com"
                value={email}
                onChange={e => setEmail(e.target.value)}
              />
            </div>
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
            Password
            <div style={{ position: 'relative' }}>
              <Lock size={16} style={{ position: 'absolute', left: 12, top: 11, color: '#64748b' }} />
              <input
                className="input"
                style={{ width: 100 + '%', paddingLeft: 36 }}
                type="password"
                required
                placeholder="••••••••••••"
                value={password}
                onChange={e => setPassword(e.target.value)}
              />
            </div>
          </label>

          <button className="btn btn-primary" type="submit" disabled={loading} style={{ padding: '11px 16px', marginTop: 4 }}>
            {loading ? 'Verifying Credentials...' : 'Sign In to Admin Portal'}
          </button>
        </form>

        <div
          style={{
            marginTop: 20,
            paddingTop: 14,
            borderTop: '1px solid #e2e8f0',
            fontSize: 12,
            color: '#64748b'
          }}
        >
          <strong>Security Notice:</strong> No public admin registration exists. Initial Super Admin accounts are provisioned via{' '}
          <code>backend/src/scripts/bootstrap_super_admin.js</code>.
          <div style={{ marginTop: 6 }}>
            Gateway: <code>{API_BASE_URL}</code>
          </div>
        </div>
      </div>
    </div>
  );
};
