// ==================== SHELL Y NAVEGACIÓN ====================
const SCREEN_META = {
  home: {
    title: 'Inicio',
    subtitle: 'Top oportunidades del día y vista rápida del mercado.',
  },
  market: {
    title: 'Mercado',
    subtitle: 'Macro, movers y radar global en vivo.',
  },
  screener: {
    title: 'Screener',
    subtitle: 'Búsqueda, filtros y evaluación principal.',
  },
  watchlist: {
    title: 'Watchlist',
    subtitle: 'Favoritas y balance desde entrada.',
  },
  picks: {
    title: 'Picks',
    subtitle: 'Calendario histórico de recomendaciones del motor.',
  },
  calendar: {
    title: 'Calendario',
    subtitle: 'Catalizadores que pueden mover mercado y acciones.',
  },
  news: {
    title: 'Noticias',
    subtitle: 'Impacto por ticker, sector y plazo.',
  },
  smallcaps: {
    title: 'Small Caps',
    subtitle: 'Radar táctico de nombres pequeños y growth.',
  },
};

function getTrackedSymbols(limit = 12) {
  const fromScreener = typeof window.screenerDataFn === 'function'
    ? window.screenerDataFn().map((item) => item.symbol)
    : [];
  const fromUniverse = window.riskEngine?.mergeUniverse && window.riskEngine?.getCustomUniverse
    ? window.riskEngine
      .mergeUniverse(
        window.riskEngine.mergeUniverse(window.riskEngine.getBaseUniverse(), window.riskEngine.getCustomUniverse()),
        window.riskEngine.getFavorites?.() || []
      )
      .map((item) => item.t)
    : [];
  return [...new Set([...fromUniverse, ...fromScreener].filter(Boolean))].slice(0, limit);
}

function previewHeadline(text, fallback = 'Sin señal disponible todavía.') {
  const clean = String(text || '').trim();
  if (!clean) return fallback;
  return clean.length > 112 ? `${clean.slice(0, 109)}...` : clean;
}

function renderHomeLanding() {
  const summaryEl = document.getElementById('home-summary-grid');
  const calendarEl = document.getElementById('home-calendar-preview');
  const newsEl = document.getElementById('home-news-preview');
  const watchlistEl = document.getElementById('home-watchlist-preview');

  if (!summaryEl || !calendarEl || !newsEl || !watchlistEl) return;

  const screener = typeof window.screenerDataFn === 'function' ? window.screenerDataFn() : [];
  const top = screener
    .filter((item) => item.ok && item.analysis)
    .sort((a, b) => (b.analysis?.total ?? 0) - (a.analysis?.total ?? 0))
    .slice(0, 3);
  const eventCalendar = window.riskEngine?.state?.eventCalendar?.events || [];
  const liveNews = window.riskEngine?.state?.liveGlobalNews || [];
  const favorites = window.riskEngine?.getFavorites?.() || [];
  const favoritePriced = favorites.filter((item) => Number.isFinite(item.returnPct));
  const favoriteReturn = favoritePriced.length
    ? favoritePriced.reduce((sum, item) => sum + item.returnPct, 0) / favoritePriced.length
    : null;
  const urgentNews = liveNews.filter((item) => item.urgency === 'Alta').length;
  const nextEvent = [...eventCalendar].sort((a, b) => (a.date || 0) - (b.date || 0))[0] || null;
  const strongestPick = top[0] || null;

  summaryEl.innerHTML = `
    <article class="home-summary-card">
      <span>Mejor oportunidad</span>
      <strong>${strongestPick ? `${strongestPick.symbol} · ${strongestPick.analysis.total}/100` : 'Cargando'}</strong>
      <small>${strongestPick ? strongestPick.analysis.finalAction : 'Leyendo screener principal'}</small>
    </article>
    <article class="home-summary-card">
      <span>Próximo catalizador</span>
      <strong>${nextEvent ? (nextEvent.daysText || nextEvent.dateLabel || 'Hoy') : 'Sin lectura'}</strong>
      <small>${nextEvent ? previewHeadline(nextEvent.title) : 'Cargando calendario live'}</small>
    </article>
    <article class="home-summary-card">
      <span>Radar de noticias</span>
      <strong>${liveNews.length || 0} señales activas</strong>
      <small>${urgentNews ? `${urgentNews} de prioridad alta` : 'Sin urgencia dominante ahora mismo'}</small>
    </article>
    <article class="home-summary-card">
      <span>Watchlist</span>
      <strong>${favorites.length} favoritas</strong>
      <small>${Number.isFinite(favoriteReturn) ? `Balance general ${favoriteReturn >= 0 ? '+' : ''}${favoriteReturn.toFixed(1)}%` : (favorites.length ? previewHeadline(favorites.map((item) => item.t).slice(0, 4).join(' · '), 'Sin balance live todavía.') : 'Sin favoritas todavía.')}</small>
    </article>
  `;

  calendarEl.innerHTML = eventCalendar.length
    ? eventCalendar
      .slice(0, 3)
      .map((event) => `
        <div class="preview-item">
          <div class="preview-item-top">
            <strong>${event.title}</strong>
            <span>${event.daysText || event.dateLabel || 'Hoy'}</span>
          </div>
          <p>${previewHeadline(event.summary)}</p>
        </div>
      `).join('')
    : '<div class="preview-empty">Cargando próximos eventos del mercado...</div>';

  newsEl.innerHTML = liveNews.length
    ? liveNews
      .slice(0, 3)
      .map((item) => `
        <div class="preview-item">
          <div class="preview-item-top">
            <strong>${previewHeadline(item.title, 'Señal de mercado')}</strong>
            <span>${Number.isFinite(item.minutesAgo) ? `${item.minutesAgo} min` : 'Ahora'}</span>
          </div>
          <p>${previewHeadline(item.whyItMatters)}</p>
        </div>
      `).join('')
    : '<div class="preview-empty">Cargando radar de noticias...</div>';

  watchlistEl.innerHTML = favorites.length
    ? `
      <div class="chip-preview-row">
        ${favorites.slice(0, 8).map((item) => `<span class="impact-chip ${Number.isFinite(item.returnPct) && item.returnPct < 0 ? 'impact-negative' : 'impact-positive'}">${item.t}${Number.isFinite(item.returnPct) ? ` ${item.returnPct >= 0 ? '+' : ''}${item.returnPct.toFixed(1)}%` : ''}</span>`).join('')}
      </div>
      <div class="preview-empty">Balance calculado desde el precio live registrado al agregar cada favorita.</div>
    `
    : '<div class="preview-empty">Todavía no has marcado acciones favoritas.</div>';
}

function toggleNavDrawer(force) {
  const shouldOpen = typeof force === 'boolean'
    ? force
    : !document.body.classList.contains('nav-open');
  document.body.classList.toggle('nav-open', shouldOpen);
}

function setActiveScreen(screen = 'home', options = {}) {
  const panels = [...document.querySelectorAll('.screen')];
  const target = panels.find((panel) => panel.dataset.screen === screen) || panels[0];
  const activeScreen = target?.dataset.screen || 'home';
  document.body.dataset.screen = activeScreen;

  panels.forEach((panel) => panel.classList.toggle('active', panel === target));
  document.querySelectorAll('.nav-link').forEach((button) => {
    button.classList.toggle('active', button.dataset.screenTarget === activeScreen);
  });

  const titleEl = document.getElementById('current-screen-title');
  const subtitleEl = document.getElementById('current-screen-subtitle');
  const meta = SCREEN_META[activeScreen] || SCREEN_META.home;
  if (titleEl) titleEl.textContent = meta.title;
  if (subtitleEl) subtitleEl.textContent = meta.subtitle;

  if (options.closeMenu !== false) toggleNavDrawer(false);

  if (activeScreen === 'market' && typeof window.renderGeopolitica === 'function') {
    window.renderGeopolitica();
  }
  if (activeScreen === 'smallcaps' && typeof window.cargarSmallcaps === 'function' && !window._smallcapsLoaded) {
    window._smallcapsLoaded = true;
    window.cargarSmallcaps();
  }
  if (activeScreen === 'calendar' && typeof window.cargarCalendarioEventos === 'function') {
    window.cargarCalendarioEventos(getTrackedSymbols(12), true);
  }
  if (activeScreen === 'watchlist') {
    window.riskEngine?.renderFavoriteDashboard?.();
  }
  if (activeScreen === 'picks') {
    window.riskEngine?.renderTrackingPanel?.();
    window.riskEngine?.renderPickCalendar?.();
  }
  if (activeScreen === 'news' && typeof window.cargarRadarNoticias === 'function') {
    window.cargarRadarNoticias(true);
  }

  renderHomeLanding();
}

function initShell() {
  const menuButton = document.getElementById('menu-toggle');
  const overlay = document.getElementById('nav-overlay');

  menuButton?.addEventListener('click', () => toggleNavDrawer());
  overlay?.addEventListener('click', () => toggleNavDrawer(false));

  document.querySelectorAll('[data-screen-target]').forEach((button) => {
    button.addEventListener('click', () => setActiveScreen(button.dataset.screenTarget));
  });

  document.querySelectorAll('[data-open-screen]').forEach((button) => {
    button.addEventListener('click', () => setActiveScreen(button.dataset.openScreen));
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && document.body.classList.contains('nav-open')) {
      toggleNavDrawer(false);
    }
  });

  setActiveScreen(document.body.dataset.screen || 'home', { closeMenu: false });
}

window.riskUi = {
  setActiveScreen,
  toggleNavDrawer,
  refreshHomeLanding: renderHomeLanding,
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initShell);
} else {
  initShell();
}

// ==================== MARKET STATUS ====================
async function checkMarketStatus() {
  const el = document.getElementById('market-status');
  const pulse = document.querySelector('#market-ticker .pulse');
  if (!el) return;

  if (location.protocol === 'file:') {
    el.textContent = 'Abre la app desplegada en Vercel para datos en vivo';
    if (pulse) pulse.style.background = 'var(--warning)';
    return;
  }

  // Intento 1: endpoint ligero (/api/stock?type=quote)
  // Intento 2 (fallback): /api/screener?symbols=SPY — el screener tiene headers robustos
  async function tryQuote() {
    try {
      const r = await fetch('/api/stock?ticker=SPY&type=quote');
      if (r.ok) return await r.json();
    } catch {}
    try {
      const r = await fetch('/api/screener?symbols=SPY');
      if (r.ok) {
        const j = await r.json();
        const s = j.data?.[0];
        if (s?.ok) return { price: s.price, changePercent: s.chg1D };
      }
    } catch {}
    return null;
  }

  const data = await tryQuote();
  if (data && data.price != null) {
    const arrow = data.changePercent >= 0 ? '▲' : '▼';
    const color = data.changePercent >= 0 ? 'var(--success)' : 'var(--danger)';
    el.innerHTML = `Mercado en vivo · S&P 500 $${data.price?.toFixed(2)} <span style="color:${color};">${arrow} ${data.changePercent?.toFixed(2)}%</span>`;
  } else {
    el.textContent = 'Datos del S&P no disponibles ahora mismo';
    if (pulse) pulse.style.background = 'var(--warning)';
  }
}
window.addEventListener('load', checkMarketStatus);

// ==================== SISTEMA DE TOASTS ====================
// Notificaciones flotantes para alertar al usuario de oportunidades/riesgos
let _toastId = 0;
window.showToast = function(opts) {
  const { title, body, type = 'info', ticker, durationMs = 9000 } = opts;
  const container = document.getElementById('toast-container');
  if (!container) return;
  const id = `toast-${++_toastId}`;
  const icon = type === 'opportunity' ? 'UP' : type === 'risk' ? 'RISK' : type === 'new' ? 'NEW' : 'INFO';
  const cls = type === 'opportunity' ? 'toast-ok' : type === 'risk' ? 'toast-danger' : type === 'new' ? 'toast-info' : 'toast-info';

  const div = document.createElement('div');
  div.id = id;
  div.className = `toast ${cls}`;
  div.innerHTML = `
    <div class="toast-icon">${icon}</div>
    <div class="toast-body">
      <div class="toast-title">${title}</div>
      ${body ? `<div class="toast-text">${body}</div>` : ''}
    </div>
    <button class="toast-close" aria-label="Cerrar">×</button>
  `;
  if (ticker) {
    div.style.cursor = 'pointer';
    div.addEventListener('click', (e) => {
      if (e.target.classList.contains('toast-close')) return;
      if (typeof window.mostrarDetalleStock === 'function') window.mostrarDetalleStock(ticker);
    });
  }
  div.querySelector('.toast-close').addEventListener('click', (e) => {
    e.stopPropagation();
    div.classList.add('toast-dismiss');
    setTimeout(() => div.remove(), 300);
  });
  container.appendChild(div);

  // Auto-dismiss
  setTimeout(() => {
    if (document.getElementById(id)) {
      div.classList.add('toast-dismiss');
      setTimeout(() => div.remove(), 300);
    }
  }, durationMs);
};

// ==================== UTILS COMPARTIDAS ====================
window.riskUtils = {
  fmtPct(n, dec = 2) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    const sign = n > 0 ? '+' : '';
    return `${sign}${n.toFixed(dec)}%`;
  },
  fmtPrice(n, cur = 'USD') {
    if (n === null || n === undefined || isNaN(n)) return '—';
    const symbol = cur === 'USD' ? '$' : cur === 'EUR' ? '€' : cur === 'MXN' ? 'MX$' : '';
    return `${symbol}${n.toFixed(2)}`;
  },
  pctColor(n) {
    if (n === null || n === undefined || isNaN(n)) return 'var(--text-muted)';
    return n >= 0 ? 'var(--success)' : 'var(--danger)';
  },
  clamp(n, min, max) { return Math.max(min, Math.min(max, n)); },
  isBackendUnavailableError(message = '') {
    const text = String(message || '').toLowerCase();
    return text.includes('404') || text.includes('503') || text.includes('failed to fetch');
  },
  backendMessage(feature = 'datos en vivo') {
    return `Este preview no tiene el backend activo para cargar ${feature}. Para verlo completo, usa Vercel o el servidor local con API.`;
  },
  sparkSVG(points, w = 80, h = 24) {
    if (!points || points.length < 2) return '';
    const min = Math.min(...points), max = Math.max(...points);
    const range = max - min || 1;
    const step = w / (points.length - 1);
    const coords = points.map((p, i) => `${(i * step).toFixed(1)},${(h - ((p - min) / range) * h).toFixed(1)}`);
    const color = points[points.length - 1] >= points[0] ? '#10b981' : '#ef4444';
    return `<svg width="${w}" height="${h}" style="display:block;"><polyline points="${coords.join(' ')}" fill="none" stroke="${color}" stroke-width="1.5"/></svg>`;
  },
  recommendationBadge(score) {
    if (score >= 78) return { text: 'Muy favorable', emoji: '' };
    if (score >= 64) return { text: 'Alto',          emoji: '' };
    if (score >= 45) return { text: 'Medio',         emoji: '' };
    return             { text: 'Bajo',               emoji: '' };
  },
  sectorGeoHealth(sector) {
    if (sector === 'ETF') return 0;
    const liveNews = window.riskEngine?.state?.liveGlobalNews || [];
    if (!liveNews.length) return 0;

    let total = 0;
    let weight = 0;

    liveNews.forEach((item) => {
      const confidence = (item.confidenceScore || 55) / 100;
      const recencyBoost = (item.minutesAgo ?? 180) <= 30 ? 1.15 : (item.minutesAgo ?? 180) <= 180 ? 1 : 0.8;
      const urgencyBoost = item.urgency === 'Alta' ? 1.18 : item.urgency === 'Media' ? 1 : 0.85;
      const itemWeight = confidence * recencyBoost * urgencyBoost;

      if ((item.positiveSectors || []).includes(sector)) {
        total += itemWeight;
        weight += itemWeight;
      }

      if ((item.negativeSectors || []).includes(sector)) {
        total -= itemWeight;
        weight += itemWeight;
      }
    });

    if (!weight) return 0;
    return Math.max(-100, Math.min(100, (total / weight) * 100));
  },
  calcularScore(stock, sector) {
    const c = this.clamp;
    const pts = {};
    const chg1M = stock.chg1M ?? 0;
    const chg3M = stock.chg3M ?? 0;
    const chg6M = stock.chg6M ?? 0;
    const aboveMA200 = stock.aboveMA200 ?? 0;
    const volumeRatio = stock.volumeRatio ?? 1;
    const rsi = stock.rsi14 ?? 50;

    pts.momentum1M = c(8 + (chg1M * 0.85), 0, 18);
    pts.momentum3M = c(8 + (chg3M * 0.28), 0, 16);
    pts.momentum6M = c(6 + (chg6M * 0.18), 0, 12);

    const rp = stock.rangePosition ?? 50;
    pts.range52w = rp >= 38 && rp <= 76 ? 14 : rp < 38 ? c((rp / 38) * 11, 0, 14) : c(14 - ((rp - 76) / 24) * 10, 2, 14);
    pts.ma200 = aboveMA200 >= 0 ? c(9 + aboveMA200 * 0.3, 6, 14) : c(9 + aboveMA200 * 0.5, 0, 10);
    pts.volatility = c(14 - (((stock.volatility ?? 25) - 16) / 24) * 14, 0, 14);
    pts.drawdown = c(12 - ((Math.abs(stock.maxDrawdown1Y ?? 20) - 12) * 0.32) - ((Math.abs(stock.drawdownFromHigh ?? 0) - 8) * 0.2), 0, 12);
    pts.volume = volumeRatio > 1.5
      ? (chg1M >= 0 ? c(7 + ((volumeRatio - 1.5) * 8), 7, 10) : c(5 - ((volumeRatio - 1.5) * 5), 0, 7))
      : c(5 + ((volumeRatio - 1) * 4), 2, 7);
    pts.sentiment = rsi >= 75
      ? 3
      : rsi <= 32
        ? 7
        : c(8 - Math.abs(rsi - 55) * 0.12, 4, 8);
    const geo = this.sectorGeoHealth(sector);
    pts.geopolitics = c(7 + (geo / 100) * 8, 0, 14);
    pts.trendQuality = (chg3M > 0 && chg6M > 0 && aboveMA200 > 0)
      ? 9
      : (chg1M < -6 && chg3M < 0)
        ? 1
        : 5;
    const total = Object.values(pts).reduce((a, b) => a + b, 0);
    return { total: Math.round(c(total, 1, 100)), breakdown: pts, geoHealth: geo };
  },
};
