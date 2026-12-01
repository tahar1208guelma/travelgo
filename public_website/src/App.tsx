import React, { useEffect, useState } from 'react';
import { Menu, Plane } from 'lucide-react';
import { Lang, PageRoute, TRANSLATIONS } from './i18n/translations';
import { PublicPages } from './pages/PublicPages';

const NAV_ROUTES: { route: PageRoute; key: string }[] = [
  { route: '/', key: 'home' },
  { route: '/about', key: 'about' },
  { route: '/flights', key: 'flights' },
  { route: '/hotels', key: 'hotels' },
  { route: '/destinations', key: 'destinations' },
  { route: '/features', key: 'features' },
  { route: '/download', key: 'download' },
  { route: '/faq', key: 'faq' },
  { route: '/contact', key: 'contact' }
];

function getInitialRoute(): PageRoute {
  const path = window.location.pathname as PageRoute;
  const valid: PageRoute[] = [
    '/',
    '/about',
    '/flights',
    '/hotels',
    '/destinations',
    '/features',
    '/download',
    '/faq',
    '/contact',
    '/privacy',
    '/terms'
  ];
  return valid.includes(path) ? path : '/';
}

export function App() {
  const [route, setRoute] = useState<PageRoute>(getInitialRoute);
  const [lang, setLang] = useState<Lang>('en');
  const [menuOpen, setMenuOpen] = useState(false);

  const t = TRANSLATIONS[lang];

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    const onPop = () => setRoute(getInitialRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = (nextRoute: PageRoute) => {
    window.history.pushState({}, '', nextRoute);
    setRoute(nextRoute);
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div>
      <header className="navbar">
        <div className="container nav-inner">
          <div className="brand" onClick={() => navigate('/')}>
            <div className="brand-mark">
              <Plane size={20} />
            </div>
            <div>
              <div>TRAVEL GO</div>
              <div style={{ fontSize: 11, color: '#64748b', fontWeight: 500 }}>{t.brandTagline}</div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <select
              aria-label="Select language"
              className="lang-select"
              value={lang}
              onChange={e => setLang(e.target.value as Lang)}
            >
              <option value="en">English</option>
              <option value="fr">Français</option>
              <option value="ar">العربية</option>
            </select>
            <button className="btn mobile-toggle" onClick={() => setMenuOpen(!menuOpen)} style={{ padding: '7px 10px' }}>
              <Menu size={20} />
            </button>
          </div>

          <nav className={`nav-links ${menuOpen ? 'open' : ''}`}>
            {NAV_ROUTES.map(item => (
              <button
                key={item.route}
                className={`nav-link ${route === item.route ? 'active' : ''}`}
                onClick={() => navigate(item.route)}
              >
                {t.nav[item.key]}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main>
        <PublicPages route={route} lang={lang} onNavigate={navigate} />
      </main>

      <footer className="footer">
        <div className="container">
          <div className="footer-grid">
            <div>
              <strong style={{ color: '#fff', fontSize: 17 }}>TRAVEL GO</strong>
              <p style={{ fontSize: 13, marginTop: 8 }}>{t.brandTagline}</p>
            </div>
            <div>
              <strong style={{ color: '#fff', fontSize: 14 }}>Platform</strong>
              <button className="footer-link" onClick={() => navigate('/flights')}>{t.nav.flights}</button>
              <button className="footer-link" onClick={() => navigate('/hotels')}>{t.nav.hotels}</button>
              <button className="footer-link" onClick={() => navigate('/destinations')}>{t.nav.destinations}</button>
              <button className="footer-link" onClick={() => navigate('/download')}>{t.nav.download}</button>
            </div>
            <div>
              <strong style={{ color: '#fff', fontSize: 14 }}>Company & Legal</strong>
              <button className="footer-link" onClick={() => navigate('/about')}>{t.nav.about}</button>
              <button className="footer-link" onClick={() => navigate('/faq')}>{t.nav.faq}</button>
              <button className="footer-link" onClick={() => navigate('/contact')}>{t.nav.contact}</button>
              <button className="footer-link" onClick={() => navigate('/privacy')}>{t.footerLegal}</button>
              <button className="footer-link" onClick={() => navigate('/terms')}>{t.footerTerms}</button>
            </div>
          </div>
          <div style={{ borderTop: '1px solid rgba(255,255,255,0.12)', paddingTop: 18, fontSize: 12.5 }}>
            {t.copyright}
          </div>
        </div>
      </footer>
    </div>
  );
}

export default App;
