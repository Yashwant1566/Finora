from app.agent.formatting import plain_text_answer


def test_display_math_is_converted_to_plain_text() -> None:
    answer = (
        "Calculated Closing Balance:\n"
        "$$\\text{Opening Balance} + \\text{Net Change} = "
        "2,273.90 + 2,891.27 = \\mathbf{₹5,165.17}$$\n"
        "Everything matches."
    )

    cleaned = plain_text_answer(answer)

    assert cleaned == (
        "Calculated Closing Balance:\n"
        "Opening Balance + Net Change = 2,273.90 + 2,891.27 = ₹5,165.17\n"
        "Everything matches."
    )
    assert "$" not in cleaned
    assert "\\" not in cleaned
    assert "{" not in cleaned
    assert "}" not in cleaned


def test_inline_and_bracket_math_delimiters_are_removed() -> None:
    answer = "Net change: \\(3,13,336.50 - 3,10,445.23 = 2,891.27\\) and \\[₹5,165.17\\]."

    assert plain_text_answer(answer) == (
        "Net change: 3,13,336.50 - 3,10,445.23 = 2,891.27 and ₹5,165.17."
    )


def test_fractions_are_rewritten_as_division() -> None:
    answer = "Savings rate: $$\\frac{38,870}{56,790} \\times 100 = 68.45\\%$$"

    assert plain_text_answer(answer) == ("Savings rate: (38,870) / (56,790) × 100 = 68.45%")


def test_plain_markdown_is_left_unchanged() -> None:
    answer = (
        "### 29/04/2026\n"
        "- **₹52,000.00** credit — CEMTEX DEP BY SALARY\n"
        "- **₹45,000.00** debit — ANNASAH\n"
        "Net change: +₹6,855.00"
    )

    assert plain_text_answer(answer) == answer


def test_text_without_latex_is_not_touched() -> None:
    answer = "Your balance was ₹5,165.17 on 2026-12-05. No braces or commands here."

    assert plain_text_answer(answer) == answer
