from app.application.services.catalyst_quality import (
    is_cancelled,
    is_official_order,
    order_note,
    order_size,
    order_value_cr,
    results_growth,
    results_note,
)
from app.application.services.catalysts import tag_announcement


def test_order_value_common_forms():
    assert order_value_cr("declared as L1 in order valued at Rs. 97.31 Crore.") == 97.31
    assert order_value_cr("LOA from Northern Railway for Contract Worth &#8377;29.13 Crore") == 29.13
    assert order_value_cr("orders/contracts from HUXXE amounting INR 18 cr.") == 18.0
    assert order_value_cr("bags additional orders worth ₹619 crore since November 6") == 619.0
    assert order_value_cr("order of Rs 8,415 cr") == 8415.0
    assert order_value_cr("work order of Rs. 250 lakhs") == 2.5
    assert order_value_cr("contract worth Rs 1,200 million") == 120.0
    assert order_value_cr("order worth 45.5 crores received") == 45.5
    assert order_value_cr("order of Rs. 45,00,00,000/- received") == 45.0


def test_order_value_refuses_to_guess():
    assert order_value_cr("Bagging/Receiving of orders/contracts") is None
    assert order_value_cr("order worth USD 12 million") is None
    assert order_value_cr("300 MW Wind Power Project") is None
    assert order_value_cr(None) is None


def test_order_value_real_letters():
    assert order_value_cr("received a letter of acceptance for ₹ 325.26 Crore (including GST)") == 325.26
    assert order_value_cr("LOA for amount of ~₹670.43 Crore (Rupees Six Hundred Seventy") == 670.43
    assert order_value_cr("with Approximate INR ₹ 15.50 crores revenue") == 15.5
    # A filing typed "386,87" for 386.87; "8,415" and "1,23,456" stay whole numbers.
    assert order_value_cr("equivalent to ~ INR 386,87 Crores (excluding taxes)") == 386.87
    assert order_value_cr("order of Rs 1,23,456 crore") == 123456.0
    # Several figures: the one beside "order" wins over the share-capital line.
    letter = "paid-up capital of Rs. 10 crore. " + "x" * 90 + " has awarded an order of Rs. 48.60 crores for supply"
    assert order_value_cr(letter) == 48.6


def test_official_orders():
    assert is_official_order("Rectification Order received from the Income Tax Department")
    assert is_official_order("Receipt of an Order-in-Appeal from the Commissioner of CGST and CEX")
    assert is_official_order("NCLT order approving the scheme")
    assert is_official_order("Disclosure of order passed by Securities and Exchange Board of India")
    assert not is_official_order("Receives Letter of Acceptance from Northern Railway")
    assert not is_official_order("letter of acceptance for ₹ 325.26 Crore (including GST)")
    assert is_cancelled("₹2,400 crore Saudi order cancelled")


def test_tax_order_is_tagged_legal_not_order():
    body = "Receipt of an Order-in-Appeal received from the Commissioner of CGST"
    assert tag_announcement("Updates", body) == "legal"
    assert tag_announcement("Updates", "Company has received a work order from NHAI") == "order"
    # NSE's own order category wins unless the text is plainly a tax/court order.
    assert tag_announcement("Bagging/Receiving of orders/contracts", "from Airport Authority") == "order"


def test_order_size_buckets():
    assert order_size(619, 23_800) == {"pct": 2.6, "size": "medium"}
    assert order_size(500, 1_000)["size"] == "large"
    assert order_size(5, 1_000)["size"] == "small"
    assert order_size(None, 1_000) is None
    assert order_size(100, None) is None
    assert order_note(619, 23_800) == "₹619 Cr · 2.6% of yearly sales (medium)"
    assert order_note(2.5, None) == "₹2.5 Cr"


def test_results_growth():
    g = results_growth(119, 100, 54, 50)
    assert g == {"sales_yoy": 19.0, "pat_yoy": 8.0, "turned": None}
    assert results_note(g) == "Sales +19%, profit +8% vs last year"
    assert results_note(results_growth(100, 100, 5, -3)) == "Sales +0%, turned profitable vs last year"
    assert results_growth(100, 90, -5, 4)["turned"] == "loss"
    assert results_growth(None, None, None, None) is None
