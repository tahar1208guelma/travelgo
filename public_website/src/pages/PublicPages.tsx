import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Globe,
  Hotel,
  Mail,
  MapPin,
  Plane,
  ShieldCheck,
  Smartphone,
  Sparkles
} from 'lucide-react';
import { DESTINATIONS, Lang, PageRoute, TRANSLATIONS } from '../i18n/translations';

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || '';
const RELEASES_URL =
  (import.meta.env.VITE_GITHUB_RELEASES_URL as string | undefined) ||
  'https://github.com/tahar1208guelma/travelgo/releases';
const CONTACT_EMAIL =
  (import.meta.env.VITE_CONTACT_EMAIL as string | undefined) || 'support@travelgo.app';

export const PublicPages: React.FC<{
  route: PageRoute;
  lang: Lang;
  onNavigate: (r: PageRoute) => void;
}> = ({ route, lang, onNavigate }) => {
  const t = TRANSLATIONS[lang];
  const [flightForm, setFlightForm] = useState({ origin: 'ALG', destination: 'DXB', departureDate: '2026-12-15' });
  const [flightResults, setFlightResults] = useState<any[] | null>(null);
  const [searchStatus, setSearchStatus] = useState<string | null>(null);
  const [contactForm, setContactForm] = useState({
    name: '',
    email: '',
    bookingReference: '',
    subject: '',
    message: ''
  });
  const [contactState, setContactState] = useState<{ sending: boolean; msg: string | null; ok: boolean }>({
    sending: false,
    msg: null,
    ok: false
  });
  const [latestRelease, setLatestRelease] = useState<{
    tagName: string;
    htmlUrl: string;
    assets: { name: string; browser_download_url: string; size: number }[];
  } | null>(null);

  useEffect(() => {
    if (route !== '/download' || latestRelease) return;
    fetch('https://api.github.com/repos/tahar1208guelma/travelgo/releases/latest')
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (data && data.tag_name) {
          setLatestRelease({
            tagName: data.tag_name,
            htmlUrl: data.html_url || RELEASES_URL,
            assets: Array.isArray(data.assets) ? data.assets : []
          });
        }
      })
      .catch(() => {});
  }, [route, latestRelease]);

  const submitContactMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!API_BASE) {
      setContactState({
        sending: false,
        ok: false,
        msg: 'Gateway API URL is not configured (VITE_API_BASE_URL). Please email support directly.'
      });
      return;
    }
    setContactState({ sending: true, ok: false, msg: null });
    try {
      const res = await fetch(`${API_BASE}/public/support`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...contactForm, category: 'contact' })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setContactState({
          sending: false,
          ok: false,
          msg: data.message || `Failed to send message (${res.status})`
        });
        return;
      }
      setContactForm({ name: '', email: '', bookingReference: '', subject: '', message: '' });
      setContactState({
        sending: false,
        ok: true,
        msg: `Message received successfully (Ticket: ${data.ticketNumber}). Our support team will reply by email.`
      });
    } catch {
      setContactState({
        sending: false,
        ok: false,
        msg: 'Unable to reach TRAVEL GO support gateway right now. Please retry shortly.'
      });
    }
  };

  const runLiveFlightPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!API_BASE) {
      setSearchStatus(
        'Connect VITE_API_BASE_URL to your deployed TRAVEL GO Backend Gateway to query live search results directly from the web preview.'
      );
      return;
    }
    try {
      setSearchStatus('Querying TRAVEL GO Backend Gateway...');
      const res = await fetch(
        `${API_BASE}/search/flights?origin=${flightForm.origin}&destination=${flightForm.destination}&departureDate=${flightForm.departureDate}&adults=1&cabinClass=economy`
      );
      const data = await res.json();
      setFlightResults(data.offers || []);
      setSearchStatus(null);
    } catch {
      setSearchStatus('Backend gateway unreachable right now. Download the TRAVEL GO app or retry shortly.');
    }
  };

  if (route === '/') {
    return (
      <>
        <section className="hero">
          <div className="container hero-grid">
            <div>
              <span
                style={{
                  display: 'inline-block',
                  background: 'rgba(255,255,255,0.16)',
                  padding: '6px 14px',
                  borderRadius: 999,
                  fontSize: 12.5,
                  fontWeight: 600,
                  marginBottom: 16
                }}
              >
                {t.hero.badge}
              </span>
              <h1 style={{ fontSize: 'clamp(28px, 4vw, 44px)', fontWeight: 800, lineHeight: 1.18, marginBottom: 16 }}>
                {t.hero.title}
              </h1>
              <p style={{ fontSize: 16.5, opacity: 0.92, marginBottom: 28 }}>{t.hero.subtitle}</p>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                <button className="btn btn-teal" onClick={() => onNavigate('/flights')}>
                  <Plane size={16} /> {t.hero.ctaFlights}
                </button>
                <button className="btn btn-white" onClick={() => onNavigate('/hotels')}>
                  <Hotel size={16} /> {t.hero.ctaHotels}
                </button>
                <button className="btn btn-outline-light" onClick={() => onNavigate('/download')}>
                  <Download size={16} /> {t.hero.ctaDownload}
                </button>
              </div>
            </div>

            <div className="phone-mock">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                <strong style={{ fontSize: 15 }}>TRAVEL GO</strong>
                <span style={{ fontSize: 11, background: '#0d9488', padding: '3px 9px', borderRadius: 999 }}>
                  Verified Fare Engine
                </span>
              </div>
              <div style={{ background: '#1e293b', borderRadius: 14, padding: 14, marginBottom: 12 }}>
                <div style={{ fontSize: 12, color: '#94a3b8' }}>ALG → DXB • Direct & Partner Feeds</div>
                <div style={{ fontSize: 17, fontWeight: 700, marginTop: 4 }}>Multi-Source Flight & Hotel Aggregator</div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div style={{ background: '#1e293b', borderRadius: 12, padding: 12 }}>
                  <div style={{ fontSize: 11, color: '#94a3b8' }}>Direct Fee</div>
                  <div style={{ fontSize: 18, fontWeight: 800, color: '#14b8a6' }}>$1.00 USD</div>
                </div>
                <div style={{ background: '#1e293b', borderRadius: 12, padding: 12 }}>
                  <div style={{ fontSize: 11, color: '#94a3b8' }}>Affiliate Markup</div>
                  <div style={{ fontSize: 18, fontWeight: 800, color: '#38bdf8' }}>$0.00</div>
                </div>
              </div>
              <div style={{ marginTop: 14, fontSize: 12, color: '#cbd5e1' }}>
                ✓ PDF Vouchers & QR Passes • ✓ EN / FR / AR (RTL)
              </div>
            </div>
          </div>
        </section>

        <section className="section">
          <div className="container">
            <div className="grid-3">
              {t.trust.map((item: any, idx: number) => (
                <div key={idx} className="card">
                  <ShieldCheck size={28} color="#0d9488" style={{ marginBottom: 10 }} />
                  <h3 style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>{item.title}</h3>
                  <p style={{ fontSize: 14, color: '#475569' }}>{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="section" style={{ background: '#fff', borderTop: '1px solid #e2e8f0', borderBottom: '1px solid #e2e8f0' }}>
          <div className="container">
            <h2 style={{ fontSize: 28, fontWeight: 800, marginBottom: 8 }}>{t.destinationsTitle}</h2>
            <p style={{ color: '#475569', marginBottom: 28 }}>{t.destinationsSub}</p>
            <div className="grid-3">
              {DESTINATIONS.slice(0, 3).map(d => (
                <div key={d.code} className="card dest-card">
                  <img className="dest-img" src={d.img} alt={d.city[lang]} loading="lazy" />
                  <div style={{ padding: 18 }}>
                    <h3 style={{ fontSize: 17, fontWeight: 700 }}>{d.city[lang]}</h3>
                    <p style={{ fontSize: 13, color: '#64748b' }}>{d.airport}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </>
    );
  }

  if (route === '/about') {
    return (
      <section className="section">
        <div className="container" style={{ maxWidth: 880 }}>
          <h1 style={{ fontSize: 32, fontWeight: 800, marginBottom: 14 }}>{t.nav.about} — TRAVEL GO</h1>
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <p>
              TRAVEL GO is a multi-platform travel booking ecosystem built with Flutter, Dart, and a Zero-Secret Backend Gateway architecture covering Android, iOS, Windows, macOS, and the Web.
            </p>
            <p>
              Our core mission is eliminating hidden markups: direct bookings carry a deterministic $1.00 USD standard platform service fee, while affiliate partner links carry $0.00 platform markup.
            </p>
          </div>
        </div>
      </section>
    );
  }

  if (route === '/flights' || route === '/hotels') {
    const isFlights = route === '/flights';
    return (
      <section className="section">
        <div className="container">
          <h1 style={{ fontSize: 32, fontWeight: 800, marginBottom: 10 }}>
            {isFlights ? t.nav.flights : t.nav.hotels} — TRAVEL GO
          </h1>
          <p style={{ color: '#475569', marginBottom: 24 }}>
            {isFlights
              ? 'Aggregates verified airline offers via our backend gateway with automatic deduplication and transparent fee breakdown.'
              : 'Combines direct verified hotel partners with external hotel aggregators, giving clear cancellation and breakfast indicators.'}
          </p>

          {isFlights && (
            <div className="card" style={{ marginBottom: 24 }}>
              <h3 style={{ fontSize: 17, fontWeight: 700, marginBottom: 12 }}>Backend Flight Search Preview</h3>
              <form onSubmit={runLiveFlightPreview} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <input
                  style={{ padding: 10, borderRadius: 8, border: '1px solid #cbd5e1' }}
                  value={flightForm.origin}
                  onChange={e => setFlightForm({ ...flightForm, origin: e.target.value.toUpperCase() })}
                  placeholder="Origin (ALG)"
                />
                <input
                  style={{ padding: 10, borderRadius: 8, border: '1px solid #cbd5e1' }}
                  value={flightForm.destination}
                  onChange={e => setFlightForm({ ...flightForm, destination: e.target.value.toUpperCase() })}
                  placeholder="Destination (DXB)"
                />
                <input
                  type="date"
                  style={{ padding: 10, borderRadius: 8, border: '1px solid #cbd5e1' }}
                  value={flightForm.departureDate}
                  onChange={e => setFlightForm({ ...flightForm, departureDate: e.target.value })}
                />
                <button className="btn btn-primary" type="submit">Query Gateway</button>
              </form>
              {searchStatus && <p style={{ marginTop: 12, fontSize: 13.5, color: '#0f4c81' }}>{searchStatus}</p>}
              {flightResults && (
                <div style={{ marginTop: 14 }}>
                  <strong>{flightResults.length} verified offers returned:</strong>
                  {flightResults.map((o, i) => (
                    <div key={i} style={{ padding: '8px 0', borderBottom: '1px solid #e2e8f0', fontSize: 13.5 }}>
                      {o.airline} ({o.origin} → {o.destination}) — ${o.totalUSD} USD (includes ${o.serviceFeeUSD} platform fee)
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="card">
            <button className="btn btn-teal" onClick={() => onNavigate('/download')}>
              <Download size={16} /> {t.hero.ctaDownload}
            </button>
          </div>
        </div>
      </section>
    );
  }

  if (route === '/destinations') {
    return (
      <section className="section">
        <div className="container">
          <h1 style={{ fontSize: 32, fontWeight: 800, marginBottom: 8 }}>{t.destinationsTitle}</h1>
          <p style={{ color: '#475569', marginBottom: 28 }}>{t.destinationsSub}</p>
          <div className="grid-3">
            {DESTINATIONS.map(d => (
              <div key={d.code} className="card dest-card">
                <img className="dest-img" src={d.img} alt={d.city[lang]} loading="lazy" />
                <div style={{ padding: 18 }}>
                  <h3 style={{ fontSize: 17, fontWeight: 700 }}>{d.city[lang]}</h3>
                  <p style={{ fontSize: 13, color: '#64748b' }}>
                    <MapPin size={13} style={{ display: 'inline' }} /> {d.airport}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  if (route === '/features') {
    const feats = [
      { icon: <Plane size={22} />, title: 'Multi-Source Flight & Hotel Engine', desc: 'Parallel querying across licensed providers & direct partners with smart deduplication.' },
      { icon: <Sparkles size={22} />, title: 'AI Travel Planning Assistant', desc: 'Natural-language trip parsing grounded strictly in verified repository inventory.' },
      { icon: <Globe size={22} />, title: 'Trilingual EN / FR / AR (RTL)', desc: 'Full localization and layout mirroring for Arabic alongside French and English.' },
      { icon: <ShieldCheck size={22} />, title: 'Zero-Secret Security Architecture', desc: 'Private keys stay isolated on the server gateway; verified email & OAuth authentication.' },
      { icon: <CheckCircle2 size={22} />, title: 'PDF Vouchers & QR Passes', desc: 'Offline-ready booking confirmations, native printouts, and instant sharing.' },
      { icon: <Smartphone size={22} />, title: 'Cross-Platform Native Apps', desc: 'Built from one clean Flutter codebase for Android, iOS, Windows, macOS, and Web.' }
    ];
    return (
      <section className="section">
        <div className="container">
          <h1 style={{ fontSize: 32, fontWeight: 800, marginBottom: 24 }}>{t.nav.features}</h1>
          <div className="grid-3">
            {feats.map((f, i) => (
              <div key={i} className="card">
                <div style={{ color: '#0d9488', marginBottom: 10 }}>{f.icon}</div>
                <h3 style={{ fontSize: 17, fontWeight: 700, marginBottom: 6 }}>{f.title}</h3>
                <p style={{ fontSize: 13.5, color: '#475569' }}>{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  if (route === '/download') {
    const findAsset = (assetName: string) =>
      latestRelease?.assets.find(a => a.name.toLowerCase() === assetName.toLowerCase());

    const platforms = [
      {
        name: 'Android phone & tablet (APK)',
        version: latestRelease?.tagName || 'Latest release',
        assetName: 'TRAVELGO-Android.apk',
        note: 'Install this APK directly on Android. You may need to allow installs from your browser.'
      },
      {
        name: 'Android / Google Play (AAB)',
        version: latestRelease?.tagName || 'Latest release',
        assetName: 'TRAVELGO-Android.aab',
        note: 'App Bundle for publishing or updating the app through Google Play.'
      },
      {
        name: 'Windows Desktop (64-bit)',
        version: latestRelease?.tagName || 'Latest release',
        assetName: 'TRAVELGO-Windows-x64.zip',
        note: 'Download and extract the ZIP, then run travelgo.exe on Windows 10 / 11.'
      },
      {
        name: 'macOS Desktop',
        version: latestRelease?.tagName || 'Latest release',
        assetName: 'TRAVELGO-macOS-Desktop.zip',
        note: 'Download and extract the macOS app bundle.'
      },
      {
        name: 'Web Application',
        version: latestRelease?.tagName || 'Latest release',
        assetName: 'TRAVELGO-Web-Bundle.zip',
        note: 'Static web build for self-hosting.'
      },
      {
        name: 'iPhone & iPad (unsigned IPA)',
        version: latestRelease?.tagName || 'Latest release',
        assetName: 'TRAVELGO-iOS-Unsigned.ipa',
        note: 'This build is unsigned and cannot be installed directly. An Apple Developer signing profile or TestFlight release is required.'
      }
    ];
    return (
      <section className="section">
        <div className="container">
          <h1 style={{ fontSize: 32, fontWeight: 800, marginBottom: 8 }}>{t.downloadTitle}</h1>
          <p style={{ color: '#475569', marginBottom: 24 }}>{t.downloadSub}</p>
          <div className="grid-2">
            {platforms.map(p => {
              const asset = findAsset(p.assetName);
              const sizeMb = asset?.size ? `${(asset.size / (1024 * 1024)).toFixed(1)} MB` : null;
              const downloadHref = asset?.browser_download_url || latestRelease?.htmlUrl || RELEASES_URL;
              return (
                <div key={p.assetName} className="card">
                  <h3 style={{ fontSize: 18, fontWeight: 700 }}>{p.name}</h3>
                  <p style={{ fontSize: 13, color: asset ? '#0d9488' : '#b45309', fontWeight: 700, margin: '6px 0' }}>
                    {p.version} • {asset ? `Ready for Direct Download (${sizeMb})` : 'Check GitHub Releases'}
                  </p>
                  <p style={{ fontSize: 13.5, color: '#475569', marginBottom: 14 }}>{p.note}</p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                    <a
                      className="btn btn-primary"
                      href={downloadHref}
                      target={asset ? undefined : '_blank'}
                      rel={asset ? undefined : 'noreferrer'}
                      aria-label={asset ? `Download ${p.name}` : `Open GitHub Releases for ${p.name}`}
                    >
                      {asset ? <Download size={15} /> : <ExternalLink size={15} />}
                      {asset ? ` Download (${asset.name})` : ' Open GitHub Releases'}
                    </a>
                    {asset && (
                      <a className="btn btn-outline" href={latestRelease?.htmlUrl || RELEASES_URL} target="_blank" rel="noreferrer">
                        All Releases
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    );
  }

  if (route === '/faq') {
    return (
      <section className="section">
        <div className="container" style={{ maxWidth: 880 }}>
          <h1 style={{ fontSize: 32, fontWeight: 800, marginBottom: 24 }}>{t.nav.faq}</h1>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {t.faqItems.map((item: any, i: number) => (
              <div key={i} className="card">
                <h3 style={{ fontSize: 17, fontWeight: 700, marginBottom: 6 }}>{item.q}</h3>
                <p style={{ fontSize: 14, color: '#475569' }}>{item.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  if (route === '/contact') {
    const fieldStyle: React.CSSProperties = {
      width: '100%',
      padding: '10px 12px',
      borderRadius: 8,
      border: '1px solid #cbd5e1',
      fontSize: 14,
      boxSizing: 'border-box'
    };
    return (
      <section className="section">
        <div className="container" style={{ maxWidth: 760, display: 'flex', flexDirection: 'column', gap: 18 }}>
          <h1 style={{ fontSize: 32, fontWeight: 800, marginBottom: 4 }}>{t.nav.contact}</h1>
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Mail size={20} color="#0f4c81" />
              <span>
                Customer Support & Partner Onboarding: <strong>{CONTACT_EMAIL}</strong>
              </span>
            </div>
            <p style={{ fontSize: 13.5, color: '#475569' }}>
              For account verification help, booking reference inquiries, or hotel partner verification, submit your message below or include your PNR / registered email address.
            </p>
          </div>

          <form onSubmit={submitContactMessage} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <h2 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>
              {lang === 'ar' ? 'أرسل رسالة إلى فريق TRAVEL GO' : lang === 'fr' ? 'Envoyer un message à TRAVEL GO' : 'Send a Message to TRAVEL GO Support'}
            </h2>
            {contactState.msg && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  fontSize: 13.5,
                  background: contactState.ok ? '#ecfdf5' : '#fef2f2',
                  color: contactState.ok ? '#065f46' : '#991b1b',
                  border: `1px solid ${contactState.ok ? '#a7f3d0' : '#fecaca'}`
                }}
              >
                {contactState.msg}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <input
                required
                placeholder={lang === 'ar' ? 'الاسم الكامل' : 'Full Name'}
                style={fieldStyle}
                value={contactForm.name}
                onChange={e => setContactForm({ ...contactForm, name: e.target.value })}
              />
              <input
                required
                type="email"
                placeholder={lang === 'ar' ? 'البريد الإلكتروني' : 'Email Address'}
                style={fieldStyle}
                value={contactForm.email}
                onChange={e => setContactForm({ ...contactForm, email: e.target.value })}
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <input
                required
                placeholder={lang === 'ar' ? 'الموضوع' : 'Subject'}
                style={fieldStyle}
                value={contactForm.subject}
                onChange={e => setContactForm({ ...contactForm, subject: e.target.value })}
              />
              <input
                placeholder={lang === 'ar' ? 'رقم الحجز (اختياري)' : 'Booking Reference (Optional)'}
                style={fieldStyle}
                value={contactForm.bookingReference}
                onChange={e => setContactForm({ ...contactForm, bookingReference: e.target.value })}
              />
            </div>
            <textarea
              required
              rows={4}
              placeholder={lang === 'ar' ? 'اكتب رسالتك أو استفسارك هنا...' : 'Write your message or inquiry here...'}
              style={{ ...fieldStyle, resize: 'vertical' }}
              value={contactForm.message}
              onChange={e => setContactForm({ ...contactForm, message: e.target.value })}
            />
            <button type="submit" className="btn btn-primary" disabled={contactState.sending} style={{ alignSelf: 'flex-start' }}>
              {contactState.sending ? (lang === 'ar' ? 'جاري الإرسال...' : 'Sending...') : (lang === 'ar' ? 'إرسال الرسالة' : 'Send Message')}
            </button>
          </form>
        </div>
      </section>
    );
  }

  if (route === '/privacy') {
    return (
      <section className="section">
        <div className="container" style={{ maxWidth: 880 }}>
          <h1 style={{ fontSize: 32, fontWeight: 800, marginBottom: 18 }}>{t.footerLegal}</h1>
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 14.5 }}>
            <p>
              TRAVEL GO collects only the information necessary to authenticate your account, process requested travel searches and bookings, and fulfill legal retention obligations.
            </p>
            <p>
              Passwords are salted and hashed server-side; payment credentials are tokenized by PCI-compliant processors and are never stored in client binaries or public websites.
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 880 }}>
        <h1 style={{ fontSize: 32, fontWeight: 800, marginBottom: 18 }}>{t.footerTerms}</h1>
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 14.5 }}>
          <p>
            Direct bookings processed in-app include a deterministic $1.00 USD standard platform service fee unless an alternate partner tier is disclosed prior to checkout.
          </p>
          <p>
            Affiliate partner bookings redirect to external travel merchants with $0.00 platform markup and remain subject to the respective partner’s fare rules and cancellation terms.
          </p>
        </div>
      </div>
    </section>
  );
};
