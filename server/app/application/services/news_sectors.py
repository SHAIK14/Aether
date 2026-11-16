"""Headline -> sectors. For headlines that name no company ("defence stocks
rally", "banks, FMCG shine"), so a stock's move can still be tied to news
about its sector. Keys are the sector names in symbol_meta.sector. Keywords
only, no LLM; a headline may map to several sectors or to none.
"""

from __future__ import annotations

import re

_RAW: dict[str, str] = {
    "Aerospace & Defense": r"defen[cs]e|aerospace|\bdrones?\b|missiles?|shipbuild",
    "Banks": r"\bbanks\b|\bbanking\b|psu banks?|private banks?|\bbankex\b|bank nifty|nifty bank|lenders\b",
    "Finance": r"\bnbfcs?\b|housing finance|microfinance|\bmfis?\b|gold loans?",
    "Capital Markets": r"brokerages? stocks|capital market stocks|\bamcs?\b|mutual fund houses|exchanges? stocks|depositor(?:y|ies)",
    "Insurance": r"\binsurers?\b|insurance (?:stocks|sector|companies|firms)",
    "IT - Software": r"\bit (?:stocks|sector|shares|companies|firms|services|majors|pack)\b|software (?:stocks|exporters)|nifty it\b|tech stocks",
    "IT - Services": r"\bit (?:stocks|sector|shares|companies|firms|services|majors|pack)\b|nifty it\b",
    "Pharmaceuticals & Biotechnology": r"\bpharma\b|pharmaceuticals?|drug ?makers?|generic drugs|\bbiotech|\busfda\b",
    "Healthcare Services": r"\bhospitals?\b|healthcare (?:stocks|sector)|diagnostics? (?:stocks|chains|firms)",
    "Automobiles": r"\bauto (?:stocks|sector|shares|sales|makers|majors|pack)\b|automakers?|carmakers?|two-?wheelers?|passenger vehicles?|\bevs?\b|electric vehicles?|nifty auto",
    "Auto Components": r"auto (?:ancillar|component)|auto parts|tyre (?:stocks|makers)|\btyres?\b",
    "Agricultural, Commercial & Construction Vehicles": r"\btractors?\b|commercial vehicles?|\bcvs\b",
    "Realty": r"\brealty\b|real estate|property (?:stocks|developers)|housing sales|developers? stocks",
    "Construction": r"\binfra(?:structure)? (?:stocks|sector|companies|spend)|\bepc\b|road (?:builders|projects)|construction (?:stocks|firms|companies)",
    "Cement & Cement Products": r"\bcement\b",
    "Power": r"\bpower (?:stocks|sector|utilities|demand|producers|companies)|electricity demand|renewables?|solar (?:stocks|power|energy|module)|wind energy|green energy",
    "Electrical Equipment": r"transformers?\b|power equipment|capital goods|switchgear|cables? and wires?|wires? and cables?",
    "Industrial Manufacturing": r"capital goods|engineering (?:stocks|firms)|machine tools",
    "Ferrous Metals": r"\bsteel\b|iron ore|metal (?:stocks|sector|shares|pack)|nifty metal",
    "Non - Ferrous Metals": r"\balumin(?:i)?um\b|\bcopper\b|\bzinc\b|metal (?:stocks|sector|shares|pack)|nifty metal",
    "Minerals & Mining": r"\bmining\b|\bminers\b|rare earths?|critical minerals",
    "Oil": r"crude oil|oil prices|\bbrent\b|upstream oil|oil explor",
    "Petroleum Products": r"oil marketing|\bomcs\b|refiner(?:s|ies|y)|fuel prices|petrol|diesel",
    "Gas": r"city gas|natural gas|\blng\b|\bcng\b|gas (?:stocks|distributors|prices)",
    "Consumable Fuels": r"\bcoal\b",
    "Chemicals & Petrochemicals": r"\bchemicals?\b|specialty chem|petrochem",
    "Fertilizers & Agrochemicals": r"fertili[sz]ers?|agrochem|\burea\b|crop protection|pesticides?",
    "Textiles & Apparels": r"\btextiles?\b|apparel|garment|\bcotton\b|\byarn\b",
    "Diversified FMCG": r"\bfmcg\b|consumer staples",
    "Food Products": r"\bfmcg\b|packaged food|\bsugar\b|edible oil|dairy",
    "Personal Products": r"\bfmcg\b|personal care|beauty (?:stocks|brands)",
    "Beverages": r"liquor|alcohol|breweries|\bbeer\b|spirits makers|beverage",
    "Cigarettes & Tobacco Products": r"tobacco|cigarettes?",
    "Consumer Durables": r"consumer durables?|white goods|air conditioners?|\bjewell?ery\b|jewellers|paint (?:stocks|makers)|\bpaints\b|electronics manufactur|\bems\b",
    "Retailing": r"\bretail(?:ers|ing)? (?:stocks|sector|chains)|quick commerce|e-?commerce|value retail",
    "Leisure Services": r"\bhotels?\b|hospitality|restaurants?|\bqsr\b|travel (?:stocks|demand)|tourism",
    "Transport Services": r"\bairlines?\b|aviation|logistics|shipping (?:stocks|rates|lines)|freight|railways? stocks|rail stocks",
    "Transport Infrastructure": r"\bports?\b|airports?|toll roads?",
    "Telecom - Services": r"\btelecom\b|telcos?|tariff hikes?|\b5g\b|spectrum",
    "Telecom - Equipment & Accessories": r"telecom (?:gear|equipment)|optical fib(?:er|re)",
    "Entertainment": r"multiplex|box office|\bott\b|gaming (?:stocks|firms|companies)|media and entertainment",
    "Media": r"broadcasters?|media (?:stocks|sector)",
    "Financial Technology (Fintech)": r"fintechs?|\bupi\b|payment (?:firms|companies|aggregators)",
    "IT - Hardware": r"semiconductors?|chip ?makers?|chip stocks|data cent(?:er|re)s?",
    "Paper, Forest & Jute Products": r"paper (?:stocks|makers|mills)|plywood",
    "Industrial Products": r"\bpipes?\b|bearings|castings|forgings",
    "Other Utilities": r"water (?:stocks|treatment|utilities)|waste management",
}
SECTOR_PATTERNS: dict[str, re.Pattern[str]] = {k: re.compile(v, re.I) for k, v in _RAW.items()}

# Headlines about other markets, or about one IPO, say nothing about an Indian sector.
_FOREIGN = re.compile(
    r"\bus (?:markets?|stocks)\b|wall street|\bnasdaq\b|s&p 500|dow jones|\bnikkei\b|hang seng|"
    r"\bchina(?:'s)?\b|\bjapan(?:'s)?\b|\beurope(?:an)?\b|"
    # IPO chatter is about one company, not its sector.
    r"\bipo\b|\bgmp\b|\blisting gain",
    re.I,
)


# A sector word alone is not enough ("Treebo targets 3,500 hotels" is a
# company story). The headline must also talk about the market, prices or policy.
_MARKET = re.compile(
    r"\bstocks?\b|\bshares\b|\bsector(?:s|al)?\b|\bindex\b|\bindices\b|\bnifty\b|\bsensex\b|"
    r"rall(?:y|ies|ied)|surg(?:e|es|ed|ing)|jump(?:s|ed)?\b|gain(?:s|ed)?\b|soar(?:s|ed)?\b|"
    r"climb(?:s|ed)?\b|\bshine|fall(?:s|ing)?\b|\bfell\b|slip(?:s|ped)?\b|skid(?:s|ded)?\b|"
    r"slump(?:s|ed)?\b|tumbl(?:e|es|ed)|plung(?:e|es|ed)|slide(?:s)?\b|"
    r"\bprices?\b|\bhike[sd]?\b|\bduty\b|\bduties\b|\btariffs?\b|\bgst\b|\bbudget\b|"
    r"\bpolicy\b|\bpli\b|\bsubsid|\bban(?:s|ned)?\b|\bdemand\b|\bsales\b|\boutlook\b|rate cut|rate hike",
    re.I,
)


def sectors_for(title: str | None) -> list[str]:
    """Sectors a headline is about; [] when none, when it is about a foreign
    market, or when it is not a market / price / policy story."""
    t = title or ""
    if not t or _FOREIGN.search(t) or not _MARKET.search(t):
        return []
    return [sector for sector, pattern in SECTOR_PATTERNS.items() if pattern.search(t)]
