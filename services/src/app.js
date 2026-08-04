const STORAGE_KEY = 'lindnerCart_v2';
const LANG_KEY = 'lindnerLang';
let cart = [];
let data = [];

// ============================================================
//  Mehrsprachigkeit (DE/EN)
// ============================================================
const I18N = {
  de: {
    skipLink: 'Zum Inhalt springen',
    heroEyebrowText: 'Lindner Group · Nachhaltiges Bauen 2026',
    cartFabLabel: 'Merkliste öffnen',
    cartFabText: 'Merkliste',
    heroLead: 'Von der digitalen Bestandsaufnahme über Ökobilanzierung bis zur Zertifizierung – ein ganzheitliches Leistungsportfolio für zirkuläres und ESG-konformes Bauen.',
    statLabelLeistungen: 'Leistungen',
    statLabelKompetenzfelder: 'Kompetenzfelder',
    statLabelKreislaeufe: 'Kreisläufe',
    sectionIntroHeading: 'Unser Leistungsspektrum',
    sectionIntroText: 'Filtern Sie nach Kompetenzfeld oder erkunden Sie alle Leistungen im Überblick.',
    filterBarLabel: 'Leistungen filtern',
    filterAll: 'Alle',
    backBtnText: '← Zurück zur Leistungsübersicht',
    overviewHeading: 'Ihre Auswahl',
    overviewSendBtn: 'Anfrage senden',
    overviewAddMoreText: 'Weitere Leistungen hinzufügen',
    overviewPdfText: 'PDF-Export',
    overviewClearText: 'Auswahl löschen',
    overviewSubtitleEmpty: 'Sie haben noch keine Leistungen vorgemerkt.',
    overviewSubtitleFilled: (n, g) => 'Sie haben ' + n + ' Leistung' + (n !== 1 ? 'en' : '') + ' aus ' + g + ' Kompetenzfeld' + (g !== 1 ? 'ern' : '') + ' vorgemerkt.',
    footerHeading: 'Lassen Sie uns <em>gemeinsam</em> bauen.',
    footerSubtitle: 'Nachhaltigkeit ist kein Zusatz – sie ist die Grundlage jeder zukunftsfähigen Architektur.',
    footerTagEuTaxonomy: 'EU-Taxonomie',
    footerAddressHeading: 'Adresse',
    footerCountryName: 'Deutschland',
    footerContactHeading: 'Kontakt',
    footerAnsprechpartnerHeading: 'Ansprechpartner',
    footerAnsprechpartnerRole: 'Nachhaltiges Bauen',
    footerFollowHeading: 'Folgen Sie uns',
    footerCopy: '© 2026 Lindner Group – Nachhaltiges Bauen - Aufgrund der laufenden Entwicklung sind Änderungen vorbehalten',
    drawerTitle: 'Ihre Merkliste',
    drawerCloseLabel: 'Schließen',
    drawerEmptyLine1: 'Ihre Merkliste ist leer.',
    drawerEmptyLine2: 'Wählen Sie Leistungen aus, um sie hier zu sammeln.',
    drawerClearBtn: 'Alle löschen',
    drawerPdfText: 'PDF',
    drawerToOverviewBtn: 'Zur Auswahl →',
    cartBarLabel: 'Leistung(en) vorgemerkt',
    cartShowListText: 'Liste ansehen',
    cartShowListLabel: 'Merkliste anzeigen',
    cartToOverviewBtn: 'Zur Auswahl →',
    cartResetBtn: 'Zurücksetzen',
    modalCloseLabel: 'Schließen',
    modalTitle: 'Anfrage stellen',
    modalSub: 'Wir erstellen Ihnen gerne ein maßgeschneidertes Angebot.',
    modalSelectedHeading: 'Gewählte Leistungen',
    labelName: 'Name *',
    labelCompany: 'Firma *',
    labelEmail: 'E-Mail *',
    labelPhone: 'Telefon',
    labelMessage: 'Nachricht',
    placeholderName: 'Max Mustermann',
    placeholderCompany: 'Muster GmbH',
    placeholderEmail: 'max@firma.de',
    placeholderPhone: '+49 123 456789',
    placeholderMessage: 'Ihre Projektdetails oder Fragen...',
    modalSubmitBtn: 'Anfrage per E-Mail senden',
    modalSuccessHeading: 'Anfrage übermittelt',
    modalSuccessText: 'Vielen Dank – Ihre Anfrage ist bei uns eingegangen. Wir melden uns zeitnah bei Ihnen. Bei Rückfragen erreichen Sie uns auch direkt unter <a href="mailto:nachhaltiges.bauen@lindner-group.com">nachhaltiges.bauen@lindner-group.com</a>.',
    modalSuccessCloseBtn: 'Schließen',
    resultLabel: 'Ergebnis',
    groupCount: (n) => String(n).padStart(2, '0') + ' Leistung' + (n === 1 ? '' : 'en'),
    cartAddLabel: (inCart) => inCart ? 'Hinzugefügt' : 'Zur Anfrage hinzufügen',
    cartAddText: (inCart) => inCart ? 'Hinzugefügt' : 'Zur Anfrage',
    requiresNote: (names) => 'Benötigt üblicherweise: ' + names,
    deptBadgesAriaLabel: 'Durchführende Abteilungen',
    requiresBannerText: (title, names) => '„' + title + '“ wird üblicherweise zusammen mit ' + names + ' beauftragt.',
    requiresBannerYes: 'Ebenfalls hinzufügen',
    requiresBannerNo: 'Nein, danke',
    cartChipRemoveLabel: (code) => code + ' entfernen',
    drawerItemRemoveLabel: 'Entfernen',
    overviewRemoveBtnText: 'Entfernen',
    toastCartEmpty: 'Ihre Merkliste ist leer.',
    toastLoadError: 'Leistungen konnten nicht geladen werden. Bitte Seite neu laden.',
    toastAnfrageSavedNotMailed: 'Anfrage gespeichert. Bitte alternativ direkt an nachhaltiges.bauen@lindner-group.com wenden, falls Sie zeitnah nichts von uns hören.',
    toastAnfrageFailed: 'Anfrage konnte nicht übermittelt werden. Bitte später erneut versuchen oder direkt an nachhaltiges.bauen@lindner-group.com wenden.',
    toastPdfLoading: 'Lädt...',
    toastPdfFailedPrefix: 'PDF konnte nicht erstellt werden: ',
    pdfLocale: 'de-DE',
    pdfEyebrow: 'NACHHALTIGES BAUEN 2026',
    pdfHeroLine1: 'Ihre',
    pdfHeroLine2: 'Leistungsauswahl',
    pdfCreatedOn: (dateStr) => 'Erstellt am ' + dateStr,
    pdfToc: 'Inhaltsverzeichnis',
    pdfRunningHeaderBrand: 'Nachhaltiges Bauen',
    pdfRunningHeaderTitle: 'Ihre Leistungsauswahl',
    pdfScopeHeading: 'LEISTUNGSUMFANG',
    pdfScopeHeadingContd: 'LEISTUNGSUMFANG (Forts.)',
    pdfClosingHeading: 'Lassen Sie uns gemeinsam bauen.',
    pdfPageLabel: (current, total) => 'Seite ' + current + ' von ' + total,
    pdfFilename: 'Lindner_Leistungsauswahl.pdf',
  },
  en: {
    skipLink: 'Skip to content',
    heroEyebrowText: 'Lindner Group · Sustainable Construction 2026',
    cartFabLabel: 'Open watchlist',
    cartFabText: 'Watchlist',
    heroLead: 'From digital building surveys to life cycle assessment and certification – a holistic service portfolio for circular, ESG-compliant construction.',
    statLabelLeistungen: 'Services',
    statLabelKompetenzfelder: 'Competence Fields',
    statLabelKreislaeufe: 'Cycles',
    sectionIntroHeading: 'Our Service Portfolio',
    sectionIntroText: 'Filter by competence field or browse all services at a glance.',
    filterBarLabel: 'Filter services',
    filterAll: 'All',
    backBtnText: '← Back to service overview',
    overviewHeading: 'Your Selection',
    overviewSendBtn: 'Send Inquiry',
    overviewAddMoreText: 'Add more services',
    overviewPdfText: 'Export PDF',
    overviewClearText: 'Clear selection',
    overviewSubtitleEmpty: 'You have not selected any services yet.',
    overviewSubtitleFilled: (n, g) => 'You have selected ' + n + ' service' + (n !== 1 ? 's' : '') + ' from ' + g + ' competence field' + (g !== 1 ? 's' : '') + '.',
    footerHeading: 'Let’s build <em>together</em>.',
    footerSubtitle: 'Sustainability is not an add-on – it is the foundation of every future-proof building.',
    footerTagEuTaxonomy: 'EU Taxonomy',
    footerAddressHeading: 'Address',
    footerCountryName: 'Germany',
    footerContactHeading: 'Contact',
    footerAnsprechpartnerHeading: 'Contact Person',
    footerAnsprechpartnerRole: 'Sustainable Construction',
    footerFollowHeading: 'Follow Us',
    footerCopy: '© 2026 Lindner Group – Sustainable Construction - Subject to change due to ongoing development',
    drawerTitle: 'Your Watchlist',
    drawerCloseLabel: 'Close',
    drawerEmptyLine1: 'Your watchlist is empty.',
    drawerEmptyLine2: 'Select services to collect them here.',
    drawerClearBtn: 'Clear all',
    drawerPdfText: 'PDF',
    drawerToOverviewBtn: 'View selection →',
    cartBarLabel: 'Service(s) selected',
    cartShowListText: 'View list',
    cartShowListLabel: 'Show watchlist',
    cartToOverviewBtn: 'View selection →',
    cartResetBtn: 'Reset',
    modalCloseLabel: 'Close',
    modalTitle: 'Submit Inquiry',
    modalSub: 'We would be happy to prepare a tailored offer for you.',
    modalSelectedHeading: 'Selected Services',
    labelName: 'Name *',
    labelCompany: 'Company *',
    labelEmail: 'Email *',
    labelPhone: 'Phone',
    labelMessage: 'Message',
    placeholderName: 'Jane Doe',
    placeholderCompany: 'Acme Inc.',
    placeholderEmail: 'jane@company.com',
    placeholderPhone: '+1 234 567890',
    placeholderMessage: 'Your project details or questions...',
    modalSubmitBtn: 'Send Inquiry by Email',
    modalSuccessHeading: 'Inquiry Submitted',
    modalSuccessText: 'Thank you – your inquiry has reached us. We will get back to you shortly. If you have any questions, you can also reach us directly at <a href="mailto:nachhaltiges.bauen@lindner-group.com">nachhaltiges.bauen@lindner-group.com</a>.',
    modalSuccessCloseBtn: 'Close',
    resultLabel: 'Result',
    groupCount: (n) => String(n).padStart(2, '0') + ' Service' + (n === 1 ? '' : 's'),
    cartAddLabel: (inCart) => inCart ? 'Added' : 'Add to inquiry',
    cartAddText: (inCart) => inCart ? 'Added' : 'Add',
    requiresNote: (names) => 'Typically requires: ' + names,
    deptBadgesAriaLabel: 'Departments Involved',
    requiresBannerText: (title, names) => '“' + title + '” is typically ordered together with ' + names + '.',
    requiresBannerYes: 'Add as well',
    requiresBannerNo: 'No, thanks',
    cartChipRemoveLabel: (code) => 'Remove ' + code,
    drawerItemRemoveLabel: 'Remove',
    overviewRemoveBtnText: 'Remove',
    toastCartEmpty: 'Your watchlist is empty.',
    toastLoadError: 'Services could not be loaded. Please reload the page.',
    toastAnfrageSavedNotMailed: 'Inquiry saved. If you do not hear from us shortly, please contact nachhaltiges.bauen@lindner-group.com directly.',
    toastAnfrageFailed: 'Inquiry could not be submitted. Please try again later or contact nachhaltiges.bauen@lindner-group.com directly.',
    toastPdfLoading: 'Loading...',
    toastPdfFailedPrefix: 'PDF could not be created: ',
    pdfLocale: 'en-GB',
    pdfEyebrow: 'SUSTAINABLE CONSTRUCTION 2026',
    pdfHeroLine1: 'Your',
    pdfHeroLine2: 'Service Selection',
    pdfCreatedOn: (dateStr) => 'Created on ' + dateStr,
    pdfToc: 'Table of Contents',
    pdfRunningHeaderBrand: 'Sustainable Construction',
    pdfRunningHeaderTitle: 'Your Service Selection',
    pdfScopeHeading: 'SCOPE OF SERVICES',
    pdfScopeHeadingContd: 'SCOPE OF SERVICES (cont’d)',
    pdfClosingHeading: 'Let’s build together.',
    pdfPageLabel: (current, total) => 'Page ' + current + ' of ' + total,
    pdfFilename: 'Lindner_Service_Selection.pdf',
  },
};

function getLang() {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'de' || saved === 'en') return saved;
  } catch (e) { /* localStorage nicht verfuegbar */ }
  return 'de';
}

function setLang(lang) {
  try { localStorage.setItem(LANG_KEY, lang); } catch (e) { /* localStorage nicht verfuegbar */ }
  document.documentElement.setAttribute('lang', lang);
}

function t(key, ...args) {
  const dict = I18N[getLang()] || I18N.de;
  const entry = key in dict ? dict[key] : I18N.de[key];
  return typeof entry === 'function' ? entry(...args) : entry;
}

const STATIC_TEXT_MAP = [
  ['skipLink', 'skipLink'],
  ['heroEyebrowText', 'heroEyebrowText'],
  ['cartFabText', 'cartFabText'],
  ['heroLead', 'heroLead'],
  ['statLabelLeistungen', 'statLabelLeistungen'],
  ['statLabelKompetenzfelder', 'statLabelKompetenzfelder'],
  ['statLabelKreislaeufe', 'statLabelKreislaeufe'],
  ['sectionIntroHeading', 'sectionIntroHeading'],
  ['sectionIntroText', 'sectionIntroText'],
  ['backBtn', 'backBtnText'],
  ['overviewHeading', 'overviewHeading'],
  ['overviewSendBtn', 'overviewSendBtn'],
  ['overviewAddMoreText', 'overviewAddMoreText'],
  ['overviewPdfText', 'overviewPdfText'],
  ['overviewClearText', 'overviewClearText'],
  ['footerSubtitle', 'footerSubtitle'],
  ['footerTagEuTaxonomy', 'footerTagEuTaxonomy'],
  ['footerAddressHeading', 'footerAddressHeading'],
  ['footerCountryName', 'footerCountryName'],
  ['footerContactHeading', 'footerContactHeading'],
  ['footerAnsprechpartnerHeading', 'footerAnsprechpartnerHeading'],
  ['footerAnsprechpartnerRole', 'footerAnsprechpartnerRole'],
  ['footerFollowHeading', 'footerFollowHeading'],
  ['footerCopy', 'footerCopy'],
  ['drawerTitle', 'drawerTitle'],
  ['drawerClearBtn', 'drawerClearBtn'],
  ['drawerPdfText', 'drawerPdfText'],
  ['drawerToOverviewBtn', 'drawerToOverviewBtn'],
  ['cartBarLabel', 'cartBarLabel'],
  ['cartShowListBtn', 'cartShowListText'],
  ['cartToOverviewBtn', 'cartToOverviewBtn'],
  ['cartResetBtn', 'cartResetBtn'],
  ['modalTitle', 'modalTitle'],
  ['modalSub', 'modalSub'],
  ['modalSelectedHeading', 'modalSelectedHeading'],
  ['labelName', 'labelName'],
  ['labelCompany', 'labelCompany'],
  ['labelEmail', 'labelEmail'],
  ['labelPhone', 'labelPhone'],
  ['labelMessage', 'labelMessage'],
  ['modalSubmitBtn', 'modalSubmitBtn'],
  ['modalSuccessHeading', 'modalSuccessHeading'],
  ['modalSuccessCloseBtn', 'modalSuccessCloseBtn'],
];

function applyStaticTranslations() {
  STATIC_TEXT_MAP.forEach(([id, key]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = t(key);
  });

  const setAttr = (id, attr, key) => {
    const el = document.getElementById(id);
    if (el) el.setAttribute(attr, t(key));
  };
  setAttr('cartFab', 'aria-label', 'cartFabLabel');
  setAttr('filterBar', 'aria-label', 'filterBarLabel');
  setAttr('drawerCloseBtn', 'aria-label', 'drawerCloseLabel');
  setAttr('cartShowListBtn', 'aria-label', 'cartShowListLabel');
  setAttr('modalCloseBtn', 'aria-label', 'modalCloseLabel');

  const footerHeading = document.getElementById('footerHeading');
  if (footerHeading) footerHeading.innerHTML = t('footerHeading');
  const modalSuccessText = document.getElementById('modalSuccessText');
  if (modalSuccessText) modalSuccessText.innerHTML = t('modalSuccessText');

  const setPlaceholder = (id, key) => {
    const el = document.getElementById(id);
    if (el) el.placeholder = t(key);
  };
  setPlaceholder('inqName', 'placeholderName');
  setPlaceholder('inqCompany', 'placeholderCompany');
  setPlaceholder('inqEmail', 'placeholderEmail');
  setPlaceholder('inqPhone', 'placeholderPhone');
  setPlaceholder('inqMessage', 'placeholderMessage');
}

function updateLangSwitcherUI() {
  const lang = getLang();
  const de = document.getElementById('langBtnDe');
  const en = document.getElementById('langBtnEn');
  if (de) { de.classList.toggle('active', lang === 'de'); de.setAttribute('aria-pressed', lang === 'de' ? 'true' : 'false'); }
  if (en) { en.classList.toggle('active', lang === 'en'); en.setAttribute('aria-pressed', lang === 'en' ? 'true' : 'false'); }
}

function updateHeroStats() {
  const numEl = document.getElementById('statNumLeistungen');
  const groupNumEl = document.getElementById('statNumKompetenzfelder');
  if (numEl) numEl.textContent = String(data.length);
  if (groupNumEl) groupNumEl.textContent = String(new Set(data.map(d => d.group_key)).size);
}

function renderFilterBar() {
  const bar = document.getElementById('filterBar');
  if (!bar) return;
  const groups = [];
  data.forEach(item => {
    if (!groups.some(g => g.key === item.group_key)) {
      groups.push({ key: item.group_key, label: item.group });
    }
  });
  let html = '<button class="filter-btn active" type="button" aria-pressed="true" data-filter="all">' + escapeHtml(t('filterAll')) + '</button>';
  groups.forEach(g => {
    html += '<button class="filter-btn" type="button" aria-pressed="false" data-filter="' + escapeHtml(g.key) + '">' + escapeHtml(g.label) + '</button>';
  });
  bar.innerHTML = html;
}

async function switchLang(lang) {
  if (lang !== 'de' && lang !== 'en') lang = 'de';
  if (lang === getLang()) return;

  const activeBtn = document.querySelector('.filter-btn.active');
  const activeFilter = activeBtn ? activeBtn.dataset.filter : 'all';

  setLang(lang);
  updateLangSwitcherUI();
  applyStaticTranslations();

  try {
    await loadLeistungen();
  } catch (e) {
    console.warn('Leistungen konnten nicht geladen werden:', e);
    showToast(t('toastLoadError'), true);
    return;
  }

  updateHeroStats();
  renderFilterBar();
  renderAll();
  setupFilters();

  const target = document.querySelector('.filter-btn[data-filter="' + activeFilter + '"]') || document.querySelector('.filter-btn[data-filter="all"]');
  if (target) {
    document.querySelectorAll('.filter-btn').forEach(b => { b.classList.remove('active'); b.setAttribute('aria-pressed', 'false'); });
    target.classList.add('active');
    target.setAttribute('aria-pressed', 'true');
    applyFilter(target.dataset.filter);
  }

  updateCartUI();
  const overview = document.getElementById('overviewPage');
  if (overview && overview.classList.contains('active')) renderOverview();
}

// ============================================================
//  Hilfsfunktionen
// ============================================================
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function showToast(message, isError) {
  let toast = document.getElementById('appToast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'appToast';
    toast.className = 'app-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.toggle('app-toast--error', !!isError);
  toast.classList.add('visible');
  clearTimeout(toast._hideTimer);
  toast._hideTimer = setTimeout(() => toast.classList.remove('visible'), 4000);
}

// ============================================================
//  Fokus-Trap (Modal/Drawer)
// ============================================================
function trapFocus(container) {
  const focusable = container.querySelectorAll(
    'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])'
  );
  if (!focusable.length) return null;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const handler = (e) => {
    if (e.key !== 'Tab') return;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  container.addEventListener('keydown', handler);
  return handler;
}

function formatResultList(resultLines) {
  return (resultLines || [])
    .filter(r => r && r.trim())
    .map(r => '<li>' + escapeHtml(r.trim()) + '</li>')
    .join('');
}

// ============================================================
//  Abteilungs-Badges rendern (Web)
// ============================================================
function renderRequiresNote(item) {
  if (!item.requires || item.requires.length === 0) return '';
  const titles = item.requires.map(code => {
    const req = data.find(d => d.code === code);
    return escapeHtml(req ? req.title : code);
  }).join(', ');
  return '<p class="requires-note">' + t('requiresNote', titles) + '</p>';
}

function renderDeptBadges(item) {
  if (!item.depts || item.depts.length === 0) return '';
  const badges = item.depts.map(dept =>
    '<span class="dept-badge dept-badge--' + escapeHtml(dept.color) + '">' +
      '<span class="dept-badge__icon" aria-hidden="true">🏢</span>' +
      escapeHtml(dept.label) +
    '</span>'
  ).join('');
  return '<div class="dept-badge-row" aria-label="' + escapeHtml(t('deptBadgesAriaLabel')) + '">' + badges + '</div>';
}

// ============================================================
//  Persistenz (localStorage)
// ============================================================
function saveCart() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cart));
  } catch (e) {
    console.warn('Cart konnte nicht gespeichert werden:', e);
  }
}

function loadCart() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        cart = parsed.filter(c => c && c.code && data.some(d => d.code === c.code));
      }
    }
  } catch (e) {
    console.warn('Cart konnte nicht geladen werden:', e);
    cart = [];
  }
}

// ============================================================
//  Logo: SVG -> PNG rastern (für PDF)
// ============================================================
window._lindnerLogoPNG = null;

function preloadLogo() {
  if (!window.LINDNER_LOGO) {
    console.warn('Logo nicht eingebettet (logo.js fehlt) – PDF nutzt Text-Fallback.');
    return;
  }
  window._lindnerLogoPNG = window.LINDNER_LOGO;
  const img = new Image();
  img.onload = () => { window._lindnerLogoRatio = img.naturalWidth / img.naturalHeight; };
  img.src = window.LINDNER_LOGO;
}

// ============================================================
//  PDF-Export (lädt jsPDF on-demand vom CDN)
// ============================================================
let _jspdfLoadPromise = null;

function loadJsPDF() {
  if (window.jspdf) return Promise.resolve();
  if (_jspdfLoadPromise) return _jspdfLoadPromise;
  _jspdfLoadPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
    s.integrity = 'sha512-qZvrmS2ekKPF2mSznTQsxqPgnpkI4DNTlrdUmTzrDgektczlKNRRhy5X5AAOnx5S09ydFYWWNSfcEqDTTHgtNA==';
    s.crossOrigin = 'anonymous';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { _jspdfLoadPromise = null; reject(new Error('jsPDF Ladevorgang fehlgeschlagen')); };
    document.head.appendChild(s);
  });
  return _jspdfLoadPromise;
}

// PDF-Farbpalette (neue Markenfarben)
const PDF_COLORS = {
  petrol:     [53, 98, 113],   // #356271  Hauptfarbe
  petrolDark: [36, 76, 90],    // #244C5A
  petrolDeep: [4, 68, 89],     // #044459
  navy:       [4, 68, 89],     // #044459
  accentRed:  [174, 12, 30],   // #AE0C1E
  bgSubtle:   [248, 250, 251],
  textMuted:  [107, 122, 124],
  border:     [220, 228, 230],
  white:      [255, 255, 255]
};

const PDF_LAYOUT = { PW: 210, PH: 297, M: 18, BOTTOM: 279 };

// Registriert die eingebettete Nunito-Schrift in jsPDF (falls vorhanden)
function registerFonts(doc) {
  if (!window.LINDNER_FONTS) {
    console.warn('Nunito-Schrift nicht gefunden – nutze Helvetica (Sonderzeichen ggf. fehlerhaft).');
    return 'helvetica';
  }
  doc.addFileToVFS('Nunito-Regular.ttf', window.LINDNER_FONTS.regular);
  doc.addFont('Nunito-Regular.ttf', 'Nunito', 'normal');
  doc.addFileToVFS('Nunito-Bold.ttf', window.LINDNER_FONTS.bold);
  doc.addFont('Nunito-Bold.ttf', 'Nunito', 'bold');
  return 'Nunito';
}

async function exportCartToPDF(evt) {
  if (cart.length === 0) {
    showToast(t('toastCartEmpty'), true);
    return;
  }

  const btn = evt && evt.currentTarget;
  let originalHTML = '';
  if (btn) {
    originalHTML = btn.innerHTML;
    btn.innerHTML = '<span class="action-btn-icon">⏳</span><span>' + escapeHtml(t('toastPdfLoading')) + '</span>';
    btn.disabled = true;
  }

  try {
    await loadJsPDF();
    buildPDF();
  } catch (e) {
    showToast(t('toastPdfFailedPrefix') + e.message, true);
    console.error(e);
  } finally {
    if (btn) {
      btn.innerHTML = originalHTML;
      btn.disabled = false;
    }
  }
}

function buildPDF() {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });

  const FONT = registerFonts(doc);
  const C = PDF_COLORS;
  const { PW, PH, M, BOTTOM } = PDF_LAYOUT;
  const CW = PW - 2 * M;

  // --- Helfer ---
  const setFill = (c) => doc.setFillColor(c[0], c[1], c[2]);
  const setText = (c) => doc.setTextColor(c[0], c[1], c[2]);
  const setDraw = (c) => doc.setDrawColor(c[0], c[1], c[2]);
  const font = (style) => doc.setFont(FONT, style);

  const today = new Date().toLocaleDateString(t('pdfLocale'), { day: '2-digit', month: 'long', year: 'numeric' });
  const groups = [...new Set(cart.map(c => c.code[0]))];

  // Reihenfolge der Leistungen entspricht der Reihenfolge in `data`
  const items = data.filter(d => cart.some(c => c.code === d.code));

  // ============================================================
  //  SEITE 1 – DECKBLATT
  // ============================================================
  setFill(C.petrol);
  doc.rect(0, 0, PW, PH, 'F');

  setFill(C.petrolDeep);
  doc.rect(0, 0, PW, 70, 'F');

  if (window._lindnerLogoPNG) {
    const logoH = 14;
    const logoW = logoH * (window._lindnerLogoRatio || 3.7);
    doc.addImage(window._lindnerLogoPNG, 'PNG', M, 28, logoW, logoH);
  } else {
    font('bold');
    doc.setFontSize(26);
    setText(C.white);
    doc.text('LINDNER', M, 40);
  }

  font('bold');
  doc.setFontSize(11);
  setText(C.white);
  doc.text(t('pdfEyebrow'), M, 58);

  font('bold');
  doc.setFontSize(34);
  setText(C.white);
  doc.text(t('pdfHeroLine1'), M, 150);
  doc.text(t('pdfHeroLine2'), M, 166);

  font('normal');
  doc.setFontSize(12);
  doc.text(t('pdfCreatedOn', today), M, 182);

  font('bold');
  doc.setFontSize(40);
  doc.text(String(items.length), M, 240);
  doc.text(String(groups.length), M + 50, 240);
  font('normal');
  doc.setFontSize(10);
  doc.text(t('statLabelLeistungen'), M, 248);
  doc.text(t('statLabelKompetenzfelder'), M + 50, 248);

  // ============================================================
  //  SEITE 2 – INHALTSVERZEICHNIS
  // ============================================================
  doc.addPage();
  let y = 30;

  font('bold');
  doc.setFontSize(22);
  setText(C.navy);
  doc.text(t('pdfToc'), M, y);
  setDraw(C.petrol);
  doc.setLineWidth(1.2);
  doc.line(M, y + 3, M + 45, y + 3);
  y += 18;

  const groupNames = {};
  items.forEach(it => { groupNames[it.group] = true; });

  Object.keys(groupNames).forEach(groupName => {
    const groupItems = items.filter(it => it.group === groupName);

    font('bold');
    doc.setFontSize(11);
    setText(C.petrol);
    doc.text(groupName.toUpperCase(), M, y);
    y += 8;

    groupItems.forEach(it => {
      font('normal');
      doc.setFontSize(10);
      setText(C.navy);
      doc.text(it.code, M + 4, y);
      const titleMax = CW - 30;
      let title = it.title;
      while (doc.getTextWidth(title) > titleMax && title.length > 10) {
        title = title.slice(0, -4) + '…';
      }
      doc.text(title, M + 20, y);
      y += 7;
      if (y > BOTTOM - 10) { doc.addPage(); y = 30; }
    });
    y += 4;
  });

  // ============================================================
  //  AB SEITE 3 – LEISTUNGEN
  // ============================================================
  doc.addPage();
  y = 24;

  function drawRunningHeader() {
    setFill(C.petrol);
    doc.rect(0, 0, PW, 14, 'F');
    font('bold');
    doc.setFontSize(8);
    setText(C.white);
    doc.text('LINDNER', M, 9);
    font('normal');
    doc.setFontSize(7);
    doc.text(t('pdfRunningHeaderBrand'), M + 24, 9);
    font('bold');
    doc.setFontSize(8);
    doc.text(t('pdfRunningHeaderTitle'), PW - M, 9, { align: 'right' });
  }

  function drawFooter() {
    const fy = PH - 10;
    setDraw(C.border);
    doc.setLineWidth(0.3);
    doc.line(M, fy - 4, PW - M, fy - 4);
    font('normal');
    doc.setFontSize(7);
    setText(C.textMuted);
    doc.text('Lindner Group KG · Bahnhofstraße 29 · 94424 Arnstorf', M, fy);
    doc.text('nachhaltiges.bauen@lindner-group.com', PW / 2, fy, { align: 'center' });
  }

  function newPage() {
    drawFooter();
    doc.addPage();
    drawRunningHeader();
    y = 24;
  }

  function ensureSpace(needed) {
    if (y + needed > BOTTOM) newPage();
  }

  drawRunningHeader();

  let currentGroup = null;

  // PDF-Farben für Abteilungs-Badges
  const BADGE_COLORS = {
    petrol: { bg: [235, 244, 247], text: [36,  76,  90], border: [53,  98, 113] },
    navy:   { bg: [229, 239, 242], text: [4,   68,  89], border: [4,   68,  89] },
    red:    { bg: [248, 229, 231], text: [174, 12,  30], border: [174, 12,  30] },
  };

  items.forEach((item) => {
    // Gruppen-Trennüberschrift
    if (item.group !== currentGroup) {
      currentGroup = item.group;
      ensureSpace(20);
      font('bold');
      doc.setFontSize(13);
      setText(C.petrolDeep);
      doc.text(item.group, M, y);
      setDraw(C.petrol);
      doc.setLineWidth(0.8);
      doc.line(M, y + 2.5, M + 40, y + 2.5);
      y += 12;
    }

    ensureSpace(40);

    // Code-Badge
    setFill(C.petrol);
    doc.roundedRect(M, y, 18, 8, 1.5, 1.5, 'F');
    font('bold');
    doc.setFontSize(9);
    setText(C.white);
    doc.text(item.code, M + 9, y + 5.6, { align: 'center' });

    // Titel
    doc.setFontSize(14);
    setText(C.navy);
    const titleLines = doc.splitTextToSize(item.title, CW - 26);
    doc.text(titleLines, M + 26, y + 5.8);
    y += Math.max(10, titleLines.length * 6) + 5;

    setDraw(C.border);
    doc.setLineWidth(0.3);
    doc.line(M, y, PW - M, y);
    y += 6;

    // ── NEU: Abteilungs-Badges im PDF ────────────────────────
    if (item.depts && item.depts.length > 0) {
      ensureSpace(12);

      const BADGE_H      = 6;
      const BADGE_RADIUS = 1.5;
      const BADGE_PAD_X  = 3;
      const BADGE_GAP    = 3;

      font('bold');
      doc.setFontSize(6.5);

      let bx = M;

      item.depts.forEach((dept) => {
        const colors = BADGE_COLORS[dept.color] || BADGE_COLORS.petrol;
        const label  = dept.label;

        const textW  = doc.getTextWidth(label);
        const badgeW = textW + BADGE_PAD_X * 2 + 1;

        // Zeilenumbruch falls kein Platz mehr
        if (bx + badgeW > PW - M) {
          bx  = M;
          y  += BADGE_H + 2;
          ensureSpace(BADGE_H + 4);
        }

        // Hintergrund + Rahmen
        doc.setFillColor(colors.bg[0], colors.bg[1], colors.bg[2]);
        doc.setDrawColor(colors.border[0], colors.border[1], colors.border[2]);
        doc.setLineWidth(0.3);
        doc.roundedRect(bx, y - BADGE_H + 1, badgeW, BADGE_H, BADGE_RADIUS, BADGE_RADIUS, 'FD');

        // Text
        doc.setTextColor(colors.text[0], colors.text[1], colors.text[2]);
        doc.text(label, bx + BADGE_PAD_X, y - 0.8);

        bx += badgeW + BADGE_GAP;
      });

      y += BADGE_H + 4;
      font('normal');
    }
    // ─────────────────────────────────────────────────────────

    // Leistungsumfang
    ensureSpace(14);
    font('bold');
    doc.setFontSize(7);
    setText(C.petrol);
    doc.text(t('pdfScopeHeading'), M, y);
    y += 5;

    font('normal');
    doc.setFontSize(9);
    setText(C.textMuted);
    item.details.forEach((detail) => {
      const lines = doc.splitTextToSize(detail, CW - 7);
      const blockH = lines.length * 4.2 + 1.5;
      if (y + blockH > BOTTOM) {
        newPage();
        font('bold');
        doc.setFontSize(7);
        setText(C.petrol);
        doc.text(t('pdfScopeHeadingContd'), M, y);
        y += 5;
        font('normal');
        doc.setFontSize(9);
        setText(C.textMuted);
      }
      setFill(C.petrol);
      doc.rect(M, y - 1.2, 3, 0.6, 'F');
      doc.text(lines, M + 5, y);
      y += blockH;
    });
    y += 6;

    // Ergebnis-Box
    const resultLines = (item.result || []).filter(r => r && r.trim());
    const resultBoxH = 11 + resultLines.length * 4.5 + 6;
    ensureSpace(Math.min(resultBoxH, 30));
    const actualBoxH = Math.min(resultBoxH, BOTTOM - y);
    if (actualBoxH > 5) {
      setFill(C.bgSubtle);
      setDraw(C.border);
      doc.setLineWidth(0.3);
      doc.roundedRect(M, y, CW, actualBoxH, 2, 2, 'FD');
      setFill(C.petrol);
      doc.rect(M, y, 40, 1.2, 'F');
      font('bold');
      doc.setFontSize(7);
      setText(C.petrol);
      doc.text(t('resultLabel').toUpperCase(), M + 4, y + 7);

      font('normal');
      doc.setFontSize(9);
      setText(C.navy);
      let ry = y + 11;
      resultLines.forEach((line) => {
        if (ry + 4 > y + actualBoxH - 2) return;
        setFill(C.petrol);
        doc.circle(M + 4.5, ry - 1.3, 0.8, 'F');
        doc.text(line.trim(), M + 8, ry);
        ry += 4.5;
      });
      y += actualBoxH + 10;
    }
  });

  // Abschluss-Block
  ensureSpace(30);
  setFill(C.petrolDeep);
  doc.roundedRect(M, y, CW, 24, 3, 3, 'F');
  font('bold');
  doc.setFontSize(11);
  setText(C.white);
  doc.text(t('pdfClosingHeading'), M + 6, y + 9);
  font('normal');
  doc.setFontSize(8);
  doc.text('nachhaltiges.bauen@lindner-group.com  ·  +49 8723 20-0', M + 6, y + 16);

  drawFooter();

  // Seitenzahlen (ab Seite 3; Deckblatt + TOC ohne Nummer)
  const totalPages = doc.internal.getNumberOfPages();
  for (let i = 3; i <= totalPages; i++) {
    doc.setPage(i);
    font('normal');
    doc.setFontSize(7);
    setText(C.textMuted);
    doc.text(t('pdfPageLabel', i - 2, totalPages - 2), PW - M, PH - 10, { align: 'right' });
  }

  doc.save(t('pdfFilename'));
}

// ============================================================
//  Reveal-Animation
// ============================================================
const revealObserver = new IntersectionObserver(function (entries) {
  entries.forEach(function (entry) {
    if (entry.isIntersecting) {
      entry.target.classList.add('visible');
      revealObserver.unobserve(entry.target);
    }
  });
}, { threshold: 0.1 });

function observeNew() {
  document.querySelectorAll('.reveal:not(.visible)').forEach(el => revealObserver.observe(el));
}

// ============================================================
//  Leistungsdaten laden (Backend-API statt Build-Time-Embed)
// ============================================================
async function loadLeistungen() {
  const response = await fetch('/api/leistungen?lang=' + getLang());
  if (!response.ok) throw new Error('HTTP ' + response.status);
  data = await response.json();
}

// ============================================================
//  Initialisierung
// ============================================================
async function init() {
  const overviewPage = document.getElementById('overviewPage');
  const drawerWrap = document.getElementById('cartDrawerWrap');
  const cartModal = document.getElementById('cartModal');
  const mainContent = document.getElementById('mainContent');
  const mainFooter = document.getElementById('mainFooter');

  if (overviewPage) {
    overviewPage.classList.remove('active');
    overviewPage.setAttribute('aria-hidden', 'true');
    overviewPage.style.display = '';
  }
  if (drawerWrap) drawerWrap.classList.remove('open');
  if (cartModal) cartModal.classList.remove('open');
  if (mainContent) mainContent.style.display = '';
  if (mainFooter) mainFooter.style.display = '';
  document.body.style.overflow = '';

  setLang(getLang());
  updateLangSwitcherUI();
  applyStaticTranslations();

  try {
    await loadLeistungen();
  } catch (e) {
    console.warn('Leistungen konnten nicht geladen werden:', e);
    showToast(t('toastLoadError'), true);
    return;
  }

  loadCart();
  updateHeroStats();
  renderFilterBar();
  renderAll();
  setupFilters();
  updateCartUI();
  preloadLogo();
}

// ============================================================
//  Rendering: Karten
// ============================================================
function renderAll() {
  const content = document.getElementById('content');
  if (!content) return;

  const groups = {};
  data.forEach(item => {
    if (!groups[item.group]) groups[item.group] = { icon: item.icon, items: [] };
    groups[item.group].items.push(item);
  });

  let html = '';
  Object.entries(groups).forEach(([groupName, g]) => {
    html += '<section class="group-section reveal" data-group="' + escapeHtml(groupName) + '">';
    html +=   '<div class="group-header">';
    html +=     '<div class="group-header-left">';
    html +=       '<div class="group-icon" aria-hidden="true">' + g.icon + '</div>';
    html +=       '<h2>' + escapeHtml(groupName) + '</h2>';
    html +=     '</div>';
    html +=     '<div class="group-count">' + escapeHtml(t('groupCount', g.items.length)) + '</div>';
    html +=   '</div>';
    html +=   '<div class="grid">';
    g.items.forEach(item => {
      const inCart = cart.some(c => c.code === item.code);
      html += '<article class="card reveal" data-code="' + escapeHtml(item.code) + '">';
      html +=   '<div class="card-visual"><img src="/svg/' + escapeHtml(item.code) + '.svg" alt="" aria-hidden="true" loading="lazy"></div>';
      html +=   '<div class="card-body">';
      html +=     '<button class="card-toggle" aria-expanded="false" onclick="toggleCard(this)" onkeydown="handleCardKey(event, this)" type="button">';
      html +=       '<div class="card-header">';
      html +=         '<span class="code-badge">' + escapeHtml(item.code) + '</span>';
      html +=         '<div class="expand-icon" aria-hidden="true"></div>';
      html +=       '</div>';
      html +=       '<h3>' + escapeHtml(item.title) + '</h3>';
      html +=     '</button>';
      html +=     '<div class="card-details">';
      // ── NEU: Abteilungs-Badges (Web) ─────────────────────
      html +=       renderDeptBadges(item);
      // ─────────────────────────────────────────────────────
      html +=       '<ul>' + item.details.map(d => '<li>' + escapeHtml(d) + '</li>').join('') + '</ul>';
      html +=       renderRequiresNote(item);
      html +=       '<button class="cart-add-btn ' + (inCart ? 'active' : '') + '" type="button" onclick="toggleCartItem(event, \'' + escapeHtml(item.code) + '\')" aria-pressed="' + (inCart ? 'true' : 'false') + '" aria-label="' + escapeHtml(t('cartAddLabel', inCart)) + '" title="' + escapeHtml(t('cartAddLabel', inCart)) + '">';
      html +=         '<span class="cart-icon" aria-hidden="true">' + (inCart ? '✓' : '+') + '</span>';
      html +=         '<span class="cart-text">' + escapeHtml(t('cartAddText', inCart)) + '</span>';
      html +=       '</button>';
      html +=     '</div>';
      html +=   '</div>';
      html +=   '<div class="card-result">';
      html +=     '<div class="card-result-label">' + escapeHtml(t('resultLabel')) + '</div>';
      html +=     '<ul class="result-list">' + formatResultList(item.result) + '</ul>';
      html +=   '</div>';
      html += '</article>';
    });
    html +=   '</div>';
    html += '</section>';
  });

  content.innerHTML = html;
  observeNew();
}

function toggleCard(btn) {
  const card = btn.closest('.card');
  if (!card) return;
  const isExpanded = card.classList.toggle('expanded');
  btn.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
}

function handleCardKey(e, btn) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    toggleCard(btn);
  }
}

// ============================================================
//  Warenkorb-Logik
// ============================================================
function toggleCartItem(e, code) {
  e.stopPropagation();
  const item = data.find(d => d.code === code);
  if (!item) return;
  const idx = cart.findIndex(c => c.code === code);
  const btn = e.currentTarget;

  if (idx > -1) {
    cart.splice(idx, 1);
    setCartButton(btn, false);
    updateCartUI();
    return;
  }

  addToCart(item);
  setCartButton(btn, true);
  updateCartUI();

  const missing = (item.requires || []).filter(reqCode => !cart.some(c => c.code === reqCode));
  if (missing.length > 0) {
    const missingItems = missing.map(c => data.find(d => d.code === c)).filter(Boolean);
    if (missingItems.length > 0) showRequiresPrompt(item, missingItems);
  }
}

function addToCart(item) {
  if (cart.some(c => c.code === item.code)) return;
  cart.push({ code: item.code, title: item.title });
}

// ============================================================
//  Hinweis-Banner: "benötigt zusätzlich" (kein Zwang, Nutzer entscheidet)
// ============================================================
let _requiresBanner = null;

function hideRequiresPrompt() {
  if (_requiresBanner) {
    _requiresBanner.remove();
    _requiresBanner = null;
  }
}

function showRequiresPrompt(item, missingItems) {
  hideRequiresPrompt();
  const names = missingItems.map(m => escapeHtml(m.title)).join(', ');
  const banner = document.createElement('div');
  banner.className = 'requires-banner';
  banner.setAttribute('role', 'alert');
  banner.innerHTML =
    '<span>' + t('requiresBannerText', escapeHtml(item.title), '<strong>' + names + '</strong>') + '</span>' +
    '<div class="requires-banner-actions">' +
      '<button type="button" class="requires-banner-btn requires-banner-btn--yes">' + escapeHtml(t('requiresBannerYes')) + '</button>' +
      '<button type="button" class="requires-banner-btn requires-banner-btn--no">' + escapeHtml(t('requiresBannerNo')) + '</button>' +
    '</div>';
  banner.querySelector('.requires-banner-btn--yes').addEventListener('click', () => {
    missingItems.forEach(m => {
      addToCart(m);
      const cardBtn = document.querySelector('.card[data-code="' + m.code + '"] .cart-add-btn');
      if (cardBtn) setCartButton(cardBtn, true);
    });
    updateCartUI();
    hideRequiresPrompt();
  });
  banner.querySelector('.requires-banner-btn--no').addEventListener('click', hideRequiresPrompt);
  document.body.appendChild(banner);
  requestAnimationFrame(() => banner.classList.add('visible'));
  _requiresBanner = banner;
}

function setCartButton(btn, inCart) {
  if (!btn) return;
  btn.classList.toggle('active', inCart);
  btn.setAttribute('aria-pressed', inCart ? 'true' : 'false');
  btn.setAttribute('aria-label', t('cartAddLabel', inCart));
  btn.setAttribute('title', t('cartAddLabel', inCart));
  const icon = btn.querySelector('.cart-icon');
  const text = btn.querySelector('.cart-text');
  if (icon) icon.textContent = inCart ? '✓' : '+';
  if (text) text.textContent = t('cartAddText', inCart);
}

function removeFromCart(code) {
  cart = cart.filter(c => c.code !== code);
  const card = document.querySelector('.card[data-code="' + code + '"]');
  if (card) setCartButton(card.querySelector('.cart-add-btn'), false);
  updateCartUI();
}

function removeFromCartAndOverview(code) {
  removeFromCart(code);
  if (cart.length === 0) hideOverview();
}

function clearCart() {
  cart = [];
  document.querySelectorAll('.cart-add-btn').forEach(btn => setCartButton(btn, false));
  updateCartUI();
}

function updateCartUI() {
  saveCart();
  updateCartBar();
  updateCartFab();
  renderCartDrawer();
  renderOverview();
}

function updateCartBar() {
  const bar = document.getElementById('cartBar');
  const list = document.getElementById('cartList');
  const count = document.getElementById('cartCount');
  if (!bar || !list || !count) return;
  if (cart.length === 0) {
    bar.classList.remove('active');
    return;
  }
  bar.classList.add('active');
  count.textContent = cart.length;
  list.innerHTML = cart.map(c =>
    '<span class="cart-chip">' + escapeHtml(c.code) +
    '<button type="button" onclick="removeFromCart(\'' + escapeHtml(c.code) + '\')" aria-label="' + escapeHtml(t('cartChipRemoveLabel', c.code)) + '">×</button>' +
    '</span>'
  ).join('');
}

function updateCartFab() {
  const fab = document.getElementById('cartFab');
  const count = document.getElementById('fabCount');
  if (!fab || !count) return;
  if (cart.length > 0) {
    fab.classList.add('active');
    count.textContent = cart.length;
  } else {
    fab.classList.remove('active');
  }
}

// ============================================================
//  Drawer (Merkliste)
// ============================================================
function renderCartDrawer() {
  const body = document.getElementById('drawerBody');
  if (!body) return;
  if (cart.length === 0) {
    body.innerHTML = '<div class="drawer-empty"><p>' + escapeHtml(t('drawerEmptyLine1')) + '</p><p style="font-size:0.9rem;margin-top:8px;">' + escapeHtml(t('drawerEmptyLine2')) + '</p></div>';
    return;
  }
  body.innerHTML = cart.map(c => {
    const item = data.find(d => d.code === c.code);
    return '<div class="drawer-item">' +
      '<div class="drawer-item-code">' + escapeHtml(c.code) + '</div>' +
      '<div class="drawer-item-info">' +
        '<div class="drawer-item-title">' + escapeHtml(item ? item.title : c.title) + '</div>' +
        '<div class="drawer-item-group">' + escapeHtml(item ? item.group : '') + '</div>' +
      '</div>' +
      '<button class="drawer-item-remove" onclick="removeFromCart(\'' + escapeHtml(c.code) + '\')" type="button" aria-label="' + escapeHtml(t('drawerItemRemoveLabel')) + '">×</button>' +
    '</div>';
  }).join('');
}

let _drawerTrapHandler = null;
let _drawerLastFocused = null;

function openCartDrawer() {
  const wrap = document.getElementById('cartDrawerWrap');
  const drawer = document.getElementById('cartDrawer');
  if (!wrap) return;
  _drawerLastFocused = document.activeElement;
  wrap.classList.add('open');
  document.body.style.overflow = 'hidden';
  if (drawer) {
    _drawerTrapHandler = trapFocus(drawer);
    const closeBtn = drawer.querySelector('.drawer-close');
    if (closeBtn) closeBtn.focus();
  }
}

function closeCartDrawer() {
  const wrap = document.getElementById('cartDrawerWrap');
  const drawer = document.getElementById('cartDrawer');
  if (!wrap) return;
  wrap.classList.remove('open');
  const modal = document.getElementById('cartModal');
  if (!modal || !modal.classList.contains('open')) {
    document.body.style.overflow = '';
  }
  if (drawer && _drawerTrapHandler) {
    drawer.removeEventListener('keydown', _drawerTrapHandler);
    _drawerTrapHandler = null;
  }
  if (_drawerLastFocused) {
    _drawerLastFocused.focus();
    _drawerLastFocused = null;
  }
}

// ============================================================
//  Übersichtsseite
// ============================================================
function showOverview() {
  if (cart.length === 0) return;
  const mainContent = document.getElementById('mainContent');
  const mainFooter = document.getElementById('mainFooter');
  const cartBar = document.getElementById('cartBar');
  const drawerWrap = document.getElementById('cartDrawerWrap');
  const cartFab = document.getElementById('cartFab');
  const page = document.getElementById('overviewPage');

  if (mainContent) mainContent.style.display = 'none';
  if (mainFooter) mainFooter.style.display = 'none';
  if (cartBar) cartBar.classList.remove('active');
  if (drawerWrap) drawerWrap.classList.remove('open');
  if (cartFab) cartFab.classList.remove('active');
  document.body.style.overflow = '';

  if (page) {
    page.classList.add('active');
    page.setAttribute('aria-hidden', 'false');
  }
  window.scrollTo(0, 0);
  renderOverview();
  const heading = document.getElementById('overviewHeading');
  if (heading) heading.focus();
}

function hideOverview() {
  const mainContent = document.getElementById('mainContent');
  const mainFooter = document.getElementById('mainFooter');
  const overviewPage = document.getElementById('overviewPage');

  if (mainContent) { mainContent.style.display = ''; mainContent.removeAttribute('hidden'); }
  if (mainFooter) { mainFooter.style.display = ''; mainFooter.removeAttribute('hidden'); }
  if (overviewPage) {
    overviewPage.classList.remove('active');
    overviewPage.setAttribute('aria-hidden', 'true');
    overviewPage.style.display = '';
  }
  document.body.style.overflow = '';
  window.scrollTo(0, 0);
  updateCartUI();
  if (mainContent) mainContent.focus();
}

function renderOverview() {
  const grid = document.getElementById('overviewGrid');
  const subtitle = document.getElementById('overviewSubtitle');
  const summary = document.getElementById('overviewSummary');
  const actions = document.getElementById('overviewActions');
  if (!grid || !subtitle || !summary || !actions) return;

  if (cart.length === 0) {
    subtitle.textContent = t('overviewSubtitleEmpty');
    grid.innerHTML = '';
    summary.innerHTML = '';
    actions.style.display = 'none';
    return;
  }

  const groups = [...new Set(cart.map(c => c.code[0]))];
  subtitle.textContent = t('overviewSubtitleFilled', cart.length, groups.length);

  summary.innerHTML =
    '<div class="overview-stat"><div class="overview-stat-num">' + cart.length + '</div><div class="overview-stat-label">' + escapeHtml(t('statLabelLeistungen')) + '</div></div>' +
    '<div class="overview-stat"><div class="overview-stat-num">' + groups.length + '</div><div class="overview-stat-label">' + escapeHtml(t('statLabelKompetenzfelder')) + '</div></div>';

  grid.innerHTML = cart.map(c => {
    const item = data.find(d => d.code === c.code);
    if (!item) return '';
    return '<article class="card" style="cursor: default;">' +
      '<div class="card-visual"><img src="/svg/' + escapeHtml(item.code) + '.svg" alt="" aria-hidden="true" loading="lazy"></div>' +
      '<div class="card-body">' +
        '<div class="card-header" style="margin-bottom: 12px;"><span class="code-badge">' + escapeHtml(item.code) + '</span></div>' +
        '<h3 style="margin-bottom: 12px;">' + escapeHtml(item.title) + '</h3>' +
        // ── NEU: Abteilungs-Badges (Übersichtsseite) ─────────
        renderDeptBadges(item) +
        // ─────────────────────────────────────────────────────
        '<ul class="overview-details">' + item.details.map(d => '<li>' + escapeHtml(d) + '</li>').join('') + '</ul>' +
        '<div class="card-result" style="margin: 0;">' +
          '<div class="card-result-label">' + escapeHtml(t('resultLabel')) + '</div>' +
          '<ul class="result-list">' + formatResultList(item.result) + '</ul>' +
        '</div>' +
        '<button class="cart-add-btn" type="button" onclick="removeFromCartAndOverview(\'' + escapeHtml(item.code) + '\')" style="margin-top: 20px; pointer-events: auto; background: white; color: var(--petrol); border-color: var(--card-border);">' +
          '<span class="cart-icon">−</span><span class="cart-text">' + escapeHtml(t('overviewRemoveBtnText')) + '</span>' +
        '</button>' +
      '</div>' +
    '</article>';
  }).join('');

  actions.style.display = 'flex';
}

// ============================================================
//  Filter
// ============================================================
function setupFilters() {
  document.querySelectorAll('.filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.filter-btn').forEach(b => {
        b.classList.remove('active');
        b.setAttribute('aria-pressed', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
      applyFilter(btn.dataset.filter);
      const filterBar = document.querySelector('.filter-bar');
      if (filterBar) {
        const y = filterBar.getBoundingClientRect().top + window.pageYOffset - 40;
        window.scrollTo({ top: y, behavior: 'smooth' });
      }
    });
  });
}

function applyFilter(filter) {
  document.querySelectorAll('.card').forEach(card => {
    const code = card.getAttribute('data-code');
    if (!code) return;
    const show = filter === 'all' || code.startsWith(filter);
    card.style.display = show ? '' : 'none';
    if (!show) {
      card.classList.remove('expanded');
      const toggle = card.querySelector('.card-toggle');
      if (toggle) toggle.setAttribute('aria-expanded', 'false');
    }
  });
  document.querySelectorAll('.group-section').forEach(section => {
    const visibleCards = Array.from(section.querySelectorAll('.card')).filter(c => c.style.display !== 'none');
    section.style.display = visibleCards.length ? '' : 'none';
  });
}

// ============================================================
//  Anfrage-Modal
// ============================================================
let _modalTrapHandler = null;
let _modalLastFocused = null;

function openCartModal() {
  if (cart.length === 0) return;
  const modal = document.getElementById('cartModal');
  const formWrap = document.getElementById('modalFormWrap');
  const success = document.getElementById('modalSuccess');
  const list = document.getElementById('modalCartList');
  if (!modal || !formWrap || !success || !list) return;

  formWrap.style.display = 'block';
  success.style.display = 'none';
  list.innerHTML = cart.map(c => {
    const item = data.find(d => d.code === c.code);
    return '<li><strong>' + escapeHtml(c.code) + '</strong> – ' + escapeHtml(item ? item.title : c.title) + '</li>';
  }).join('');
  _modalLastFocused = document.activeElement;
  modal.classList.add('open');
  document.body.style.overflow = 'hidden';
  _modalTrapHandler = trapFocus(modal);
  setTimeout(() => {
    const input = modal.querySelector('input');
    if (input) input.focus();
  }, 50);
}

function closeCartModal() {
  const modal = document.getElementById('cartModal');
  if (!modal) return;
  modal.classList.remove('open');
  const drawer = document.getElementById('cartDrawerWrap');
  if (!drawer || !drawer.classList.contains('open')) {
    document.body.style.overflow = '';
  }
  if (_modalTrapHandler) {
    modal.removeEventListener('keydown', _modalTrapHandler);
    _modalTrapHandler = null;
  }
  if (_modalLastFocused) {
    _modalLastFocused.focus();
    _modalLastFocused = null;
  }
}

async function submitInquiry(e) {
  e.preventDefault();
  const form = e.target;
  const submitBtn = form.querySelector('button[type="submit"]');
  const payload = {
    name: form.name.value,
    company: form.company.value,
    email: form.email.value,
    phone: form.phone.value,
    message: form.message.value,
    codes: cart.map(c => c.code),
    lang: getLang()
  };

  if (submitBtn) submitBtn.disabled = true;
  try {
    const response = await fetch('/api/anfrage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const result = await response.json();
    if (!response.ok || !result.saved) {
      throw new Error(result.error || ('HTTP ' + response.status));
    }

    const formWrap = document.getElementById('modalFormWrap');
    const success = document.getElementById('modalSuccess');
    if (formWrap) formWrap.style.display = 'none';
    if (success) success.style.display = 'block';
    if (!result.mailed) {
      showToast(t('toastAnfrageSavedNotMailed'), true);
    }
  } catch (err) {
    console.warn('Anfrage konnte nicht übermittelt werden:', err);
    showToast(t('toastAnfrageFailed'), true);
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

// ============================================================
//  Globale Tastatur-Shortcuts
// ============================================================
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const overview = document.getElementById('overviewPage');
    if (overview && overview.classList.contains('active')) {
      hideOverview();
    } else {
      closeCartDrawer();
      closeCartModal();
    }
  }
});

document.addEventListener('DOMContentLoaded', init);