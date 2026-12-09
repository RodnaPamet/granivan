"""Run only by tests/guards/quarantine-runners.test.ts, never by the main pytest run."""


def test_listed_in_the_quarantine_file() -> None:
    raise AssertionError("this test must be skipped")


def test_not_listed() -> None:
    assert True
