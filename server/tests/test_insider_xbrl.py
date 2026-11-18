from datetime import date, datetime

from app.infrastructure.nse.insider_trading import IST, InsiderFiling, parse_insider_xbrl

XML = """<?xml version="1.0"?>
<xbrli:xbrl xmlns:xbrli="http://www.xbrl.org/2003/instance" xmlns:in="http://example/in">
  <in:Symbol contextRef="MainI">INDOCO</in:Symbol>
  <in:NameOfThePerson contextRef="Disclosure1">Suresh G Kare</in:NameOfThePerson>
  <in:CategoryOfPerson contextRef="Disclosure1">Promoter and Director</in:CategoryOfPerson>
  <in:TypeOfInstrument contextRef="Disclosure1">Equity</in:TypeOfInstrument>
  <in:SecuritiesAcquiredOrDisposedTransactionType contextRef="Disclosure1">Buy</in:SecuritiesAcquiredOrDisposedTransactionType>
  <in:ModeOfAcquisitionOrDisposal contextRef="Disclosure1">Market Purchase</in:ModeOfAcquisitionOrDisposal>
  <in:SecuritiesAcquiredOrDisposedNumberOfSecurity contextRef="Disclosure1">11060</in:SecuritiesAcquiredOrDisposedNumberOfSecurity>
  <in:SecuritiesAcquiredOrDisposedValueOfSecurity contextRef="Disclosure1">2488500</in:SecuritiesAcquiredOrDisposedValueOfSecurity>
  <in:SecuritiesHeldPriorToAcquisitionOrDisposalPercentageOfShareholding contextRef="Disclosure1">0.0142</in:SecuritiesHeldPriorToAcquisitionOrDisposalPercentageOfShareholding>
  <in:SecuritiesHeldPostAcquistionOrDisposalPercentageOfShareholding contextRef="Disclosure1">0.0144</in:SecuritiesHeldPostAcquistionOrDisposalPercentageOfShareholding>
  <in:DateOfIntimationToCompany contextRef="Disclosure1">2026-11-18</in:DateOfIntimationToCompany>
  <in:NameOfThePerson contextRef="Disclosure2">Aruna Suresh Kare</in:NameOfThePerson>
  <in:SecuritiesAcquiredOrDisposedTransactionType contextRef="Disclosure2">Buy</in:SecuritiesAcquiredOrDisposedTransactionType>
</xbrli:xbrl>"""

FILING = InsiderFiling("4446", None, "INDOCO", "https://x/f.xml", datetime(2026, 11, 18, 12, 42, tzinfo=IST))


def test_one_trade_per_person():
    trades = parse_insider_xbrl(XML, FILING)
    assert [t.disclosure_id for t in trades] == ["g4446-1", "g4446-2"]
    t = trades[0]
    assert (t.symbol, t.acquirer_name, t.transaction_type, t.acq_mode) == (
        "INDOCO", "Suresh G Kare", "Buy", "Market Purchase"
    )
    assert (t.security_quantity, t.security_value) == (11060.0, 2488500.0)
    # Fractions in the file become percent.
    assert (t.before_shares_pct, t.after_shares_pct) == (1.42, 1.44)
    assert t.intimation_date == date(2026, 11, 18)
    # No intimation date in the file: the broadcast date stands in.
    assert trades[1].intimation_date == date(2026, 11, 18)
