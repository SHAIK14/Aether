from app.application.services.news_sectors import sectors_for


def test_sector_headlines():
    assert "Aerospace & Defense" in sectors_for("Defence stocks rally after Budget raises capital outlay")
    got = sectors_for("Sensex, Nifty gain over 0.5% as banks, FMCG shine; broader market slips")
    assert "Banks" in got and "Diversified FMCG" in got
    assert sectors_for("Cement prices hiked by Rs 10 a bag across south India") == ["Cement & Cement Products"]
    assert "Automobiles" in sectors_for("Auto stocks in focus as festive sales jump 18%")


def test_no_sector_or_foreign():
    assert sectors_for("Sebi forms panel to simplify capital-raising rules") == []
    assert sectors_for("US markets open lower as Nvidia faces fresh pressure; chip stocks slide") == []
    assert sectors_for("Warren Buffett donates more Berkshire shares") == []
    assert sectors_for(None) == []
    # A sector word without a market, price or policy angle is a company story.
    assert sectors_for("Following Accor split, Treebo targets 3,500-4,000 hotels in five years") == []
    assert sectors_for("Jio vs Airtel vs Vi - which telecom operator had the fewest spam calls") == []
    # One bank is a company story, not a sector story.
    assert "Banks" not in sectors_for("Yes Bank moves SC seeking review of order")
