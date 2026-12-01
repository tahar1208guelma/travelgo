import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  Building2,
  CreditCard,
  FileText,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Percent,
  Plane,
  Settings,
  ShieldCheck,
  Sparkles,
  TicketCheck,
  UserCheck,
  Users
} from 'lucide-react';
import { LoginPage } from './pages/LoginPage';
import { clearAdminSession, getStoredAdminToken, getStoredAdminUser } from './services/api';
import { AdminSection } from './types/admin';
import { OverviewModule, UsersModule } from './components/OverviewAndUsersModules';
import { BookingsModule, FlightsModule, HotelsModule } from './components/InventoryAndBookingsModules';
import { FinancialsModule, GovernanceModules, ProvidersModule, ReportsModule } from './components/FinanceAndGovernanceModules';

const NAV_ITEMS: { id: AdminSection; label: string; group: string; icon: React.ReactNode }[] = [
  { id: 'overview', label: 'Dashboard Overview', group: 'Core', icon: <LayoutDashboard size={16} /> },
  { id: 'users', label: 'User Management', group: 'Accounts', icon: <Users size={16} /> },
  { id: 'verification', label: 'Account Verification', group: 'Accounts', icon: <UserCheck size={16} /> },
  { id: 'customers', label: 'Customer Management', group: 'Accounts', icon: <Users size={16} /> },
  { id: 'hotel_owners', label: 'Hotel Owner Mgmt', group: 'Accounts', icon: <Building2 size={16} /> },
  { id: 'hotels', label: 'Hotel Management', group: 'Operations', icon: <Building2 size={16} /> },
  { id: 'flights', label: 'Flight Management', group: 'Operations', icon: <Plane size={16} /> },
  { id: 'bookings', label: 'Booking Management', group: 'Operations', icon: <TicketCheck size={16} /> },
  { id: 'payments', label: 'Payment Management', group: 'Finance', icon: <CreditCard size={16} /> },
  { id: 'commissions', label: 'Commission Rules', group: 'Finance', icon: <Percent size={16} /> },
  { id: 'providers', label: 'API Provider Health', group: 'System', icon: <Activity size={16} /> },
  { id: 'reports', label: 'Reports & Analytics', group: 'System', icon: <BarChart3 size={16} /> },
  { id: 'settings', label: 'Settings & Remote Config', group: 'Governance', icon: <Settings size={16} /> },
  { id: 'roles', label: 'Admin Roles & RBAC', group: 'Governance', icon: <KeyRound size={16} /> },
  { id: 'audit_logs', label: 'Security & Audit Logs', group: 'Governance', icon: <FileText size={16} /> },
  { id: 'management_center', label: 'Management Center', group: 'Extended', icon: <Sparkles size={16} /> }
];

export function App() {
  const [user, setUser] = useState<any>(() => (getStoredAdminToken() ? getStoredAdminUser() : null));
  const [active, setActive] = useState<AdminSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  if (!user) {
    return <LoginPage onSuccess={u => setUser(u)} />;
  }

  const handleLogout = () => {
    clearAdminSession();
    setUser(null);
  };

  const renderSection = () => {
    switch (active) {
      case 'overview':
        return <OverviewModule />;
      case 'users':
        return <UsersModule mode="all" currentUser={user} />;
      case 'verification':
        return <UsersModule mode="verification" currentUser={user} />;
      case 'customers':
        return <UsersModule mode="customers" currentUser={user} />;
      case 'hotel_owners':
        return <UsersModule mode="hotel_owners" currentUser={user} />;
      case 'hotels':
        return <HotelsModule />;
      case 'flights':
        return <FlightsModule />;
      case 'bookings':
        return <BookingsModule />;
      case 'payments':
        return <FinancialsModule focus="payments" currentUser={user} />;
      case 'commissions':
        return <FinancialsModule focus="commissions" currentUser={user} />;
      case 'providers':
        return <ProvidersModule />;
      case 'reports':
        return <ReportsModule />;
      case 'settings':
      case 'roles':
      case 'audit_logs':
      case 'management_center':
        return <GovernanceModules view={active} currentUser={user} />;
    }
  };

  const groups = ['Core', 'Accounts', 'Operations', 'Finance', 'System', 'Governance', 'Extended'];

  return (
    <div className="admin-layout">
      <aside className={`sidebar ${mobileMenuOpen ? 'open' : ''}`}>
        <div className="sidebar-header">
          <div className="brand-row">
            <div className="brand-logo">
              <ShieldCheck size={20} />
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: 16 }}>TRAVEL GO</div>
              <div style={{ fontSize: 11, color: '#94a3b8' }}>Admin Portal</div>
            </div>
          </div>
        </div>

        <nav className="sidebar-nav">
          {groups.map(g => (
            <div key={g}>
              <div className="nav-section-label">{g}</div>
              {NAV_ITEMS.filter(i => i.group === g).map(item => (
                <button
                  key={item.id}
                  className={`nav-btn ${active === item.id ? 'active' : ''}`}
                  onClick={() => {
                    setActive(item.id);
                    setMobileMenuOpen(false);
                  }}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div style={{ padding: 14, borderTop: '1px solid rgba(255,255,255,0.1)' }}>
          <div style={{ fontSize: 12.5, fontWeight: 600 }}>{user.name}</div>
          <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 10 }}>
            {user.email} • <strong>{user.role}</strong>
          </div>
          <button
            className="btn btn-outline"
            style={{ width: '100%', background: 'rgba(255,255,255,0.08)', color: '#fff', borderColor: 'rgba(255,255,255,0.15)' }}
            onClick={handleLogout}
          >
            <LogOut size={14} /> Sign Out
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button className="btn btn-outline mobile-menu-btn" onClick={() => setMobileMenuOpen(!mobileMenuOpen)}>
              <Menu size={18} />
            </button>
            <strong style={{ fontSize: 15 }}>
              {NAV_ITEMS.find(i => i.id === active)?.label}
            </strong>
          </div>
          <span className="badge badge-success">RBAC Protected • HTTPS Ready</span>
        </header>

        <main className="content-wrap">{renderSection()}</main>
      </div>
    </div>
  );
}

export default App;
