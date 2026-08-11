class AetherError(Exception):
    """Base domain error."""


class NotFoundError(AetherError):
    """Resource not found."""


class NoMarketDataError(AetherError):
    """No price data for requested date."""
