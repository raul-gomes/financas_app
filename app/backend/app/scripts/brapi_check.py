"""Manual check of the brapi integration: prints the last quote of the given tickers.

Usage (token injected by the EnvVault, never typed or printed):
    envvault run -p financas_app -- uv run python -m app.scripts.brapi_check PETR4 VALE3
"""

import asyncio
import sys

from app.core.config import Config
from app.services.brapi_client import BrapiClient

DEFAULT_TICKERS = ("PETR4", "VALE3")


async def main(tickers: list[str]) -> None:
    """Fetches and prints one line per ticker."""
    async with BrapiClient(
        Config.BRAPI_TOKEN, max_symbols_per_request=Config.BRAPI_MAX_SYMBOLS
    ) as client:
        for quote in await client.quotes(tickers):
            print(f"{quote.symbol:8} {quote.price} em {quote.quote_date} · {quote.name}")


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1:] or list(DEFAULT_TICKERS)))
