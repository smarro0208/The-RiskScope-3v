const MACRO_SYMBOLS = ['SPY', 'QQQ', 'IWM', 'TLT', '^TNX', 'XLK', 'XLF', 'XLV', 'XLE', 'XLI', 'XLY', 'XLP', 'XLU'];
const CUSTOM_UNIVERSE_KEY = 'riskscope_custom_universe_v1';
const FAVORITES_KEY = 'riskscope_favorites_v1';
const PICK_HISTORY_KEY = 'riskscope_pick_history_v1';
const SECTOR_ETF_MAP = {
  Technology: 'XLK',
  'Communication Services': 'QQQ',
  'Consumer Cyclical': 'XLY',
  'Consumer Defensive': 'XLP',
  'Financial Services': 'XLF',
  Healthcare: 'XLV',
  Energy: 'XLE',
  Industrials: 'XLI',
  'Basic Materials': 'XLI',
  Utilities: 'XLU',
  ETF: 'SPY',
  Unknown: 'SPY',
};
const RATE_SENSITIVITY = {
  Technology: -10,
  'Communication Services': -7,
  'Consumer Cyclical': -4,
  'Consumer Defensive': 1,
  'Financial Services': 6,
  Healthcare: 2,
  Energy: 4,
  Industrials: 3,
  'Basic Materials': 2,
  Utilities: -6,
  ETF: 0,
  Unknown: 0,
};

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function readJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function mergeUniverse(base, extra) {
  const seen = new Set();
  return [...base, ...extra].filter((item) => {
    const symbol = String(item.t || item.symbol || '').toUpperCase();
    if (!symbol || seen.has(symbol)) return false;
    seen.add(symbol);
    return true;
  });
}

function fmtPct(n, digits = 1) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toFixed(digits)}%`;
}

function fmtMoneyCompact(n) {
  if (n === null || n === undefined || Number.isNaN(n) || n === 0) return '—';
  const abs = Math.abs(n);
  if (abs >= 1e12) return `${(n / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  return `${n}`;
}

function normalizeTickerEntry(entry = {}) {
  const symbol = String(entry.t || entry.symbol || '').toUpperCase().trim();
  if (!symbol) return null;
  const normalized = {
    t: symbol,
    n: String(entry.n || entry.name || symbol).trim() || symbol,
    s: String(entry.s || entry.sector || entry.industry || 'Mercado').trim() || 'Mercado',
    e: String(entry.e || entry.quoteType || 'STK').trim() || 'STK',
  };
  [
    'addedAt',
    'baselinePrice',
    'baselineScore',
    'baselineAction',
    'benchmarkPrice',
    'currentPrice',
    'currentScore',
    'currentAction',
    'returnPct',
    'benchmarkReturnPct',
    'alpha',
    'lastUpdated',
  ].forEach((key) => {
    if (entry[key] !== undefined && entry[key] !== null) normalized[key] = entry[key];
  });
  return normalized;
}

function daysUntil(ts) {
  if (!ts) return null;
  return Math.round((ts - Date.now()) / 86400000);
}

function dateKey(ts) {
  if (!ts) return '';
  return new Date(ts).toISOString().slice(0, 10);
}

function formatDateShort(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });
}

function dedupeEventList(events = []) {
  const seen = new Set();
  return events.filter((event) => {
    const key = [
      event.meetingCode || '',
      event.scope || '',
      event.type || '',
      event.symbol || '',
      event.date || '',
      event.title || '',
    ].join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function valuationFromFundamentals(info) {
  const pe = info.forwardPE ?? info.trailingPE;
  const growthRaw = Math.max(info.revenueGrowth ?? -1, info.earningsGrowth ?? -1);
  const growthPct = growthRaw > 0 ? growthRaw * 100 : null;
  const peg = info.pegRatio;
  const priceToSales = info.priceToSales;
  const priceToBook = info.priceToBook;
  const recommendationMean = info.recommendationMean;
  let score = 50;
  let label = 'Justa';
  let reason = 'La valuacion no luce extrema contra su crecimiento.';

  if (peg && peg < 1.2) {
    score = 78;
    label = 'Barata';
    reason = 'El precio no parece exigir demasiado frente al crecimiento esperado.';
  } else if (peg && peg > 2.2) {
    score = 28;
    label = 'Cara';
    reason = 'El mercado ya esta pagando una prima muy exigente.';
  } else if (pe && growthPct) {
    if (pe < growthPct * 0.9) {
      score = 72;
      label = 'Barata';
      reason = 'El multiplo parece razonable para el ritmo de crecimiento.';
    } else if (pe > growthPct * 1.6) {
      score = 32;
      label = 'Cara';
      reason = 'El precio exige crecimiento sostenido sin tropiezos.';
    }
  } else if (pe) {
    if (pe < 16) {
      score = 68;
      label = 'Barata';
      reason = 'Cotiza con un multiplo moderado para una accion listada.';
    } else if (pe > 32) {
      score = 34;
      label = 'Cara';
      reason = 'El multiplo actual deja poco margen para decepciones.';
    }
  }

  if (priceToSales && priceToSales > 12 && label !== 'Barata') {
    score = Math.min(score, 34);
    label = 'Cara';
    reason = 'La relacion precio/ventas sigue demasiado exigente para el margen de error actual.';
  } else if (priceToSales && priceToSales < 3 && label === 'Justa') {
    score = Math.max(score, 62);
    reason = 'La relacion precio/ventas sigue contenida frente a muchas companias comparables.';
  }

  if (priceToBook && priceToBook > 8 && label !== 'Barata') {
    score = Math.min(score, 36);
    label = 'Cara';
    reason = 'El precio frente al valor en libros deja poco colchon si el mercado se enfria.';
  }

  if (recommendationMean && recommendationMean <= 2 && label === 'Justa') {
    score = Math.max(score, 58);
  }

  return { score, label, reason, pe, growthPct, peg, priceToSales, priceToBook };
}

function fundamentalsQuality(info) {
  const revenueGrowth = info.revenueGrowth ?? null;
  const earningsGrowth = info.earningsGrowth ?? null;
  const profitMargins = info.profitMargins ?? null;
  const operatingMargins = info.operatingMargins ?? null;
  const roe = info.returnOnEquity ?? info.roe ?? null;
  const debtToEquity = info.debtToEquity ?? null;
  const recommendationMean = info.recommendationMean ?? null;
  let score = 50;
  const notes = [];

  if (revenueGrowth > 0.12) {
    score += 10;
    notes.push('ventas creciendo a buen ritmo');
  } else if (revenueGrowth < 0) {
    score -= 10;
    notes.push('ventas en contraccion');
  }

  if (earningsGrowth > 0.12) {
    score += 10;
    notes.push('utilidades acelerando');
  } else if (earningsGrowth < 0) {
    score -= 12;
    notes.push('utilidades bajo presion');
  }

  if (profitMargins > 0.18 || operatingMargins > 0.2) {
    score += 8;
    notes.push('margenes solidos');
  } else if ((profitMargins ?? operatingMargins ?? 0) < 0.05) {
    score -= 8;
    notes.push('margenes fragiles');
  }

  if (roe > 0.18) {
    score += 8;
    notes.push('retorno sobre capital fuerte');
  } else if (roe !== null && roe < 0.08) {
    score -= 6;
  }

  if (debtToEquity !== null && debtToEquity > 180) {
    score -= 10;
    notes.push('apalancamiento alto');
  } else if (debtToEquity !== null && debtToEquity < 70) {
    score += 4;
  }

  if (recommendationMean !== null && recommendationMean <= 2.1) score += 4;
  if (recommendationMean !== null && recommendationMean >= 3.5) score -= 6;

  score = clamp(score, 18, 90);
  let label = 'Mixta';
  if (score >= 68) label = 'Solida';
  else if (score <= 40) label = 'Fragil';

  const reason = notes.length
    ? `Calidad ${label.toLowerCase()}: ${notes.slice(0, 3).join(', ')}.`
    : 'Calidad operativa mixta: no hay una ventaja fundamental contundente hoy.';

  return { score, label, reason };
}

function trendQuality(stock) {
  const chg1M = stock.chg1M ?? 0;
  const chg3M = stock.chg3M ?? 0;
  const chg6M = stock.chg6M ?? 0;
  const aboveMA200 = stock.aboveMA200 ?? 0;
  const range = stock.rangePosition ?? 50;
  const volumeRatio = stock.volumeRatio ?? 1;

  let score = 50;
  if (chg1M > 0) score += 8;
  if (chg3M > 0) score += 12;
  if (chg6M > 0) score += 12;
  if (chg3M > chg1M && chg6M > 0) score += 6;
  if (chg1M < -6) score -= 12;
  if (chg3M < -10) score -= 14;
  if (aboveMA200 > 0) score += clamp(aboveMA200 * 0.35, 2, 10);
  else score += clamp(aboveMA200 * 0.5, -14, -2);
  if (range >= 82) score -= 8;
  else if (range >= 45 && range <= 72) score += 6;
  else if (range <= 18 && chg1M < 0) score -= 6;
  if (volumeRatio > 1.6 && chg1M > 0) score += 5;
  if (volumeRatio > 1.8 && chg1M < 0) score -= 5;

  score = clamp(score, 12, 92);
  let label = 'Mixto';
  if (score >= 70) label = 'Fuerte';
  else if (score <= 38) label = 'Debil';

  const reason = label === 'Fuerte'
    ? 'La tendencia viene sostenida en varias ventanas y el precio sigue por encima de su media larga.'
    : label === 'Debil'
      ? 'La tendencia sigue rota o muy fragil y todavia no confirma piso.'
      : 'La tendencia existe, pero no es lo bastante limpia para confiarse.';

  return { score, label, reason };
}

function sentimentFromTechnicals(stock) {
  const rsi = stock.rsi14 ?? 50;
  const range = stock.rangePosition ?? 50;
  let label = 'Neutral';
  let score = 55;
  let reason = 'El sentimiento no esta en un extremo claro.';

  if (rsi >= 73 || range >= 88) {
    label = 'Sobrecomprado';
    score = 30;
    reason = 'El mercado ya persiguio mucho el movimiento y el timing se enfria.';
  } else if (rsi <= 34 || range <= 18) {
    label = 'Sobrevendido';
    score = 68;
    reason = 'Hay castigo reciente; si el negocio aguanta, puede abrirse una mejor entrada.';
  }

  return { score, label, reason, rsi };
}

function riskFromStock(stock) {
  const vol = stock.volatility ?? 25;
  const maxDd = Math.abs(stock.maxDrawdown1Y ?? 18);
  const currentDrawdown = Math.abs(stock.drawdownFromHigh ?? 0);
  let level = 'Medio';
  if (vol >= 42 || maxDd >= 35 || currentDrawdown >= 24) level = 'Alto';
  else if (vol <= 22 && maxDd <= 18 && currentDrawdown <= 10) level = 'Bajo';

  const monthlyShock = clamp((vol / Math.sqrt(12)) * 1.35, 5, 30);
  const probableDrop = -Number(monthlyShock.toFixed(1));
  const worstCase = -Number(clamp(Math.max(maxDd * 0.9, monthlyShock * 1.8), 12, 55).toFixed(1));

  return { level, volatility: vol, maxDrawdown: maxDd, currentDrawdown, probableDrop, worstCase };
}

function buildMacroView(map) {
  const spy = map.SPY;
  const tnx = map['^TNX'];
  const iwm = map.IWM;
  const qqq = map.QQQ;
  const tlt = map.TLT;
  const sectorLeaders = ['XLK', 'XLF', 'XLV', 'XLE', 'XLI', 'XLY', 'XLP', 'XLU']
    .map((symbol) => map[symbol])
    .filter(Boolean)
    .sort((a, b) => (b.chg1M ?? -999) - (a.chg1M ?? -999))
    .slice(0, 3);

  let riskTone = 'Neutral';
  let description = 'El mercado no muestra una inclinacion extrema.';
  let score = 50;

  if ((spy?.chg1M ?? 0) > 3 && (iwm?.chg1M ?? 0) > 2) {
    riskTone = 'Pro-riesgo';
    description = 'Las acciones sensibles al ciclo vienen liderando, lo que favorece entradas selectivas.';
    score = 68;
  } else if ((spy?.chg1M ?? 0) < -3 || (tlt?.chg1M ?? 0) > 3) {
    riskTone = 'Defensivo';
    description = 'El dinero esta buscando refugio y eso resta margen a apuestas agresivas.';
    score = 38;
  }

  const ratesChange = tnx?.chg1M ?? 0;
  let ratesText = 'Las tasas vienen estables.';
  if (ratesChange > 4) ratesText = 'Las tasas suben fuerte y eso suele castigar valuaciones exigentes.';
  else if (ratesChange < -4) ratesText = 'Las tasas vienen cediendo y eso ayuda a multiples altos y crecimiento.';

  return {
    benchmark: spy || null,
    growthBenchmark: qqq || null,
    rates: tnx || null,
    riskTone,
    description,
    score,
    ratesText,
    leaders: sectorLeaders,
    map,
  };
}

function buildMarketHeadline(context) {
  if (!context) return '';
  const leaderNames = context.leaders.map((x) => x.symbol).join(', ') || 'SPY';
  return `${context.riskTone} | Sectores fuertes: ${leaderNames}`;
}

function getBaseUniverse() {
  return window.riskEngine?.state?.baseUniverse || [];
}

function getEventImpact(symbol, sector) {
  const calendar = window.riskEngine?.state?.eventCalendar;
  if (!calendar?.events?.length) {
    return {
      score: 55,
      label: 'Sin alerta',
      reason: 'No veo un catalizador inmediato cargado en el calendario.',
      nearest: null,
      eventRisk: 'Normal',
    };
  }

  const relevant = calendar.events
    .filter((event) => {
      if (event.scope === 'macro') return true;
      if (event.symbol && event.symbol === symbol) return true;
      return (event.sectors || []).includes(sector);
    })
    .sort((a, b) => (a.date || 0) - (b.date || 0));

  const nearest = relevant[0] || null;
  if (!nearest) {
    return {
      score: 55,
      label: 'Sin alerta',
      reason: 'No veo un catalizador inmediato cargado en el calendario.',
      nearest: null,
      eventRisk: 'Normal',
    };
  }

  const days = daysUntil(nearest.date);
  let score = 56;
  let eventRisk = 'Normal';
  if (nearest.scope === 'macro' && nearest.bias === 'tailwind') score += 8;
  if (nearest.scope === 'macro' && nearest.bias === 'headwind') score -= 10;
  if (nearest.type === 'earnings' && days !== null && days <= 3) {
    score -= 8;
    eventRisk = 'Elevado';
  }
  if (nearest.impact === 'Alta') score -= 4;
  if (nearest.bias === 'tailwind' && nearest.scope !== 'macro') score += 5;
  if (nearest.bias === 'headwind' && nearest.scope !== 'macro') score -= 6;

  return {
    score: clamp(score, 22, 82),
    label: nearest.label || nearest.type || 'Catalizador',
    reason: nearest.scope === 'macro'
      ? `Catalizador macro cerca: ${nearest.title}.`
      : `Catalizador cercano para ${symbol}: ${nearest.title}.`,
    nearest,
    eventRisk,
  };
}

function buildInvestmentCase(stock, info, context, sector, mlPrediction = null) {
  const valuation = valuationFromFundamentals(info || {});
  const quality = fundamentalsQuality(info || {});
  const trend = trendQuality(stock);
  const sentiment = sentimentFromTechnicals(stock);
  const risk = riskFromStock(stock);
  const eventImpact = getEventImpact(stock.symbol, sector);
  const geoHealth = window.riskUtils?.sectorGeoHealth?.(sector || 'Unknown') ?? 0;
  const sectorETF = SECTOR_ETF_MAP[sector] || 'SPY';
  const sectorPerf = context?.map?.[sectorETF];
  const sectorScore = clamp(50 + ((sectorPerf?.chg1M ?? 0) * 3) + ((sectorPerf?.chg3M ?? 0) * 1.5), 20, 85);
  const macroScore = clamp((context?.score ?? 50) + ((RATE_SENSITIVITY[sector] || 0) * -((context?.rates?.chg1M ?? 0) / 10)), 15, 85);
  const baseScore = stock.scoreObj?.total ?? 50;

  const mlScore = (mlPrediction && mlPrediction.favorability != null) ? mlPrediction.favorability : null;
  const mlWeight = mlScore !== null ? (mlPrediction.factor_only ? 0.15 : 0.30) : 0;
  const factorScale = 1 - mlWeight;

  const rawTotal = clamp(
    (mlWeight > 0 ? mlScore * mlWeight : 0) +
    (baseScore * 0.26 * factorScale) +
    (trend.score * 0.18 * factorScale) +
    (valuation.score * 0.14 * factorScale) +
    (quality.score * 0.14 * factorScale) +
    (sentiment.score * 0.08 * factorScale) +
    (sectorScore * 0.10 * factorScale) +
    (macroScore * 0.06 * factorScale) +
    (eventImpact.score * 0.02 * factorScale) +
    (clamp(50 + geoHealth * 0.4, 10, 90) * 0.02 * factorScale),
    1,
    100
  );

  const upsideToTarget = info?.targetMeanPrice && stock.price ? ((info.targetMeanPrice - stock.price) / stock.price) * 100 : null;
  const drawdownRiskPct = mlPrediction?.drawdownRisk != null ? Math.round(mlPrediction.drawdownRisk * 100) : null;
  let favorability = 'Medio';
  const mlOutperformPct = mlPrediction?.outperformProb != null ? mlPrediction.outperformProb * 100 : null;
  const cautionFlags = [];
  let realismPenalty = 0;
  let realismBoost = 0;

  if (valuation.label === 'Cara') {
    realismPenalty += 9;
    cautionFlags.push('valuacion exigente');
  } else if (valuation.label === 'Barata') {
    realismBoost += 3;
  }

  if (sentiment.label === 'Sobrecomprado') {
    realismPenalty += 8;
    cautionFlags.push('timing sobrecomprado');
  } else if (sentiment.label === 'Sobrevendido' && quality.label !== 'Fragil') {
    realismBoost += 2;
  }

  if (risk.level === 'Alto') {
    realismPenalty += 10;
    cautionFlags.push('volatilidad elevada');
  } else if (risk.level === 'Bajo') {
    realismBoost += 2;
  }

  if (trend.label === 'Debil') {
    realismPenalty += 10;
    cautionFlags.push('tendencia deteriorada');
  } else if (trend.label === 'Fuerte') {
    realismBoost += 4;
  }

  if (quality.label === 'Fragil') {
    realismPenalty += 7;
    cautionFlags.push('fundamentales fragiles');
  } else if (quality.label === 'Solida') {
    realismBoost += 3;
  }

  if (eventImpact.eventRisk === 'Elevado') {
    realismPenalty += 6;
    cautionFlags.push('evento cercano con volatilidad alta');
  }

  if ((context?.score ?? 50) <= 42 && (sectorPerf?.chg1M ?? 0) < 0) {
    realismPenalty += 5;
    cautionFlags.push('macro y sector con poco apoyo');
  } else if ((context?.score ?? 50) >= 60 && (sectorPerf?.chg1M ?? 0) > 0) {
    realismBoost += 2;
  }

  if (drawdownRiskPct !== null) {
    if (drawdownRiskPct >= 40) {
      realismPenalty += 10;
      cautionFlags.push('drawdown esperado demasiado alto');
    } else if (drawdownRiskPct >= 30) {
      realismPenalty += 6;
    } else if (drawdownRiskPct <= 18) {
      realismBoost += 2;
    }
  }

  if (mlOutperformPct !== null) {
    if (mlOutperformPct < 46) {
      realismPenalty += 7;
      cautionFlags.push('sin ventaja cuantitativa clara');
    } else if (mlOutperformPct >= 60) {
      realismBoost += 2;
    }
  }

  if (mlPrediction?.confidence === 'low') realismPenalty += 4;
  else if (mlPrediction?.confidence === 'high') realismBoost += 1;

  if (mlPrediction?.factor_only) realismPenalty += 3;

  if (Number.isFinite(upsideToTarget) && upsideToTarget < 5 && valuation.label === 'Cara') {
    realismPenalty += 4;
    cautionFlags.push('upside demasiado corto');
  }

  const decisionScore = clamp(rawTotal - realismPenalty + realismBoost, 1, 100);
  const total = Math.round(decisionScore);
  if (total >= 80) favorability = 'Muy alto';
  else if (total >= 66) favorability = 'Alto';
  else if (total < 48) favorability = 'Bajo';

  const factorProbability = clamp(
    16 +
    (decisionScore * 0.70) +
    ((quality.score - 50) * 0.08) -
    (risk.level === 'Alto' ? 8 : 0) +
    (eventImpact.eventRisk === 'Elevado' ? 5 : 0) +
    (sentiment.label === 'Sobrecomprado' ? 4 : 0) -
    (trend.label === 'Fuerte' ? 3 : 0),
    18,
    88
  );
  const probability = Math.round(
    mlOutperformPct !== null
      ? (mlWeight > 0.20 ? mlOutperformPct * 0.65 + factorProbability * 0.35 : mlOutperformPct * 0.35 + factorProbability * 0.65)
      : factorProbability
  );

  const strongSellSignal =
    (
      decisionScore <= 34 &&
      (
        trend.label === 'Debil' ||
        sentiment.label === 'Sobrecomprado' ||
        valuation.label === 'Cara' ||
        risk.level === 'Alto'
      )
    ) ||
    (
      drawdownRiskPct !== null &&
      drawdownRiskPct >= 35 &&
      eventImpact.eventRisk === 'Elevado' &&
      trend.label !== 'Fuerte'
    ) ||
    (
      mlOutperformPct !== null &&
      mlOutperformPct < 44 &&
      valuation.label === 'Cara' &&
      trend.label !== 'Fuerte'
    );

  const buySignal =
    decisionScore >= 76 &&
    probability >= 61 &&
    trend.label === 'Fuerte' &&
    valuation.label !== 'Cara' &&
    risk.level !== 'Alto' &&
    eventImpact.eventRisk !== 'Elevado';

  const avoidSignal = decisionScore < 45 || probability < 42;

  let clearVerdict = 'Esperar mejor momento';
  let finalAction = 'Mantener';
  let entryAction = 'Esperar';
  let holdingAction = 'Mantener';
  let actionReason = 'El balance riesgo-retorno existe, pero todavía no justifica una decisión agresiva.';

  if (strongSellSignal) {
    clearVerdict = 'Señal de salida o recorte';
    finalAction = 'Vender';
    entryAction = 'No entrar';
    holdingAction = 'Vender';
    actionReason = `Hoy pesa más proteger capital que perseguir upside: ${cautionFlags.slice(0, 3).join(', ') || 'el riesgo supera al premio'}.`;
  } else if (buySignal) {
    clearVerdict = 'Favorable para entrar';
    finalAction = 'Comprar';
    entryAction = 'Comprar';
    holdingAction = 'Mantener';
    actionReason = 'La combinación de tendencia, valuación y contexto sí justifica una entrada disciplinada.';
  } else if (avoidSignal) {
    clearVerdict = 'Evitar por ahora';
    finalAction = 'Evitar';
    entryAction = 'No entrar';
    holdingAction = risk.level === 'Alto' || sentiment.label === 'Sobrecomprado' ? 'Reducir' : 'Mantener';
    actionReason = 'La tesis todavía no ofrece una relación riesgo-retorno suficientemente atractiva.';
  } else if (decisionScore < 58 || eventImpact.eventRisk === 'Elevado') {
    clearVerdict = 'Mejor esperar confirmación';
    finalAction = 'Mantener';
    entryAction = 'Esperar';
    holdingAction = sentiment.label === 'Sobrecomprado' ? 'Reducir' : 'Mantener';
    actionReason = 'No está rota, pero tampoco ofrece una ventana limpia para aumentar exposición ahora mismo.';
  } else {
    clearVerdict = 'Mantener con disciplina';
    finalAction = 'Mantener';
    entryAction = 'Esperar retroceso';
    holdingAction = 'Mantener';
    actionReason = 'La lectura es aceptable, pero prefiero una entrada mejor o más confirmación antes de comprar.';
  }

  const horizon = mlPrediction?.horizon === '120d'
    ? '9 a 18 meses'
    : mlPrediction?.horizon === '20d'
      ? '1 a 3 meses'
      : risk.level === 'Alto' ? '6 a 12 meses' : decisionScore >= 70 ? '9 a 18 meses' : '3 a 9 meses';
  const conviction = clamp(
    mlPrediction?.confidence === 'high'
      ? 9
      : mlPrediction?.confidence === 'medium'
        ? 7
        : Math.round(decisionScore / 10),
    1,
    10
  );
  const riskAdjustedScore = mlPrediction?.riskAdjusted != null ? Math.round(Math.min(mlPrediction.riskAdjusted, decisionScore)) : Math.round(decisionScore);

  const explanation = [
    mlPrediction ? `Motor cuantitativo: ${Math.round((mlPrediction.outperformProb || 0) * 100)}% de probabilidad de outperform en ${mlPrediction.horizon}, con confianza ${mlPrediction.confidence}.` : null,
    realismPenalty > 0 ? `Lectura realista: el score se ajustó a la baja por ${cautionFlags.slice(0, 3).join(', ') || 'riesgos activos que no conviene ignorar'}.` : 'Lectura realista: no veo una penalización fuerte de riesgo por ahora.',
    `Momentum: ${fmtPct(stock.chg1M)} en 1 mes, ${fmtPct(stock.chg3M)} en 3 meses y ${fmtPct(stock.chg6M)} en 6 meses.`,
    `Valuacion ${valuation.label.toLowerCase()}: ${valuation.reason}`,
    `Calidad del negocio ${quality.label.toLowerCase()}: ${quality.reason}`,
    `Riesgo ${risk.level.toLowerCase()}: volatilidad ${Number.isFinite(stock.volatility) ? `${stock.volatility.toFixed(1)}%` : 'sin lectura live'} y drawdown historico ${fmtPct(-risk.maxDrawdown)}.${drawdownRiskPct !== null ? ` Riesgo de caída >10%: ${drawdownRiskPct}%.` : ''}`,
    `Contexto: ${context?.ratesText || 'Sin lectura macro disponible'} ${sectorPerf ? `El sector viene en ${fmtPct(sectorPerf.chg1M)} en 1 mes.` : ''}`.trim(),
    `Sentimiento: ${sentiment.label.toLowerCase()}. ${sentiment.reason}`,
    `Catalizador: ${eventImpact.reason}`,
  ].filter(Boolean);

  const thesis = [];
  if (trend.label === 'Fuerte') thesis.push('La accion trae una tendencia mas limpia y consistente que la mayoria de rebotes de corto plazo.');
  if (valuation.label !== 'Cara') thesis.push('La valuacion no se ve desanclada frente al crecimiento disponible hoy.');
  if (quality.label === 'Solida') thesis.push('La calidad del negocio respalda mejor el movimiento y reduce la dependencia de puro entusiasmo.');
  if ((sectorPerf?.chg1M ?? 0) > 0) thesis.push('Su sector esta recibiendo flujo, lo que ayuda a que el mercado premie buenas noticias.');
  if (!thesis.length) thesis.push('Solo entraria si aparece una mejora clara en resultados o si la valuacion se enfria.');
  thesis.push(actionReason);

  const risks = [];
  if (valuation.label === 'Cara') risks.push('La valuacion ya deja poco margen para decepciones.');
  if (risk.level === 'Alto') risks.push('La accion puede corregir fuerte aunque la tesis siga viva.');
  if (quality.label === 'Fragil') risks.push('La calidad operativa todavia no da suficiente respaldo si el mercado deja de ser complaciente.');
  if ((context?.rates?.chg1M ?? 0) > 4 && (RATE_SENSITIVITY[sector] || 0) < 0) risks.push('Las tasas al alza golpean especialmente a este tipo de companias.');
  if (sentiment.label === 'Sobrecomprado') risks.push('El timing esta caliente y puede venir toma de ganancias.');
  if (eventImpact.eventRisk === 'Elevado') risks.push('Hay un evento cercano que puede disparar volatilidad y cambiar la lectura rapidamente.');
  if (drawdownRiskPct !== null && drawdownRiskPct >= 35) risks.push('El motor cuantitativo ve un riesgo relevante de drawdown superior a 10% en este horizonte.');
  if (!risks.length) risks.push('El principal riesgo es que el momentum se apague y el mercado rote fuera del sector.');

  let catalyst = 'Necesita confirmar crecimiento y que el mercado siga premiando ese sector.';
  if (upsideToTarget && upsideToTarget > 10) {
    catalyst = `Necesita ejecutar bien en resultados; si lo hace, el consenso todavia ve espacio de ${fmtPct(upsideToTarget)}.`;
  } else if ((stock.volumeRatio ?? 1) > 1.5) {
    catalyst = 'Necesita que el volumen actual se convierta en tendencia y no solo en ruido de corto plazo.';
  } else if (eventImpact.nearest?.title) {
    catalyst = `El siguiente catalizador importante es ${eventImpact.nearest.title.toLowerCase()}, y de ahi puede venir la siguiente pierna del movimiento.`;
  }

  let crashEvent = 'Un guidance flojo o una decepcion en resultados le puede pegar duro.';
  if (valuation.label === 'Cara') crashEvent = 'Si el crecimiento se desacelera, la compresion de multiples puede tumbarla con fuerza.';
  else if ((context?.rates?.chg1M ?? 0) > 4) crashEvent = 'Una nueva subida fuerte en tasas puede cambiar el apetito del mercado.';
  else if (eventImpact.nearest?.title) crashEvent = `${eventImpact.nearest.title} podria salir peor de lo esperado y romper la tesis.`;

  return {
    total,
    rawScore: Math.round(rawTotal),
    realismPenalty,
    realismBoost,
    favorability,
    probability,
    clearVerdict,
    finalAction,
    entryAction,
    holdingAction,
    actionReason,
    horizon,
    conviction,
    valuation,
    quality,
    trend,
    sentiment,
    risk,
    eventImpact,
    explanation,
    thesis,
    risks,
    catalyst,
    crashEvent,
    upsideToTarget,
    drawdownRiskPct,
    riskAdjustedScore,
    modelConfidence: mlPrediction?.confidence || 'low',
    topFactors: mlPrediction?.topFactors || [],
    mlPrediction: mlPrediction || null,
  };
}

function loadMarketContext() {
  if (location.protocol === 'file:') return Promise.resolve(null);
  const cached = window.riskEngine.state.marketContext;
  if (cached && (Date.now() - cached.timestamp) < 180000) return Promise.resolve(cached);

  return fetch(`/api/screener?symbols=${MACRO_SYMBOLS.join(',')}`)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    })
    .then((payload) => {
      const map = Object.fromEntries((payload.data || []).filter((item) => item.ok).map((item) => [item.symbol, item]));
      const marketContext = { ...buildMacroView(map), timestamp: Date.now() };
      window.riskEngine.state.marketContext = marketContext;
      renderMacroDashboard(marketContext);
      return marketContext;
    })
    .catch(() => null);
}

function renderMacroDashboard(context) {
  const el = document.getElementById('macro-dashboard');
  if (!el) return;
  if (!context) {
    el.innerHTML = '<div class="hero-loading">No pude leer el contexto macro en vivo.</div>';
    return;
  }

  const leaderCards = context.leaders.map((item) => `
    <div class="macro-mini-card">
      <div class="macro-mini-label">${item.symbol}</div>
      <div class="macro-mini-value" style="color:${(item.chg1M ?? 0) >= 0 ? 'var(--success)' : 'var(--danger)'}">${fmtPct(item.chg1M)}</div>
      <div class="macro-mini-sub">1 mes</div>
    </div>
  `).join('');

  el.innerHTML = `
    <div class="macro-hero">
      <div>
        <div class="hero-label">ANALISIS DE MERCADO EN VIVO</div>
        <h3>${context.riskTone}</h3>
        <p>${context.description}</p>
      </div>
      <div class="macro-pill">${buildMarketHeadline(context)}</div>
    </div>
    <div class="macro-grid">
      <div class="macro-card">
        <div class="macro-card-label">S&P 500</div>
        <div class="macro-card-value">${fmtPct(context.benchmark?.chg1M)}</div>
        <div class="macro-card-sub">Ultimo mes</div>
      </div>
      <div class="macro-card">
        <div class="macro-card-label">Nasdaq</div>
        <div class="macro-card-value">${fmtPct(context.growthBenchmark?.chg1M)}</div>
        <div class="macro-card-sub">Growth proxy</div>
      </div>
      <div class="macro-card">
        <div class="macro-card-label">Tasas 10Y</div>
        <div class="macro-card-value">${Number.isFinite(context.rates?.price) ? context.rates.price.toFixed(2) : '—'}</div>
        <div class="macro-card-sub">${context.ratesText}</div>
      </div>
    </div>
    <div class="macro-mini-grid">${leaderCards}</div>
  `;
}

function loadBaseUniverse(force = false) {
  if (location.protocol === 'file:') return Promise.resolve(getBaseUniverse());
  const cached = window.riskEngine.state.baseUniverse;
  const fetchedAt = window.riskEngine.state.baseUniverseFetchedAt || 0;
  if (!force && cached.length && (Date.now() - fetchedAt) < 180000) return Promise.resolve(cached);

  return fetch('/api/trending')
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    })
    .then((payload) => {
      const universe = (payload.universe || []).map((item) => ({
        t: item.t || item.symbol,
        n: item.n || item.name || item.symbol,
        s: item.s || item.sector || item.industry || null,
        e: item.e || item.quoteType || 'STK',
        marketCap: item.marketCap ?? null,
      })).filter((item) => item.t);

      window.riskEngine.state.baseUniverse = universe;
      window.riskEngine.state.baseUniverseFetchedAt = Date.now();
      window.riskUi?.refreshHomeLanding?.();
      return universe;
    })
    .catch(() => cached || []);
}

function renderEventCalendar(calendar) {
  const el = document.getElementById('event-calendar');
  if (!el) return;
  const cleanEvents = dedupeEventList(calendar?.events || []);
  if (!cleanEvents.length) {
    el.innerHTML = '<div class="hero-loading">No pude construir el calendario de catalizadores.</div>';
    return;
  }

  const updated = new Date(calendar.updatedAt || Date.now()).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
  el.innerHTML = `
    <div class="event-calendar-head">
      <div>
        <div class="hero-label">CATALYST CALENDAR</div>
        <h3>Eventos que pueden mover mercado y acciones</h3>
      </div>
      <div class="market-news-ts">Actualizado ${updated}</div>
    </div>
    <div class="event-calendar-grid">
      ${cleanEvents.slice(0, 10).map((event) => `
        <div class="event-card ${event.bias === 'headwind' ? 'event-card-negative' : event.bias === 'tailwind' ? 'event-card-positive' : ''}">
          <div class="event-card-topline">
            <span class="impact-chip ${event.bias === 'headwind' ? 'impact-negative' : event.bias === 'tailwind' ? 'impact-positive' : 'impact-neutral'}">${event.label || event.type}</span>
            <span class="news-card-score">${event.daysText || 'Hoy'}</span>
          </div>
          <div class="news-card-title">${event.title}</div>
          <div class="news-card-meta">${event.scope === 'macro' ? 'Mercado global' : (event.symbol || 'Corporativo')} · ${event.dateLabel || ''}</div>
          <div class="news-card-why">${event.summary || ''}</div>
          ${event.symbol ? `<div class="impact-group"><div class="impact-group-label">Ticker</div><div class="impact-chip-row"><span class="impact-chip impact-neutral">${event.symbol}</span></div></div>` : ''}
          ${event.sectors?.length ? `<div class="impact-group"><div class="impact-group-label">Sectores</div><div class="impact-chip-row">${event.sectors.slice(0, 4).map((sector) => `<span class="impact-chip impact-neutral">${sector}</span>`).join('')}</div></div>` : ''}
        </div>
      `).join('')}
    </div>
  `;
  window.riskUi?.refreshHomeLanding?.();
}

function loadEventCalendar(symbols = []) {
  if (location.protocol === 'file:') return Promise.resolve(null);
  const normalizedSymbols = [...new Set((symbols || []).map((item) => String(item || '').toUpperCase()).filter(Boolean))].slice(0, 18);
  const cached = window.riskEngine.state.eventCalendar;
  const sameSymbols = JSON.stringify(cached?.symbols || []) === JSON.stringify(normalizedSymbols);
  if (cached && sameSymbols && (Date.now() - cached.timestamp) < 300000) {
    renderEventCalendar(cached);
    return Promise.resolve(cached);
  }

  const params = new URLSearchParams();
  params.set('scope', 'market');
  if (normalizedSymbols.length) params.set('symbols', normalizedSymbols.join(','));

  return fetch(`/api/events?${params.toString()}`)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    })
    .then((payload) => {
      const eventCalendar = {
        ...payload,
        symbols: normalizedSymbols,
        timestamp: Date.now(),
      };
      window.riskEngine.state.eventCalendar = eventCalendar;
      renderEventCalendar(eventCalendar);
      return eventCalendar;
    })
    .catch(() => null);
}

function normalizeMlPrediction(payload) {
  if (!payload || payload.error) return null;
  if (payload.favorability == null) return null;
  return {
    ticker: payload.ticker,
    horizon: payload.horizon || '20d',
    favorability: Number(payload.favorability ?? 0),
    confidence: String(payload.confidence || 'low'),
    outperformProb: Number(payload.outperform_prob ?? 0),
    drawdownRisk: Number(payload.drawdown_risk ?? 0),
    riskAdjusted: Number(payload.risk_adjusted ?? payload.favorability ?? 0),
    topFactors: Array.isArray(payload.top_factors) ? payload.top_factors : [],
    factorScores: payload.factor_scores || {},
    completeness: Number(payload.completeness ?? 0),
    factor_only: Boolean(payload.factor_only),
  };
}

function loadMlPredictions(symbols = [], horizon = '20d', force = false) {
  if (location.protocol === 'file:') return Promise.resolve({});

  const normalizedSymbols = [...new Set((symbols || []).map((item) => String(item || '').toUpperCase()).filter(Boolean))].slice(0, 50);
  if (!normalizedSymbols.length) return Promise.resolve({});

  const cacheKey = `${horizon}:${normalizedSymbols.join(',')}`;
  const cached = window.riskEngine.state.mlBatchCache[cacheKey];
  if (!force && cached && (Date.now() - cached.timestamp) < 180000) {
    return Promise.resolve(cached.data);
  }

  return fetch('/api/ml-predict/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tickers: normalizedSymbols, horizon }),
  })
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    })
    .then((payload) => {
      const map = Object.fromEntries(
        (payload.results || [])
          .map((item) => normalizeMlPrediction(item))
          .filter(Boolean)
          .map((item) => [item.ticker, item])
      );
      window.riskEngine.state.mlBatchCache[cacheKey] = { data: map, timestamp: Date.now() };
      normalizedSymbols.forEach((symbol) => {
        if (map[symbol]) {
          window.riskEngine.state.mlSingleCache[symbol] = { data: map[symbol], timestamp: Date.now() };
        }
      });
      return map;
    })
    .catch(() => (cached ? cached.data : {}));
}

function loadMlPrediction(symbol, horizon = '20d', force = false) {
  const ticker = String(symbol || '').toUpperCase().trim();
  if (!ticker || location.protocol === 'file:') return Promise.resolve(null);

  const cached = window.riskEngine.state.mlSingleCache[ticker];
  if (!force && cached && (Date.now() - cached.timestamp) < 180000) {
    return Promise.resolve(cached.data);
  }

  return fetch(`/api/ml-predict?ticker=${encodeURIComponent(ticker)}&horizon=${encodeURIComponent(horizon)}`)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    })
    .then((payload) => {
      const normalized = normalizeMlPrediction(payload);
      if (normalized) {
        window.riskEngine.state.mlSingleCache[ticker] = { data: normalized, timestamp: Date.now() };
      }
      return normalized;
    })
    .catch(() => (cached ? cached.data : null));
}

function fetchAssetMetaLive(symbol) {
  const ticker = String(symbol || '').toUpperCase().trim();
  if (!ticker || location.protocol === 'file:') return Promise.resolve(null);

  const cached = window.riskEngine?.state?.assetMetaCache?.[ticker];
  if (cached && (Date.now() - cached.timestamp) < 3600000) {
    return Promise.resolve(cached.data);
  }

  return fetch(`/api/asset-info?ticker=${encodeURIComponent(ticker)}`)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    })
    .then((payload) => {
      if (!window.riskEngine?.state?.assetMetaCache) return payload;
      window.riskEngine.state.assetMetaCache[ticker] = {
        data: payload,
        timestamp: Date.now(),
      };
      return payload;
    })
    .catch(() => (cached ? cached.data : null));
}

function getCustomUniverse() {
  return readJson(CUSTOM_UNIVERSE_KEY, []);
}

function saveCustomUniverse(items) {
  writeJson(CUSTOM_UNIVERSE_KEY, items);
  window.riskEngine.state.customUniverse = items;
}

function addTickerToUniverse(entry) {
  const current = getCustomUniverse();
  const normalized = normalizeTickerEntry(entry);
  if (!normalized) return current;
  const next = mergeUniverse(current, [normalized]);
  saveCustomUniverse(next);
  return next;
}

function removeTickerFromUniverse(symbol) {
  const next = getCustomUniverse().filter((item) => item.t !== symbol);
  saveCustomUniverse(next);
  return next;
}

function getFavorites() {
  return readJson(FAVORITES_KEY, []);
}

function saveFavorites(items) {
  writeJson(FAVORITES_KEY, items);
  window.riskEngine.state.favorites = items;
}

function addFavorite(entry) {
  const current = getFavorites();
  const normalized = normalizeTickerEntry(entry);
  if (!normalized) return current;
  const next = mergeUniverse(current, [normalized]);
  saveFavorites(next);
  return next;
}

function removeFavorite(symbol) {
  const target = String(symbol || '').toUpperCase().trim();
  const next = getFavorites().filter((item) => item.t !== target);
  saveFavorites(next);
  return next;
}

function isFavorite(symbol) {
  const target = String(symbol || '').toUpperCase().trim();
  return getFavorites().some((item) => item.t === target);
}

function toggleFavorite(entry) {
  const normalized = normalizeTickerEntry(entry);
  if (!normalized) return false;
  if (isFavorite(normalized.t)) {
    removeFavorite(normalized.t);
    return false;
  }
  addFavorite(normalized);
  return true;
}

function syncFavorites(data = [], context = null) {
  const benchmarkPrice = context?.benchmark?.price ?? null;
  const now = Date.now();
  const favorites = getFavorites();
  if (!favorites.length) return favorites;

  const next = favorites.map((favorite) => {
    const current = data.find((stock) => stock.symbol === favorite.t || stock.t === favorite.t);
    if (!current?.ok && !Number.isFinite(current?.price)) return favorite;

    const baselinePrice = Number.isFinite(favorite.baselinePrice) ? favorite.baselinePrice : current.price;
    const benchmarkBase = Number.isFinite(favorite.benchmarkPrice) ? favorite.benchmarkPrice : benchmarkPrice;
    const returnPct = baselinePrice ? ((current.price - baselinePrice) / baselinePrice) * 100 : null;
    const benchmarkReturnPct = benchmarkPrice && benchmarkBase ? ((benchmarkPrice - benchmarkBase) / benchmarkBase) * 100 : null;

    return {
      ...favorite,
      n: current.n || current.name || favorite.n,
      s: current.s || current.sector || favorite.s,
      addedAt: favorite.addedAt || now,
      baselinePrice,
      baselineScore: Number.isFinite(favorite.baselineScore) ? favorite.baselineScore : current.analysis?.total,
      baselineAction: favorite.baselineAction || current.analysis?.finalAction,
      benchmarkPrice: benchmarkBase,
      currentPrice: current.price,
      currentScore: current.analysis?.total ?? favorite.currentScore,
      currentAction: current.analysis?.finalAction || favorite.currentAction,
      returnPct,
      benchmarkReturnPct,
      alpha: Number.isFinite(returnPct) && Number.isFinite(benchmarkReturnPct) ? returnPct - benchmarkReturnPct : null,
      lastUpdated: now,
    };
  });

  saveFavorites(next);
  return next;
}

function searchTickers(query) {
  return fetch(`/api/stock?type=search&q=${encodeURIComponent(query)}`)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    })
    .then(async (payload) => {
      const baseResults = (payload.results || []).map((item) => ({
        t: item.symbol,
        n: item.name,
        s: item.sector || item.industry || (item.type === 'ETF' ? 'ETF' : null),
        e: item.type === 'ETF' ? 'ETF' : 'STK',
        exchange: item.exchange,
        type: item.type,
      }));

      const enriched = await Promise.all(baseResults.slice(0, 8).map(async (item) => {
        if (item.s || item.e === 'ETF') return item;
        const liveMeta = await fetchAssetMetaLive(item.t);
        return {
          ...item,
          n: liveMeta?.name || item.n,
          s: liveMeta?.sector || liveMeta?.industry || item.s || null,
        };
      }));

      return enriched.map((item) => ({
        ...item,
        s: item.s || 'Mercado',
      }));
    });
}

function syncPickHistory(data, context) {
  const history = readJson(PICK_HISTORY_KEY, []);
  const benchmarkPrice = context?.benchmark?.price ?? null;
  const now = Date.now();
  const favorable = [...data]
    .filter((item) => item.ok && item.analysis && item.analysis.finalAction === 'Comprar')
    .sort((a, b) => b.analysis.total - a.analysis.total)
    .slice(0, 5);

  favorable.forEach((stock) => {
    const alreadyOpen = history.find((item) => item.symbol === stock.symbol && item.status === 'open');
    if (alreadyOpen) return;
    history.push({
      id: `${stock.symbol}-${now}`,
      symbol: stock.symbol,
      name: stock.n || stock.name,
      openedAt: now,
      baselinePrice: stock.price,
      benchmarkPrice,
      score: stock.analysis.total,
      action: stock.analysis.finalAction,
      probability: stock.analysis.probability,
      conviction: stock.analysis.conviction,
      status: 'open',
    });
  });

  history.forEach((item) => {
    if (item.status !== 'open') return;
    const current = data.find((stock) => stock.symbol === item.symbol);
    if (!current) return;
    item.currentPrice = current.price;
    item.currentScore = current.analysis?.total ?? item.score;
    item.returnPct = item.baselinePrice ? ((current.price - item.baselinePrice) / item.baselinePrice) * 100 : null;
    if (benchmarkPrice && item.benchmarkPrice) {
      item.benchmarkReturnPct = ((benchmarkPrice - item.benchmarkPrice) / item.benchmarkPrice) * 100;
      item.alpha = item.returnPct - item.benchmarkReturnPct;
    }
    const ageDays = (now - item.openedAt) / 86400000;
    if (ageDays >= 30) item.status = 'closed';
  });

  writeJson(PICK_HISTORY_KEY, history);
  window.riskEngine.state.pickHistory = history;
  return history;
}

function getPickStats() {
  const history = readJson(PICK_HISTORY_KEY, []);
  const closed = history.filter((item) => item.status === 'closed' && Number.isFinite(item.returnPct));
  const recent = history
    .filter((item) => Number.isFinite(item.returnPct))
    .sort((a, b) => b.openedAt - a.openedAt)
    .slice(0, 30);
  const hitRate = closed.length ? (closed.filter((item) => (item.alpha ?? item.returnPct) > 0).length / closed.length) * 100 : 0;
  const avgReturn = recent.length ? recent.reduce((sum, item) => sum + (item.returnPct || 0), 0) / recent.length : 0;
  const avgBenchmark = recent.length ? recent.reduce((sum, item) => sum + (item.benchmarkReturnPct || 0), 0) / recent.length : 0;
  return {
    history,
    closedCount: closed.length,
    hitRate,
    avgReturn,
    avgBenchmark,
    recent,
  };
}

function renderTrackingPanel() {
  const el = document.getElementById('tracking-panel');
  if (!el) return;
  const stats = getPickStats();
  if (!stats.history.length) {
    el.innerHTML = '<div class="hero-loading">El tracking empezara a registrar picks en cuanto aparezcan entradas favorables.</div>';
    return;
  }

  const summary = stats.recent.length
    ? `Ultimos ${stats.recent.length} picks monitorizados: ${fmtPct(stats.avgReturn)} vs ${fmtPct(stats.avgBenchmark)} del S&P`
    : 'Aun no hay suficientes picks para comparar contra el mercado.';

  const rows = stats.recent.slice(0, 6).map((item) => `
    <tr>
      <td><strong>${item.symbol}</strong></td>
      <td>${item.name || ''}</td>
      <td>${fmtPct(item.returnPct)}</td>
      <td>${fmtPct(item.benchmarkReturnPct)}</td>
      <td>${Number.isFinite(item.alpha) ? fmtPct(item.alpha) : '—'}</td>
    </tr>
  `).join('');

  el.innerHTML = `
    <div class="tracking-head">
      <div>
        <div class="hero-label">TRACKING DE PICKS</div>
        <h3>${summary}</h3>
      </div>
      <div class="tracking-badges">
        <div class="tracking-badge">
          <span>Rendimiento</span>
          <strong>${fmtPct(stats.avgReturn)}</strong>
        </div>
        <div class="tracking-badge">
          <span>Vs mercado</span>
          <strong>${fmtPct(stats.avgReturn - stats.avgBenchmark)}</strong>
        </div>
        <div class="tracking-badge">
          <span>% aciertos</span>
          <strong>${stats.closedCount ? `${stats.hitRate.toFixed(0)}%` : '—'}</strong>
        </div>
      </div>
    </div>
    <div class="tracking-table-wrap">
      <table class="tracking-table">
        <thead>
          <tr>
            <th>Ticker</th>
            <th>Pick</th>
            <th>Retorno</th>
            <th>S&P</th>
            <th>Alpha</th>
          </tr>
        </thead>
        <tbody>${rows || '<tr><td colspan="5">Sin datos suficientes todavia.</td></tr>'}</tbody>
      </table>
    </div>
  `;
  window.riskUi?.refreshHomeLanding?.();
}

function renderFavoriteDashboard() {
  const summaryEl = document.getElementById('watchlist-balance-summary');
  const bodyEl = document.getElementById('watchlist-balance-body');
  if (!summaryEl || !bodyEl) return;

  const favorites = getFavorites();
  const priced = favorites.filter((item) => Number.isFinite(item.returnPct));
  const avgReturn = priced.length ? priced.reduce((sum, item) => sum + item.returnPct, 0) / priced.length : null;
  const avgAlpha = priced.length
    ? priced.reduce((sum, item) => sum + (Number.isFinite(item.alpha) ? item.alpha : 0), 0) / priced.length
    : null;
  const winners = priced.length ? priced.filter((item) => item.returnPct >= 0).length : 0;

  summaryEl.innerHTML = `
    <div class="tracking-badge">
      <span>Favoritas</span>
      <strong>${favorites.length}</strong>
    </div>
    <div class="tracking-badge">
      <span>Balance general</span>
      <strong style="color:${(avgReturn ?? 0) >= 0 ? 'var(--success)' : 'var(--danger)'}">${Number.isFinite(avgReturn) ? fmtPct(avgReturn) : '—'}</strong>
    </div>
    <div class="tracking-badge">
      <span>Vs S&P</span>
      <strong>${Number.isFinite(avgAlpha) ? fmtPct(avgAlpha) : '—'}</strong>
    </div>
    <div class="tracking-badge">
      <span>Acierto actual</span>
      <strong>${priced.length ? `${Math.round((winners / priced.length) * 100)}%` : '—'}</strong>
    </div>
  `;

  bodyEl.innerHTML = favorites.length ? favorites.map((item) => `
    <tr onclick="mostrarDetalleStock('${item.t}')">
      <td><strong>${item.t}</strong><div class="table-subline">${item.n || ''}</div></td>
      <td>${formatDateShort(item.addedAt)}</td>
      <td>${Number.isFinite(item.baselinePrice) ? `$${item.baselinePrice.toFixed(2)}` : '—'}</td>
      <td>${Number.isFinite(item.currentPrice) ? `$${item.currentPrice.toFixed(2)}` : '—'}</td>
      <td style="color:${(item.returnPct ?? 0) >= 0 ? 'var(--success)' : 'var(--danger)'}">${Number.isFinite(item.returnPct) ? fmtPct(item.returnPct) : '—'}</td>
      <td>${Number.isFinite(item.alpha) ? fmtPct(item.alpha) : '—'}</td>
      <td>${item.currentAction || item.baselineAction || '—'}</td>
    </tr>
  `).join('') : '<tr><td colspan="7">Marca acciones como favoritas para empezar a medir su balance desde el precio live de entrada.</td></tr>';

  window.riskUi?.refreshHomeLanding?.();
}

function renderPickCalendar() {
  const panel = document.getElementById('pick-calendar-panel');
  if (!panel) return;

  const stats = getPickStats();
  const filterInput = document.getElementById('pick-date-filter');
  const selectedDate = filterInput?.value || '';
  const rows = stats.history
    .filter((item) => !selectedDate || dateKey(item.openedAt) === selectedDate)
    .sort((a, b) => b.openedAt - a.openedAt);
  const priced = rows.filter((item) => Number.isFinite(item.returnPct));
  const avgReturn = priced.length ? priced.reduce((sum, item) => sum + item.returnPct, 0) / priced.length : null;
  const avgAlpha = priced.length ? priced.reduce((sum, item) => sum + (Number.isFinite(item.alpha) ? item.alpha : 0), 0) / priced.length : null;
  const openCount = rows.filter((item) => item.status === 'open').length;

  panel.innerHTML = `
    <div class="tracking-head">
      <div>
        <div class="hero-label">CALENDARIO DE PICKS</div>
        <h3>${selectedDate ? `Picks del ${formatDateShort(new Date(`${selectedDate}T12:00:00`).getTime())}` : 'Historial completo de recomendaciones'}</h3>
      </div>
      <div class="tracking-badges">
        <div class="tracking-badge"><span>Picks</span><strong>${rows.length}</strong></div>
        <div class="tracking-badge"><span>Abiertos</span><strong>${openCount}</strong></div>
        <div class="tracking-badge"><span>Balance</span><strong style="color:${(avgReturn ?? 0) >= 0 ? 'var(--success)' : 'var(--danger)'}">${Number.isFinite(avgReturn) ? fmtPct(avgReturn) : '—'}</strong></div>
        <div class="tracking-badge"><span>Vs S&P</span><strong>${Number.isFinite(avgAlpha) ? fmtPct(avgAlpha) : '—'}</strong></div>
      </div>
    </div>
    <div class="tracking-table-wrap">
      <table class="tracking-table">
        <thead>
          <tr>
            <th>Fecha</th>
            <th>Ticker</th>
            <th>Precio recomendado</th>
            <th>Precio actual</th>
            <th>Balance</th>
            <th>Vs S&P</th>
            <th>Score</th>
            <th>Estado</th>
          </tr>
        </thead>
        <tbody>
          ${rows.length ? rows.map((item) => `
            <tr onclick="mostrarDetalleStock('${item.symbol}')">
              <td>${formatDateShort(item.openedAt)}</td>
              <td><strong>${item.symbol}</strong><div class="table-subline">${item.name || ''}</div></td>
              <td>${Number.isFinite(item.baselinePrice) ? `$${item.baselinePrice.toFixed(2)}` : '—'}</td>
              <td>${Number.isFinite(item.currentPrice) ? `$${item.currentPrice.toFixed(2)}` : '—'}</td>
              <td style="color:${(item.returnPct ?? 0) >= 0 ? 'var(--success)' : 'var(--danger)'}">${Number.isFinite(item.returnPct) ? fmtPct(item.returnPct) : '—'}</td>
              <td>${Number.isFinite(item.alpha) ? fmtPct(item.alpha) : '—'}</td>
              <td>${item.currentScore ?? item.score ?? '—'}/100</td>
              <td>${item.status === 'open' ? 'Abierto' : 'Cerrado'}</td>
            </tr>
          `).join('') : '<tr><td colspan="8">Aún no hay picks registrados para este día.</td></tr>'}
        </tbody>
      </table>
    </div>
  `;
}

window.riskEngine = {
  state: {
    marketContext: null,
    eventCalendar: null,
    mlBatchCache: {},
    mlSingleCache: {},
    assetMetaCache: {},
    baseUniverse: [],
    baseUniverseFetchedAt: 0,
    customUniverse: getCustomUniverse(),
    favorites: getFavorites(),
    pickHistory: readJson(PICK_HISTORY_KEY, []),
  },
  sectorEtfMap: SECTOR_ETF_MAP,
  getBaseUniverse,
  loadBaseUniverse,
  getCustomUniverse,
  addTickerToUniverse,
  removeTickerFromUniverse,
  getFavorites,
  addFavorite,
  removeFavorite,
  toggleFavorite,
  isFavorite,
  mergeUniverse,
  searchTickers,
  loadMarketContext,
  loadEventCalendar,
  loadMlPredictions,
  loadMlPrediction,
  buildInvestmentCase,
  getEventImpact,
  syncFavorites,
  syncPickHistory,
  getPickStats,
  renderFavoriteDashboard,
  renderPickCalendar,
  renderTrackingPanel,
  renderMacroDashboard,
  renderEventCalendar,
  fmtMoneyCompact,
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    loadBaseUniverse().finally(() => loadMarketContext().finally(renderTrackingPanel));
  });
} else {
  loadBaseUniverse().finally(() => loadMarketContext().finally(renderTrackingPanel));
}
