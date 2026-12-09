from granivan_broker_alpaca import PACKAGE_NAME


def test_placeholder_module_loads_under_its_distribution_name() -> None:
    assert PACKAGE_NAME == "granivan-broker-alpaca"
