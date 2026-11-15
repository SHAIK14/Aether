"""News feed parsing and headline-to-stock matching. No network."""

from app.application.services.news import Matcher, core_name, parse_feed

FEED = """<?xml version="1.0"?><rss><channel>
<item><title><![CDATA[RHI Magnesita Q2 net profit jumps 62 pc]]></title>
<link>https://example.com/a</link><pubDate>Sat, 14 Nov 2026 16:39:54 +0530</pubDate></item>
<item><title>No link here</title><pubDate>Sat, 14 Nov 2026 16:39:54 +0530</pubDate></item>
<item><title>Bad date</title><link>https://example.com/b</link><pubDate>whenever</pubDate></item>
</channel></rss>"""

SYMBOLS = [
    (1, "RHIM", "RHI Magnesita India Limited"),
    (2, "RELIANCE", "Reliance Industries Limited"),
    (3, "RPOWER", "Reliance Power Limited"),
    (4, "INFY", "Infosys Limited"),
    (5, "TCS", "Tata Consultancy Services Limited"),
    (6, "BSE", "BSE Limited"),
    (7, "YESBANK", "Yes Bank Limited"),
]


def test_parse_keeps_only_items_with_title_link_and_date():
    items = parse_feed("et_stocks", FEED)
    assert len(items) == 1 and items[0].title.startswith("RHI Magnesita") and len(items[0].id) == 32
    assert parse_feed("x", "not xml") == []


def test_core_name_strips_company_suffixes():
    assert core_name("Century Plyboards (India) Limited") == "Century Plyboards"
    assert core_name("RHI Magnesita India Limited") == "RHI Magnesita"


def test_matching_by_name_ticker_and_ambiguity():
    m = Matcher(SYMBOLS)
    assert m.match("RHI Magnesita Q2 net profit jumps 62 pc") == [1]
    assert m.match("Yes Bank moves SC seeking review") == [7]
    assert m.match("Infosys wins large deal") == [4]  # one distinctive word
    assert m.match("TCS to hire 40,000 freshers") == [5]  # exact ticker in capitals
    # "Reliance" alone is shared by two companies, so it links to neither.
    assert m.match("Reliance shares slip") == []
    assert m.match("Reliance Power wins solar order") == [3]
    # BSE the exchange must not tag BSE the stock.
    assert m.match("Sensex falls 300 points on BSE") == []
