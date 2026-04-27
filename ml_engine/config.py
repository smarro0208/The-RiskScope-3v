"""
Central configuration for the RiskScope ML engine.
All tunable parameters live here — never scatter magic numbers.
"""
from pathlib import Path

# ── Paths ─────────────────────────────────────────────────────────────────────
ROOT_DIR    = Path(__file__).parent
MODELS_DIR  = ROOT_DIR / "saved_models"
MODELS_DIR.mkdir(exist_ok=True)

# ── Data ──────────────────────────────────────────────────────────────────────
BENCHMARK_TICKER    = "SPY"
HISTORY_YEARS       = 8          # years of history to pull for training
MIN_HISTORY_DAYS    = 252        # require at least 1 year of price history
PRICE_INTERVAL      = "1d"

# Training universe — major US equities across sectors for a representative
# cross-section.  Expand this list to retrain on a broader universe.
TRAINING_UNIVERSE = list(dict.fromkeys([
    # Mega caps / core large caps
    "AAPL","MSFT","GOOGL","AMZN","NVDA","META","TSLA","BRK-B","JPM","JNJ",
    "V","UNH","XOM","PG","MA","HD","CVX","MRK","LLY","ABBV",
    "KO","PEP","AVGO","COST","MCD","WMT","BAC","ACN","DIS","ADBE",
    "CSCO","TMO","ABT","PFE","NKE","NFLX","TXN","AMD","QCOM","INTC",
    "CRM","AMGN","HON","LIN","CAT","RTX","GE","DE","UPS","BA",
    "GS","MS","BLK","AXP","C","WFC","USB","PNC","TFC","COF",

    # Financials
    "SCHW","BK","BKNG","CB","MMC","AON","ICE","SPGI","MCO","CME",

    # Additional financials
    "BAC","WFC","GS","MS","C","BLK","AXP","USB","PNC","TFC","COF",

    # Healthcare
    "DHR","BMY","CVS","CI","HUM","ISRG","SYK","MDT","BSX","VRTX",
    "REGN","GILD","ELV","ZTS","BDX","EW","IDXX","MRNA","HCA","CNC",

    # Consumer staples / discretionary
    "SBUX","LOW","TGT","TJX","MDLZ","CL","EL","KMB","GIS","KHC",
    "BKNG","ABNB","MAR","HLT","CMG","ROST","LULU","F","GM","ORLY",
    "AZO","DHI","LEN","NVR","ULTA","EBAY","EXPE","YUM","MGM","DRI",

    # Industrials
    "LMT","NOC","MMM","EMR","ETN","ITW","PH","CMI","FDX","GD",
    "CSX","NSC","UNP","TT","PCAR","JCI","ROK","PAYX","OTIS","FAST",

    # Energy
    "SLB","PSX","VLO","MPC","EOG","WMB","KMI","OKE","COP","HAL",

    # Technology / software / semis
    "ADBE","AMAT","LRCX","KLAC","ADI","MRVL","PANW","CRWD","FTNT","NOW",
    "INTU","WDAY","SNPS","CDNS","ANET","MU","NXPI","MCHP","MSI","ROP",
    "TEAM","DDOG","MDB","SHOP","NET","OKTA","ZS","HUBS","TTD","FSLR",

    # Communications
    "CMCSA","T","VZ","TMUS","CHTR","GOOG","EA","TTWO","PARA","WBD",

    # REITs and utilities
    "AMT","PLD","CCI","EQIX","PSA","O","SPG","WELL","AVB","EQR",
    "DUK","SO","D","AEP","SRE","XEL","ED","EXC","PEG","EIX",

    # Materials
    "SHW","FCX","NEM","DOW","DD","APD","ECL","PPG","NUE","VMC",
    "MLM","ALB","IFF","LYB","CF","MOS","BALL","IP","PKG","STLD",

    # Sector and market ETFs
    "XLK","XLF","XLV","XLE","XLI","XLY","XLP","XLU","XLB","XLRE",
    "XLC","QQQ","IWM","SPY","DIA","VTI",
]))

# ── Prediction horizons ────────────────────────────────────────────────────────
HORIZONS = {
    "20d":  20,
    "60d":  60,
    "120d": 120,
}
DEFAULT_HORIZON = "20d"

# ── Feature engineering ────────────────────────────────────────────────────────
MOMENTUM_WINDOWS  = {"mom_1m": 21, "mom_3m": 63, "mom_6m": 126, "mom_12_1": (252, 21)}
RISK_VOL_WINDOW   = 60    # days for volatility estimate
BETA_WINDOW       = 126   # days for beta estimate
VOLUME_SHORT_WIN  = 5     # days for "recent" volume
VOLUME_LONG_WIN   = 30    # days for "normal" volume
ROBUST_ZSCORE_CLIP = 3.0  # clip normalized features at ±3σ
HORIZON_TARGET_BUFFER = {
    "20d":  0.012,
    "60d":  0.025,
    "120d": 0.040,
}

SECTOR_ETF_BY_NAME: dict[str, str] = {
    "technology": "XLK",
    "financial services": "XLF",
    "healthcare": "XLV",
    "energy": "XLE",
    "industrials": "XLI",
    "consumer cyclical": "XLY",
    "consumer defensive": "XLP",
    "utilities": "XLU",
    "basic materials": "XLB",
    "real estate": "XLRE",
    "communication services": "XLC",
}

# Mapping of feature → sign direction where +1 means "higher is better"
FEATURE_DIRECTION: dict[str, int] = {
    "mom_1m":          +1,
    "mom_3m":          +1,
    "mom_6m":          +1,
    "mom_12_1":        +1,
    "rel_strength_1m": +1,
    "rel_strength_3m": +1,
    "rel_strength_6m": +1,
    "dist_52w_high":   +1,
    "trend_accel":     +1,
    "earnings_yield":  +1,
    "book_to_market":  +1,
    "fcf_yield":       +1,
    "sales_yield":     +1,
    "roe":             +1,
    "debt_to_equity":  -1,
    "operating_margin":+1,
    "profit_margin":   +1,
    "revenue_growth":  +1,
    "earnings_growth": +1,
    "vol_60d":         -1,
    "downside_vol_60d":-1,
    "max_drawdown_1y": +1,
    "beta":            -1,
    "abnormal_volume": +1,
    "earnings_gap_1d": +1,
    "spy_trend":       +1,
    "market_vol":      -1,
}

FEATURE_GROUPS: dict[str, list[str]] = {
    "momentum": ["mom_1m", "mom_3m", "mom_6m", "mom_12_1", "rel_strength_1m", "rel_strength_3m", "rel_strength_6m", "dist_52w_high", "trend_accel"],
    "value":    ["earnings_yield", "book_to_market", "fcf_yield", "sales_yield"],
    "quality":  ["roe", "debt_to_equity", "operating_margin", "profit_margin", "revenue_growth", "earnings_growth"],
    "risk":     ["vol_60d", "downside_vol_60d", "max_drawdown_1y", "beta"],
    "flow":     ["abnormal_volume", "earnings_gap_1d"],
    "macro":    ["spy_trend", "market_vol"],
}

# Human-readable factor labels (used in top_factors output)
FEATURE_LABELS: dict[str, str] = {
    "mom_1m":          "Momentum 1 mes",
    "mom_3m":          "Momentum 3 meses",
    "mom_6m":          "Momentum 6 meses",
    "mom_12_1":        "Tendencia largo plazo",
    "rel_strength_1m": "Fortaleza relativa 1 mes",
    "rel_strength_3m": "Fortaleza relativa 3 meses",
    "rel_strength_6m": "Fortaleza relativa 6 meses",
    "dist_52w_high":   "Cercania a maximos de 52 semanas",
    "trend_accel":     "Aceleracion de tendencia",
    "earnings_yield":  "Valuación atractiva (PE bajo)",
    "book_to_market":  "Precio/Valor en libros bajo",
    "fcf_yield":       "Flujo de caja libre sólido",
    "sales_yield":     "Ventas baratas frente al precio",
    "roe":             "Retorno sobre capital alto",
    "debt_to_equity":  "Apalancamiento alto",
    "operating_margin":"Márgenes operativos fuertes",
    "profit_margin":   "Rentabilidad neta fuerte",
    "revenue_growth":  "Crecimiento de ingresos",
    "earnings_growth": "Crecimiento de utilidades",
    "vol_60d":         "Volatilidad elevada",
    "downside_vol_60d":"Volatilidad bajista elevada",
    "max_drawdown_1y": "Caída histórica grande",
    "beta":            "Exposición alta al mercado",
    "abnormal_volume": "Volumen inusualmente alto",
    "earnings_gap_1d": "Gap post-earnings favorable",
    "spy_trend":       "Mercado en tendencia alcista",
    "market_vol":      "Volatilidad de mercado alta",
}

# ── Factor model weights ───────────────────────────────────────────────────────
FACTOR_WEIGHTS: dict[str, float] = {
    "momentum": 0.30,
    "value":    0.20,
    "quality":  0.20,
    "risk":     0.15,
    "flow":     0.15,
}

# ── Ensemble weights ───────────────────────────────────────────────────────────
ENSEMBLE_WEIGHTS: dict[str, float] = {
    "logistic": 0.45,
    "xgboost":  0.35,
    "factor":   0.20,
}

# ── Risk ───────────────────────────────────────────────────────────────────────
DRAWDOWN_THRESHOLD  = 0.10   # 10% drawdown is "significant"
DRAWDOWN_RISK_LAMBDA = 15.0  # penalty scalar in risk-adjusted score

# ── Model hyperparameters ──────────────────────────────────────────────────────
LR_PARAMS = {
    "penalty":    "elasticnet",
    "solver":     "saga",
    "l1_ratio":   0.5,
    "C":          0.5,
    "max_iter":   2000,
    "random_state": 42,
}

XGB_PARAMS = {
    "n_estimators":       400,
    "max_depth":          4,
    "learning_rate":      0.03,
    "subsample":          0.80,
    "colsample_bytree":   0.75,
    "min_child_weight":   8,
    "gamma":              1.0,
    "reg_alpha":          0.1,
    "reg_lambda":         2.0,
    "scale_pos_weight":   1.0,
    "eval_metric":        "logloss",
    "early_stopping_rounds": 25,
    "random_state":       42,
    "n_jobs":             -1,
    "verbosity":          0,
}

# ── Validation ─────────────────────────────────────────────────────────────────
CV_N_SPLITS       = 5
CV_GAP_DAYS       = 20    # days between train end and test start (avoids leakage)
MIN_TRAIN_SAMPLES = 500

# ── Confidence thresholds ──────────────────────────────────────────────────────
CONFIDENCE_THRESHOLDS = {
    "high":   0.68,   # probability ≥ 0.68 or ≤ 0.32
    "medium": 0.55,   # probability ≥ 0.55 or ≤ 0.45
    # below → "low"
}

MODEL_STABILITY_THRESHOLDS = {
    "auc_high":           0.62,
    "auc_medium":         0.56,
    "ic_high":            0.05,
    "ic_medium":          0.02,
    "return_high":        0.03,
    "return_medium":      0.0,
    "max_drawdown_high": -0.10,
    "max_drawdown_medium":-0.18,
}
