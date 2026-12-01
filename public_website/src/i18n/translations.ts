export type Lang = 'en' | 'fr' | 'ar';

export type PageRoute =
  | '/'
  | '/about'
  | '/flights'
  | '/hotels'
  | '/destinations'
  | '/features'
  | '/download'
  | '/faq'
  | '/contact'
  | '/privacy'
  | '/terms';

export const TRANSLATIONS: Record<Lang, Record<string, any>> = {
  en: {
    brandTagline: 'Your Gateway to the World',
    nav: {
      home: 'Home',
      about: 'About',
      flights: 'Flights',
      hotels: 'Hotels',
      destinations: 'Destinations',
      features: 'Features',
      download: 'Download',
      faq: 'FAQ',
      contact: 'Contact'
    },
    hero: {
      badge: 'Multi-Platform • Android • iOS • Windows • macOS • Web',
      title: 'Transparent Flight & Hotel Booking Built for Global Travelers',
      subtitle:
        'Compare real airline routes and curated hotels in seconds. Enjoy deterministic $1.00 USD direct booking service transparency, $0.00 affiliate markup, and bilingual RTL/LTR support.',
      ctaFlights: 'Explore Flight Booking',
      ctaHotels: 'Discover Hotels',
      ctaDownload: 'Download App v1.0.0'
    },
    trust: [
      { title: 'Transparent Pricing', desc: 'Deterministic $1.00 USD direct booking platform fee and $0.00 markup on affiliate links.' },
      { title: 'Multi-Provider Search', desc: 'Aggregates licensed airline & hotel feeds alongside direct verified hotel partners.' },
      { title: 'Instant Digital Passes', desc: 'Generate PDF confirmations, QR boarding passes, printouts, and shareable itineraries.' }
    ],
    destinationsTitle: 'Supported Travel Corridors & Destinations',
    destinationsSub: 'Explore major hubs supported across our airport & hotel search engine.',
    footerLegal: 'Privacy Policy',
    footerTerms: 'Terms & Conditions',
    copyright: '© 2026 TRAVEL GO. All rights reserved.',
    downloadTitle: 'Download TRAVEL GO (v1.0.0+1)',
    downloadSub: 'Official verified release packages built via automated CI/CD on GitHub Actions.',
    faqItems: [
      {
        q: 'How does TRAVEL GO keep pricing transparent?',
        a: 'Direct bookings apply a clear, deterministic $1.00 USD standard platform service fee, while affiliate partner links apply $0.00 platform markup.'
      },
      {
        q: 'Which languages does TRAVEL GO support?',
        a: 'TRAVEL GO fully supports English, French, and Arabic with native Right-to-Left (RTL) layout mirroring.'
      },
      {
        q: 'Can hotel owners list properties directly?',
        a: 'Yes. Verified hotel owners can register via the TRAVEL GO Partner Portal and publish room availability subject to administrative approval.'
      }
    ]
  },
  fr: {
    brandTagline: 'Votre passerelle vers le monde',
    nav: {
      home: 'Accueil',
      about: 'À propos',
      flights: 'Vols',
      hotels: 'Hôtels',
      destinations: 'Destinations',
      features: 'Fonctionnalités',
      download: 'Télécharger',
      faq: 'FAQ',
      contact: 'Contact'
    },
    hero: {
      badge: 'Multi-plateforme • Android • iOS • Windows • macOS • Web',
      title: 'Réservation transparente de vols et d’hôtels pour les voyageurs internationaux',
      subtitle:
        'Comparez les itinéraires aériens et les hôtels sélectionnés en quelques secondes. Profitez de frais de service transparents de 1,00 $ USD en réservation directe et de 0,00 $ sur les liens partenaires.',
      ctaFlights: 'Réserver un vol',
      ctaHotels: 'Découvrir les hôtels',
      ctaDownload: 'Télécharger v1.0.0'
    },
    trust: [
      { title: 'Tarification transparente', desc: 'Frais de service déterministes de 1,00 $ USD en réservation directe et aucune majoration sur l’affiliation.' },
      { title: 'Recherche multi-fournisseurs', desc: 'Agrégation de flux aériens et hôteliers agréés avec les partenaires hôteliers directs.' },
      { title: 'Billets numériques instantanés', desc: 'Générez des reçus PDF, codes QR d’embarquement et confirmations partageables.' }
    ],
    destinationsTitle: 'Destinations et axes pris en charge',
    destinationsSub: 'Découvrez les principaux aéroports et villes disponibles dans le moteur de recherche.',
    footerLegal: 'Politique de confidentialité',
    footerTerms: 'Conditions générales',
    copyright: '© 2026 TRAVEL GO. Tous droits réservés.',
    downloadTitle: 'Télécharger TRAVEL GO (v1.0.0+1)',
    downloadSub: 'Paquets officiels générés via notre pipeline CI/CD vérifié sur GitHub.',
    faqItems: [
      {
        q: 'Comment TRAVEL GO garantit-il la transparence des prix ?',
        a: 'Les réservations directes appliquent des frais fixes de 1,00 $ USD, tandis que les redirections partenaires n’ajoutent aucun frais (0,00 $).'
      },
      {
        q: 'Quelles langues sont prises en charge ?',
        a: 'L’application et le site prennent en charge le français, l’anglais et l’arabe avec mise en page RTL.'
      },
      {
        q: 'Les hôteliers peuvent-ils publier leurs établissements ?',
        a: 'Oui, via le portail partenaire après vérification administrative de l’établissement.'
      }
    ]
  },
  ar: {
    brandTagline: 'بوابتك الذكية نحو العالم',
    nav: {
      home: 'الرئيسية',
      about: 'من نحن',
      flights: 'رحلات الطيران',
      hotels: 'الفنادق',
      destinations: 'الوجهات',
      features: 'المميزات',
      download: 'التحميل',
      faq: 'الأسئلة الشائعة',
      contact: 'اتصل بنا'
    },
    hero: {
      badge: 'متعدد المنصات • أندرويد • آيفون • ويندوز • ماك • ويب',
      title: 'حجز رحلات الطيران والفنادق بشفافية تامة للمسافرين حول العالم',
      subtitle:
        'قارن خطوط الطيران والفنادق المختارة في ثوانٍ. استمتع برسوم خدمة واضحة قدرها 1.00 دولار أمريكي للحجز المباشر و0.00 دولار لروابط الشركاء مع دعم كامل للغة العربية من اليمين إلى اليسار.',
      ctaFlights: 'استكشف حجوزات الطيران',
      ctaHotels: 'استكشف الفنادق',
      ctaDownload: 'تحميل التطبيق v1.0.0'
    },
    trust: [
      { title: 'تسعير شفاف ومحدد', desc: 'رسوم خدمة ثابتة 1.00 دولار للحجز المباشر و0.00 دولار كزيادة على روابط الشركاء.' },
      { title: 'محرك بحث متعدد المصادر', desc: 'يجمع بين مزودي الطيران والفنادق المرخصين وفنادق الشركاء المعتمدين مباشرة.' },
      { title: 'وثائق سفر رقمية فورية', desc: 'إصدار ملفات PDF ورموز QR للعبور وتأكيدات قابلة للطباعة والمشاركة.' }
    ],
    destinationsTitle: 'الوجهات والمطارات المدعومة',
    destinationsSub: 'استكشف أبرز المدن والمطارات الدولية المتاحة عبر محرك بحث ترافل جو.',
    footerLegal: 'سياسة الخصوصية',
    footerTerms: 'الشروط والأحكام',
    copyright: '© 2026 TRAVEL GO. جميع الحقوق محفوظة.',
    downloadTitle: 'تحميل تطبيق TRAVEL GO (الإصدار v1.0.0+1)',
    downloadSub: 'حزم إصدار رسمية ومبنية آلياً عبر GitHub Actions لكافة المنصات.',
    faqItems: [
      {
        q: 'كيف يضمن تطبيق TRAVEL GO شفافية الأسعار؟',
        a: 'تطبق الحجوزات المباشرة رسوم منصة ثابتة قدرها 1.00 دولار أمريكي فقط، بينما تبقى روابط الشركاء بدون أي عمولة إضافية (0.00 دولار).'
      },
      {
        q: 'ما هي اللغات التي يدعمها التطبيق؟',
        a: 'يدعم النظام اللغة العربية (مع قلب الواجهة بالكامل RTL) والفرنسية والإنجليزية.'
      },
      {
        q: 'هل يمكن لملاك الفنادق إدارة فنادقهم؟',
        a: 'نعم، تتوفر بوابة مخصصة لملاك الفنادق لإضافة الغرف والأسعار بعد اعتماد الإدارة.'
      }
    ]
  }
};

export const DESTINATIONS = [
  {
    code: 'ALG',
    city: { en: 'Algiers, Algeria', fr: 'Alger, Algérie', ar: 'الجزائر العاصمة، الجزائر' },
    airport: 'Houari Boumediene (ALG)',
    img: 'https://images.unsplash.com/photo-1589394815804-964ed0be2eb5?q=80&w=800&auto=format&fit=crop'
  },
  {
    code: 'CDG',
    city: { en: 'Paris, France', fr: 'Paris, France', ar: 'باريس، فرنسا' },
    airport: 'Charles de Gaulle (CDG)',
    img: 'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?q=80&w=800&auto=format&fit=crop'
  },
  {
    code: 'DXB',
    city: { en: 'Dubai, UAE', fr: 'Dubaï, EAU', ar: 'دبي، الإمارات' },
    airport: 'Dubai International (DXB)',
    img: 'https://images.unsplash.com/photo-1512453979798-5ea266f8880c?q=80&w=800&auto=format&fit=crop'
  },
  {
    code: 'IST',
    city: { en: 'Istanbul, Turkey', fr: 'Istanbul, Turquie', ar: 'إسطنبول، تركيا' },
    airport: 'Istanbul Airport (IST)',
    img: 'https://images.unsplash.com/photo-1524231757912-21f4fe3a7200?q=80&w=800&auto=format&fit=crop'
  },
  {
    code: 'LHR',
    city: { en: 'London, UK', fr: 'Londres, Royaume-Uni', ar: 'لندن، المملكة المتحدة' },
    airport: 'London Heathrow (LHR)',
    img: 'https://images.unsplash.com/photo-1513635269975-59663e0ac1ad?q=80&w=800&auto=format&fit=crop'
  },
  {
    code: 'JED',
    city: { en: 'Jeddah, Saudi Arabia', fr: 'Djeddah, Arabie Saoudite', ar: 'جدة، المملكة العربية السعودية' },
    airport: 'King Abdulaziz (JED)',
    img: 'https://images.unsplash.com/photo-1586724237569-f3d0c1dee8c6?q=80&w=800&auto=format&fit=crop'
  }
];
