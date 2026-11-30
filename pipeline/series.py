"""Catalog of every series the dashboard downloads.

Each entry says where the data comes from (provider + code), its native
frequency and units, and a link to the public page where a person can check
an observation by hand. If a provider ever changes a code, this is the only
file that needs editing.
"""

START = "2015-01-01"  # sample period start (about 10 years of context)

BANXICO_SIE = "https://www.banxico.org.mx/SieInternet/"
INEGI_BIE = "https://www.inegi.org.mx/app/indicadores/"

SERIES = {
    # ---------------- INEGI (Banco de Indicadores API, source BIE-BISE) -------
    "gdp_yoy": {
        "provider": "inegi", "code": "736183", "freq": "Q",
        "name": "Real GDP, annual % change (original figures)",
        "units": "% change vs same quarter of previous year",
        "source": "INEGI, Producto Interno Bruto Trimestral (base 2018)",
        "check_url": "https://www.inegi.org.mx/temas/pib/",
    },
    "igae": {
        "provider": "inegi", "code": "737121", "freq": "M",
        "name": "Global Economic Activity Indicator (IGAE), index",
        "units": "Index, 2018 = 100 (original series)",
        "source": "INEGI, Indicador Global de la Actividad Económica (base 2018)",
        "check_url": "https://www.inegi.org.mx/temas/igae/",
    },
    "infl_headline": {
        "provider": "inegi", "code": "910406", "freq": "M",
        "name": "Headline inflation (INPC), annual %",
        "units": "% change vs same month of previous year",
        "source": "INEGI, Índice Nacional de Precios al Consumidor (base 2Q Jul 2018)",
        "check_url": "https://www.inegi.org.mx/temas/inpc/",
    },
    "infl_core": {
        "provider": "inegi", "code": "910407", "freq": "M",
        "name": "Core inflation, annual %",
        "units": "% change vs same month of previous year",
        "source": "INEGI, INPC subyacente",
        "check_url": "https://www.inegi.org.mx/temas/inpc/",
    },
    "unemployment": {
        "provider": "inegi", "code": "444612", "freq": "M",
        "name": "Urban unemployment rate (32 cities, ENOE)",
        "units": "% of the economically active population in the 32 largest cities",
        "source": "INEGI, ENOE, agregado urbano de 32 ciudades",
        "check_url": "https://www.inegi.org.mx/temas/empleo/",
    },
    "exports": {
        "provider": "inegi", "code": "33860", "freq": "M",
        "name": "Merchandise exports", "units": "Millions of US dollars",
        "source": "INEGI, Balanza Comercial de Mercancías de México",
        "check_url": "https://www.inegi.org.mx/temas/balanza/",
    },
    "imports": {
        "provider": "inegi", "code": "33861", "freq": "M",
        "name": "Merchandise imports", "units": "Millions of US dollars",
        "source": "INEGI, Balanza Comercial de Mercancías de México",
        "check_url": "https://www.inegi.org.mx/temas/balanza/",
    },
    "trade_balance": {
        "provider": "inegi", "code": "33229", "freq": "M",
        "name": "Merchandise trade balance", "units": "Millions of US dollars",
        "source": "INEGI, Balanza Comercial de Mercancías de México",
        "check_url": "https://www.inegi.org.mx/temas/balanza/",
    },
    # ---------------- Banco de México (SIE API) --------------------------------
    "policy_rate": {
        "provider": "banxico", "code": "SF61745", "freq": "D",
        "name": "Banxico target for the overnight interbank rate",
        "units": "% per year",
        "source": "Banco de México, SIE",
        "check_url": BANXICO_SIE + "consultarDirectorioInternetAction.do?sector=18&accion=consultarCuadro&idCuadro=CF101&locale=es",
    },
    "usdmxn": {
        "provider": "banxico", "code": "SF43718", "freq": "D",
        "name": "FIX exchange rate",
        "units": "Mexican pesos per US dollar (MXN per USD)",
        "source": "Banco de México, SIE (tipo de cambio FIX)",
        "check_url": "https://www.banxico.org.mx/tipcamb/main.do?page=tip&idioma=sp",
    },
    "remittances": {
        "provider": "banxico", "code": "SE27803", "freq": "M",
        "name": "Remittance inflows", "units": "Millions of US dollars",
        "source": "Banco de México, SIE (Ingresos por remesas)",
        "check_url": "https://www.banxico.org.mx/SieInternet/consultarDirectorioInternetAction.do?sector=1&accion=consultarDirectorioCuadros&locale=es",
    },
    # ---------------- Bank for International Settlements -----------------------
    "reer": {
        "provider": "bis", "code": "WS_EER/M.R.B.MX", "freq": "M",
        "name": "Real effective exchange rate, Mexico (broad, CPI based)",
        "units": "Index, 2020 = 100 (increase = real appreciation of the peso)",
        "source": "Bank for International Settlements, Effective exchange rates",
        "check_url": "https://data.bis.org/topics/EER",
    },
}
