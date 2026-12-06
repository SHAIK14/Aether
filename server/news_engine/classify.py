"""Rules classifier (docs/NEWS_ENGINE.md §8 step 5). In this order:

1. Structured data rows carry their type (insider trades, deals, ...).
2. The exchange's own category (NSE `desc`, BSE category / sub-category).
3. Text rules on the subject and body, first match wins.
4. Guards: a tax, court or regulator "order" is legal, not an order win;
   a cancelled order is a cancellation; a rating's direction comes from its words.
5. Otherwise "other" (filings) or "news" (headlines).

Every decision returns the rule that fired, so it can be reviewed. No AI here;
an AI fallback for items the rules can't place plugs in later (AI_AGENTS.md §8).
"""

from __future__ import annotations

import re

from news_engine.model import Item
from news_engine.text import is_cancelled, is_official_order

# NSE `desc` (lower-cased) -> type. "@" means the text decides between candidates.
NSE_CATEGORY: dict[str, str] = {
    "bagging/receiving of orders/contracts": "order_win",
    "awarding of order(s)/contract(s)": "order_win",
    "rescission/termination(s)": "order_cancel",
    "capacity addition": "capacity",
    "commencement of commercial production/operations": "capacity",
    "acquisition": "acquisition",
    "sale or disposal": "divestment",
    "diversification/disinvestment": "divestment",
    "amalgamation/merger": "merger",
    "scheme of arrangement": "merger",
    "demerger": "merger",
    "open offer": "open_offer",
    "public announcement-open offer": "open_offer",
    "delisting": "open_offer",
    "integrated filing- financial": "results",
    "financial result updates": "results",
    "financial results": "results",
    "clarification - financial results": "results_clarification",
    "reasons for delayed/non-submission of financial results": "results_delay",
    "credit rating": "@rating",
    "credit rating- revision": "@rating",
    "credit rating- new": "@rating",
    "credit rating- others": "@rating",
    "raising of funds": "fund_raise",
    "qualified institutional placement": "fund_raise",
    "preferential issue": "fund_raise",
    "rights issue": "fund_raise",
    "issue of securities": "fund_raise",
    "allotment of securities": "@allotment",
    "buyback": "buyback",
    "post buyback public announcement": "buyback",
    "bonus": "bonus_split",
    "stock split": "bonus_split",
    "sub-division/stock split": "bonus_split",
    "dividend": "dividend",
    "record date": "@record",
    "disclosure under sebi takeover regulations": "@stake",
    "change in management": "@people",
    "appointment": "@people",
    "change in director(s)": "@people",
    "cessation": "@people",
    "resignation of director/kmp/smp": "@people",
    "resignation": "@people",
    "retirement": "@people",
    "demise": "@people",
    "change in company secretary/compliance officer": "kmp_change",
    "resignation of statutory auditor": "auditor_resign",
    "change in auditors": "kmp_change",
    "pendency of litigation(s)/dispute(s) or the outcome impacting the company": "litigation",
    "action(s) taken or orders passed": "@legal",
    "action(s) initiated or orders passed": "@legal",
    "corporate insolvency resolution process": "insolvency",
    "spurt in volume": "spurt_clarification",
    "price movement": "spurt_clarification",
    "news verification": "spurt_clarification",
    "rumour verification - regulation 30(11)": "spurt_clarification",
    "analysts/institutional investor meet/con. call updates": "@meet",
    "investor presentation": "presentation",
    "monthly business updates": "business_update",
    "product launch": "launch",
    "granting/withdrawal/surrender/cancellation/suspension of key licenses/ regulatory approvals": "@licence",
    "disruption of operations": "disruption",
    "strikes/lockouts/disturbances": "disruption",
    "closure of operations": "disruption",
    "arrangements for strategic, technical, manufacturing, or marketing tie up": "partnership",
    "initiation of forensic audit": "forensic_audit",
    "suspension of trading": "surveillance",
    "board meeting intimation": "@board",
    "outcome of board meeting": "@outcome",
    "agreements": "@text",
    "press release": "@text",
    "press release (revised)": "@text",
    "general updates": "@text",
    "updates": "@text",
    "disclosure of material issue": "@text",
    "others": "@text",
}
ROUTINE = {
    "shareholders meeting", "copy of newspaper publication", "trading window", "esop/esos/esps",
    "certificate under sebi (depositories and participants) regulations, 2018", "issue of duplicate share certificate",
    "address change", "name change", "name and symbol change", "amendment to aoa/moa", "increase in authorised capital",
    "committee meeting updates", "monitoring agency report", "statement of deviation(s) or variation(s) under reg. 32",
    "trading plan under pit", "extension of annual general meeting", "corrigendum", "forfeiture", "conversion",
    "options to purchase securities", "related party transactions", "integrated filing- governance", "amendment(s)",
    "giving guarantees/indemnity/ becoming a surety for third party", "loss of share certificates",
    "compliances-reg. 74 (5) of sebi (dp) regulations, 2018", "notice of shareholders meetings",
    "annual report", "book closure", "change in registrar and share transfer agent", "agm/egm", "postal ballot",
}

# BSE sub-category / category (lower-cased) -> type. BSE's headline text is used for "@".
BSE_CATEGORY: dict[str, str] = {
    "award of order / receipt of order": "order_win",
    "bagging/receiving of orders/contracts": "order_win",
    "financial results": "results",
    "integrated filing (financial)": "results",
    "result": "results",
    "credit rating": "@rating",
    "acquisition": "acquisition",
    "amalgamation / merger / demerger": "merger",
    "change in management": "@people",
    "change in directorate": "@people",
    "resignation of director": "@people",
    "resignation of chief financial officer (cfo)": "top_mgmt_change",
    "resignation of statutory auditors": "auditor_resign",
    "investor presentation": "presentation",
    "earnings call transcript": "concall",
    "analyst / investor meet": "@meet",
    "investor meet": "@meet",
    "board meeting": "@board",
    "outcome of board meeting": "@outcome",
    "press release / media release": "@text",
    "general": "@text",
    "company update": "@text",
    "others": "@text",
    "insider trading / sast": "@stake",
    "agm/egm": "routine",
    "newspaper publication": "routine",
    "trading window": "routine",
    "esop/esos/esps": "routine",
    "allotment of securities": "@allotment",
    "dividend": "dividend",
    "bonus": "bonus_split",
    "buy back": "buyback",
    "corp. action": "@text",
    "new listing": "routine",
    "insolvency and bankruptcy": "insolvency",
}

R = lambda p: re.compile(p, re.I)  # noqa: E731

# Text rules, first match wins. Each: (type, rule name, pattern, direction or None).
TEXT_RULES: tuple[tuple[str, str, re.Pattern[str], int | None], ...] = (
    ("default", "default", R(r"\bdefault(?:ed)? (?:in|on) (?:payment|repayment)|delay in (?:payment|servicing) of (?:interest|principal)|non-payment of interest"), None),
    ("fda_observation", "fda_obs", R(r"(?:usfda|u\.s\. fda|\bfda\b).{0,120}(?:form ?483|\b\d+ observations?|warning letter|import alert|oai\b|official action indicated)|(?:form ?483|warning letter|import alert).{0,80}(?:usfda|fda)"), None),
    ("approval", "fda_clean", R(r"establishment inspection report|\bEIR\b|zero (?:483 )?observations|\bnil observations|no observations|voluntary action indicated|\bVAI\b"), None),
    ("results", "results", R(r"press release on (?:the )?(?:financial )?results|\bfinancial results\b|financial results? (?:for|of) the (?:quarter|period|half|year)|\b(?:un)?audited (?:standalone |consolidated )?financial results|\bQ[1-4] ?FY ?\d{2,4} (?:results|earnings)|quarterly results|results? for (?:the )?(?:quarter|q[1-4])"), None),
    ("auditor_qualification", "qualified", R(r"qualified (?:audit )?opinion|audit qualification|modified opinion|emphasis of matter"), None),
    ("order_cancel", "order_cancel", R(r"(?:cancel\w*|terminat\w*|withdraw\w*|foreclos\w*|short[- ]?clos\w*).{0,60}\b(?:order|contract|loa|work)\b"), None),
    ("order_win", "order", R(r"\border(?:s)?\b.{0,80}\b(?:receiv|secur|bag|win|won|award|bags|clinch)|\b(?:receiv|secur|bag|win|won|award|bags|clinch)\w*\b.{0,80}\b(?:orders?|contracts?|work order|loa)\b|\b(?:inks?|signs?|signed|awards?|awarded|concludes?|concluded)\b.{0,40}\b(?:contract|order)s? (?:with|to|for)\b|letter of (?:award|intent|acceptance)|\bLOA\b|\bLOI\b|work order|purchase order|\bL-?1 bidder|lowest bidder|contract (?:award|win|worth|value)"), None),
    ("stake_change", "investor_stake", R(r"(?:mutual fund|\bMF\b|insurance|investor|\bfund\b|\bLIC\b).{0,80}acquir\w* (?:an )?(?:aggregate )?(?:holding|shareholding|stake)|approval .{0,60}(?:to|for) .{0,60}acquir\w* (?:aggregate )?(?:holding|shareholding) of up to"), None),
    ("acquisition", "acquire", R(r"\bacqui(?:re|res|red|ring|sition)\b|to buy (?:a )?(?:\d+(?:\.\d+)?% )?stake|takeover of"), None),
    ("divestment", "divest", R(r"\bdivest|sale of (?:its )?(?:stake|business|division|undertaking|unit|subsidiary)|to sell (?:its )?(?:stake|business|unit)|slump sale|strategic sale|stake sale|sale of [^.]{0,40}(?:stake|shareholding|equity shares) (?:in|of) (?:its )?(?:wholly[- ]owned )?(?:subsidiary|associate|joint venture)"), None),
    ("merger", "merger", R(r"\bmerger\b|amalgamation|\bdemerg"), None),
    ("open_offer", "open_offer", R(r"open offer|delisting"), None),
    ("fund_raise", "fund_raise", R(r"\bQIP\b|qualified institution(?:al)? placement|preferential (?:issue|allotment)|rights issue|fund[- ]?rais|raise (?:up to )?(?:rs\.?|inr|₹)|\bwarrants?\b|\bNCDs?\b|non-convertible debentures|commercial paper"), None),
    ("buyback", "buyback", R(r"buy-?back"), None),
    ("bonus_split", "bonus_split", R(r"\bbonus (?:issue|shares|equity)|stock split|sub-?division of (?:equity )?shares|split of (?:equity )?shares"), None),
    ("dividend", "dividend", R(r"\b(?:interim|final|special) dividend|\bdividend of\b|declared? (?:a )?dividend"), None),
    ("pledge_release", "pledge_release", R(r"(?:release|revocation|revok\w+|invocation)\b.{0,40}(?:pledge|encumbrance)|(?:pledge|encumbrance).{0,40}(?:release|revoked|revocation)"), None),
    ("pledge_create", "pledge_create", R(r"creation of (?:pledge|encumbrance)|pledged? (?:\d|shares)|encumbrance"), None),
    ("stake_change", "sast", R(r"\bSAST\b|substantial acquisition of shares|regulation 29\(|regulation 31\("), None),
    ("rating_action", "rating", R(r"credit rating|\brating (?:upgrade|downgrade|reaffirm|revis|assign|watch)|\b(?:crisil|icra|care ratings|care edge|india ratings|brickwork|acuite|infomerics|moody|fitch|s&p)\b.{0,60}\brat"), None),
    ("capacity", "capacity", R(r"commission(?:ed|ing) of|commercial (?:production|operations)|capacity (?:expansion|addition|enhancement|increase)|new (?:plant|facility|unit|line) (?:at|in|for)|(?:starts?|started|begins?|began) (?:commercial )?production|\bopening of\b"), None),
    ("capex", "capex", R(r"\bcapex\b|capital expenditure|greenfield|brownfield|(?:rs\.?|inr|₹)\s*[\d,.]+\s*(?:crores?|cr)\b.{0,30}\b(?:expansion|investment plan)|\bexpansion plan|(?:approv\w+|invest\w*) .{0,40}(?:new|expansion) (?:plant|facility|project)"), None),
    ("approval", "approval", R(r"\busfda\b.{0,40}(?:approv|nod|clearance|tentative)|\bANDA\b|\bDCGI\b|\bCDSCO\b|regulatory approval|\b(?:receives?|received|gets?|got|secures?) (?:the )?(?:approval|nod|licen[cs]e|clearance|accreditation|certification|empanelment)|patent (?:granted|grant)|grant of patent"), None),
    ("licence_loss", "licence_loss", R(r"(?:suspen\w+|cancell?\w+|revok\w+|withdraw\w+) .{0,40}(?:licen[cs]e|registration|approval)"), None),
    ("launch", "launch", R(r"\blaunch(?:es|ed|ing)?\b|\bunveil|introduc(?:es|ed) (?:a )?new|\bforays? into|enters? (?:the )?.{0,30}market"), None),
    ("partnership", "partnership", R(r"\bMoU\b|memorandum of understanding|\bpartner(?:ship|s with|ed with)|joint venture|\bJV\b|collaborat|tie-?up|strategic alliance|teaming agreement|definitive agreement|sign(?:s|ed|ing)? (?:an? )?(?:[\w-]+ ){0,3}agreement|licen[cs]e agreement|franchise agreement"), None),
    ("disruption", "disruption", R(r"\bfire (?:at|in|incident|broke)|\bexplosion|\bblast\b|(?:workers?|labou?r|unions?|employees?|staff)\W+(?:\w+\W+){0,3}(?:on )?strike\b|\bon strike\b|\bstrike (?:at|in) (?:its|the|our) (?:plant|factory|unit|facility|mine)|lock-?out|shut ?down|suspension of (?:operations|production)|\bflood|cyber (?:attack|security incident)|ransomware"), None),
    ("guidance", "guidance", R(r"\bguidance\b|\bguides\b|(?:targets?|aims?|sets sights on|eyes) .{0,50}(?:₹|rs\.? ?\d|inr ?\d|\d+(?:\.\d+)?\s*%|\d[\d,.]*\s*(?:crores?|cr\b|bn\b|billion))|revenue target of|outlook for fy"), None),
    ("business_update", "business_update", R(r"business update|monthly (?:sales|business|production)|(?:sales|production|deliveries|despatch(?:es)?|volumes?) (?:for|in) (?:the month of )?(?:january|february|march|april|may|june|july|august|september|october|november|december)|\bAUM\b|operational update|provisional (?:business|figures)"), None),
    ("concall", "concall", R(r"\btranscript\b|earnings (?:conference )?call|(?:audio|video) recording|conference call (?:held|recording)"), None),
    ("presentation", "presentation", R(r"investor presentation|earnings presentation|corporate presentation"), None),
    ("analyst_meet", "analyst_meet", R(r"analyst(?:s)?(?:/| or | and )?(?:institutional )?(?:investor)?s? meet|investor (?:meet|conference|call|interaction)|one[- ]on[- ]one|one[- ]to[- ]one|schedule of (?:analyst|investor|meet)|non-deal roadshow|\bNDR\b"), None),
    ("index_change", "index", R(r"(?:inclusion|included|exclusion|excluded|added|removed|deleted|entry|exit) (?:in|into|from|to) (?:the )?(?:nifty|sensex|msci|ftse|bse \d+|s&p bse)|(?:nifty|sensex|msci|ftse).{0,30}(?:rejig|rebalanc|reshuffle|inclusion|exclusion)"), None),
    ("fno_inclusion", "fno_inclusion", R(r"(?:added|inclusion|included|entry) (?:in|into|to) (?:the )?(?:f&o|futures (?:and|&) options|derivatives) segment"), None),
    ("sebi_order", "sebi", R(r"\bSEBI\b.{0,60}(?:order|penalt|bans?|barr|impos|show cause|settlement)|adjudication order"), None),
    ("penalty", "penalty", R(r"tax demand|demand (?:order|notice)|\bpenalt|fine (?:imposed|levied|of)|\bfined\b|show cause|income[- ]tax (?:order|demand|department)|\bgst\b.{0,40}(?:order|demand|notice)|customs.{0,30}(?:order|demand)|assessment order|rectification order"), None),
    ("court_order", "court", R(r"\b(?:supreme|high) court\b|\btribunal\b|\bNCLT\b|\bNCLAT\b|arbitral (?:award|tribunal)|arbitration award|\bverdict\b"), None),
    ("insolvency", "cirp", R(r"insolvency|\bCIRP\b|committee of creditors|resolution professional|liquidation"), None),
    ("top_mgmt_change", "top_mgmt", R(r"(?:appoint\w*|resign\w*|cessation|step(?:s|ped)? down|elevat\w*|re-?designat\w*).{0,80}(?:\bCEO\b|\bCFO\b|\bMD\b|managing director|chief executive|chief financial|whole[- ]time director|executive chairman|\bchairman\b)|(?:\bCEO\b|\bCFO\b|\bMD\b|managing director|chief executive|chief financial).{0,60}(?:appoint|resign|cessation|steps? down|quits)"), None),
    ("director_change", "director", R(r"(?:appoint|resign|cessation|re-?appoint)\w*.{0,60}\bdirector\b|\bdirector\b.{0,40}(?:appoint|resign|cessation)"), None),
    ("kmp_change", "kmp", R(r"company secretary|compliance officer|key managerial|\bKMP\b|senior management|\bSMP\b"), None),
)

ROUTINE_TEXT = R(r"newspaper (?:publication|advertisement)|\besop\b|\besos\b|stock option scheme|corporate identification number|\bCIN\b|registrar (?:and|&) (?:share )?transfer agent|\bRTA\b|duplicate share|loss of share certificate|trading window|postal ballot|e-?voting|book closure|regulation 74\s*\(5\)|set to list|listing (?:of|and) trading approval|change (?:in|of) (?:registered|corporate) office|scrutini[sz]er|voting results|annual general meeting|\bAGM\b|\bEGM\b|compliance certificate|investor complaints|structured digital database|loss of share|tds on (?:interim |final )?dividend")
_RATING_UP = R(r"\bupgrad|revised (?:upward|from .{1,30} to .{0,20}(?:positive))|outlook (?:revised|changed) to positive|positive implications|rating (?:was )?improved")
_RATING_DOWN = R(r"\bdowngrad|negative implications|outlook (?:revised|changed) to negative|placed (?:on|under) (?:rating )?watch with negative|\bsuspend(?:ed)? (?:the )?rating|issuer not cooperating|\bINC\b|non-cooperation")
_PROMOTER = R(r"\bpromoters?\b")
_TOP = R(r"\bCEO\b|\bCFO\b|\bMD\b|managing director|chief executive|chief financial|whole[- ]time director|executive chairman|\bchairman\b|joint managing")
_KMP = R(r"company secretary|compliance officer|key managerial|\bKMP\b|senior management|\bSMP\b")
_RESIGN = R(r"resign|cessation|steps? down|demise|retire")
_RESULTS_WORDS = R(r"financial results?|\bresults? for|quarter (?:and|ended)|un-?audited|audited financial")
_OUTCOME_KEEP = ("results", "fund_raise", "buyback", "bonus_split", "dividend", "acquisition", "divestment", "merger", "capex", "order_win", "open_offer", "partnership")
_ESOP = R(r"\besop|\besos|\besps|stock option|employee stock|\bRSU|restricted stock unit|employees? (?:stock|share)")
_FAVOUR = R(r"in (?:its|our|the company's) favou?r|in favou?r of the company|allowed (?:the|our) appeal|quash|set aside the (?:demand|order)|dismissed the (?:petition|appeal) (?:filed )?against")
_AGAINST = R(r"against the company|dismissed (?:the|our) appeal|upheld the (?:demand|penalty|order)|directed the company to pay")
_ANALYST_SCHEDULE = R(r"schedule|intimation of (?:analyst|investor|meet)|upcoming|will (?:be )?(?:meet|participat)|to be held|proposed")
_NEWS_ROUTINE = R(r"\bstocks? to (?:buy|watch)|\btop (?:gainers|losers)|\bsensex\b.{0,40}\bnifty\b|market (?:live|today|wrap|close)|\bpenny stocks?|\bmultibagger|technical (?:picks|view)|\bbuy or sell\b|\btarget price\b")


def _text_rule(text: str) -> tuple[str, str] | None:
    for code, name, pattern, _ in TEXT_RULES:
        if pattern.search(text):
            return code, f"text:{name}"
    return None


def _rating(text: str) -> tuple[str, str]:
    if _RATING_DOWN.search(text):
        return "rating_down", "rating:down"
    if _RATING_UP.search(text):
        return "rating_up", "rating:up"
    return "rating_action", "rating:other"


def _people(text: str) -> tuple[str, str]:
    if _TOP.search(text):
        return "top_mgmt_change", "people:top"
    if _KMP.search(text):
        return "kmp_change", "people:kmp"
    return "director_change", "people:director"


def _legal(text: str) -> tuple[str, str]:
    if re.search(r"\bSEBI\b", text) and not re.search(r"listing obligations|LODR|regulation 30", text, re.I):
        return "sebi_order", "legal:sebi"
    if re.search(r"\b(?:supreme|high) court\b|\btribunal\b|\bNCLT\b|\bNCLAT\b|arbitra", text, re.I):
        return "court_order", "legal:court"
    return "penalty", "legal:penalty"


def _decide(kind: str, text: str, title: str) -> tuple[str, str]:
    """Resolve an "@" category with the item's text."""
    if kind == "@rating":
        return _rating(text)
    if kind == "@people":
        return _people(text)
    if kind == "@legal":
        return _legal(text)
    if kind == "@licence":
        return ("licence_loss", "licence:lost") if re.search(r"withdraw|surrender|cancel|suspen|revok", text, re.I) and not re.search(r"\bgrant", text, re.I) else ("approval", "licence:granted")
    if kind == "@allotment":
        if _ESOP.search(text):
            return "routine", "allotment:esop"
        return "fund_raise", "allotment:raise"
    if kind == "@record":
        return ("dividend", "record:dividend") if re.search(r"dividend", text, re.I) else ("routine", "record:other")
    if kind == "@stake":
        if re.search(r"open offer", text, re.I):
            return "open_offer", "stake:open_offer"
        if re.search(r"pledge|encumbrance", text, re.I):
            return ("pledge_release", "stake:release") if re.search(r"release|revoc|revok", text, re.I) else ("pledge_create", "stake:pledge")
        return "stake_change", "stake:sast"
    if kind == "@meet":
        if re.search(r"transcript|audio|video|recording", text, re.I):
            return "concall", "meet:concall"
        if re.search(r"presentation", text, re.I):
            return "presentation", "meet:presentation"
        return "analyst_meet", "meet:schedule" if _ANALYST_SCHEDULE.search(text) else "meet:other"
    if kind == "@board":
        return ("results_date", "board:results") if _RESULTS_WORDS.search(text) else ("board_meeting", "board:other")
    if kind == "@outcome":
        hit = _text_rule(text)
        if hit and hit[0] in _OUTCOME_KEEP:
            return hit[0], "outcome:" + hit[1]
        return ("results", "outcome:results") if _RESULTS_WORDS.search(text) else ("board_meeting", "outcome:other")
    # "@text": generic category, the words decide
    if ROUTINE_TEXT.search(text):
        return "routine", "text:routine"
    hit = _text_rule(text)
    return hit if hit else ("other", "text:none")


def _guards(code: str, rule: str, text: str) -> tuple[str, str]:
    if code == "order_win":
        if is_official_order(text):
            legal, _ = _legal(text)
            return legal, rule + "+guard:official"
        if is_cancelled(text):
            return "order_cancel", rule + "+guard:cancelled"
    if code in ("rating_action", "rating_up", "rating_down") and rule.startswith("text:"):
        return _rating(text)
    if code == "promoter_buy" or code == "promoter_sell":
        return code, rule
    return code, rule


def direction_for(code: str, text: str, default: int) -> int:
    """Direction refinements from the words (court outcome, resignations)."""
    if code == "court_order" or code == "litigation":
        if _FAVOUR.search(text):
            return 1
        if _AGAINST.search(text):
            return -1
        return 0
    if code == "top_mgmt_change":
        return -1 if _RESIGN.search(text) else 0
    return default


class RulesClassifier:
    """The default Classifier plug."""

    def classify(self, item: Item) -> tuple[str, str, int | None]:
        if item.data.get("type"):
            return item.data["type"], "data", item.data.get("direction")
        text = item.text
        cat = (item.category or "").strip().lower()
        if item.family in ("nse", "bse") and item.kind == "filing":
            table = NSE_CATEGORY if item.family == "nse" else BSE_CATEGORY
            if cat in ROUTINE:
                return "routine", f"{item.family}:routine", None
            kind = table.get(cat)
            if kind is None and item.family == "bse":
                sub = (item.data.get("subcategory") or "").strip().lower()
                kind = BSE_CATEGORY.get(sub)
            if kind is None:
                hit = _text_rule(text)
                code, rule = hit if hit else ("other", f"{item.family}:unknown")
            elif kind.startswith("@"):
                code, rule = _decide(kind, text, item.title)
                rule = f"{item.family}:{kind[1:]}>" + rule
            else:
                code, rule = kind, f"{item.family}:category"
            code, rule = _guards(code, rule, text)
            return code, rule, None
        # News, government and other free text.
        if item.kind == "news" and _NEWS_ROUTINE.search(item.title):
            return "news", "news:roundup", None
        hit = _text_rule(text)
        if hit is None:
            if item.family == "gov":
                return "policy", "gov:other", None
            if item.family == "sebi":
                return "sebi_order", "sebi:order", None
            if not item.entities and item.sectors:
                return "sector_news", "news:sector", None
            return "news", "news:none", None
        code, rule = _guards(*hit, text)
        if item.family == "sebi" and code not in ("sebi_order",):
            code, rule = "sebi_order", "sebi:order"
        return code, rule, None
