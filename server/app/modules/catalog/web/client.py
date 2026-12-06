"""HTTP side of the web search: SearXNG results and the pages they point at.

Page addresses come from search results, so they are not trusted: only http(s) on ports
80/443, and every host must resolve to public addresses only (no localhost, LAN, tailnet or
Docker networks), checked again on each redirect. Every failure of SearXNG itself becomes
`WebUnavailable`; a page that can't be read is just skipped.
"""

import ipaddress
import logging
import socket
from collections.abc import Callable
from dataclasses import dataclass
from functools import lru_cache
from typing import Any
from urllib.parse import urljoin, urlsplit

import httpx

from app.core.config import Settings, get_settings
from app.core.ratelimit import TokenBucket

log = logging.getLogger(__name__)

# Sites that never carry a product's label values, or only behind a login or scripts.
SKIP_SITES = (
    "youtube.com", "facebook.com", "instagram.com", "tiktok.com", "pinterest.com", "x.com",
    "twitter.com", "reddit.com", "wikipedia.org", "linkedin.com", "allegro.pl", "olx.pl",
)  # fmt: skip
MAX_REDIRECTS = 3
USER_AGENT = "Mozilla/5.0 (compatible; Bitey/0.1; personal calorie tracker)"

Resolver = Callable[[str, int], list[Any]]


class WebUnavailable(Exception):
    """SearXNG could not be asked (down, rate limit, bad answer)."""


class UnsafeAddress(Exception):
    """A page address that must not be opened from the server."""


@dataclass(frozen=True)
class SearchHit:
    url: str
    title: str


@dataclass(frozen=True)
class Page:
    url: str  # after redirects
    html: str


def site_of(url: str) -> str:
    host = (urlsplit(url).hostname or "").lower()
    return host.removeprefix("www.")


def _skipped(url: str) -> bool:
    site = site_of(url)
    return any(site == s or site.endswith(f".{s}") for s in SKIP_SITES)


def _system_resolve(host: str, port: int) -> list[Any]:
    return socket.getaddrinfo(host, port, proto=socket.IPPROTO_TCP)


def check_public(url: str, resolve: Resolver = _system_resolve) -> None:
    """Raises UnsafeAddress unless `url` is http(s) on 80/443 and its host is public."""
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise UnsafeAddress(f"not a web address: {url[:100]}")
    port = parts.port or (443 if parts.scheme == "https" else 80)
    if port not in (80, 443):
        raise UnsafeAddress(f"port {port}")
    try:
        infos = resolve(parts.hostname, port)
    except (OSError, UnicodeError) as exc:
        raise UnsafeAddress(f"cannot resolve {parts.hostname}") from exc
    if not infos:
        raise UnsafeAddress(f"cannot resolve {parts.hostname}")
    for info in infos:
        address = ipaddress.ip_address(info[4][0])
        # is_global is False for private, loopback, link-local, CGNAT (Tailscale 100.64/10)
        # and other reserved ranges.
        if not address.is_global:
            raise UnsafeAddress(f"{parts.hostname} is not a public address")


class WebClient:
    def __init__(
        self,
        settings: Settings,
        transport: httpx.BaseTransport | None = None,
        resolve: Resolver = _system_resolve,
    ):
        self._settings = settings
        self._resolve = resolve
        # SearXNG lives next to the API: no address check for it.
        self._searx = httpx.Client(timeout=15.0, transport=transport)
        self._pages = httpx.Client(
            headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/xhtml+xml"},
            timeout=settings.web_page_timeout_s,
            follow_redirects=False,  # each hop is checked by fetch()
            transport=transport,
        )
        self.bucket = TokenBucket(settings.web_search_per_minute)

    def search(self, query: str) -> list[SearchHit]:
        """Result pages in SearXNG's order, without duplicates and sites that never help."""
        if not self.bucket.try_acquire():
            raise WebUnavailable("local web search rate limit reached")
        try:
            resp = self._searx.get(
                f"{self._settings.searxng_url}/search",
                params={"q": query, "format": "json", "safesearch": "0"},
            )
        except httpx.HTTPError as exc:
            log.warning("SearXNG request failed: %s", exc)
            raise WebUnavailable(str(exc)) from exc
        if resp.status_code != 200:
            log.warning("SearXNG returned HTTP %s", resp.status_code)
            raise WebUnavailable(f"HTTP {resp.status_code}")
        try:
            results = resp.json()["results"]
        except (ValueError, KeyError, TypeError) as exc:
            raise WebUnavailable("invalid answer from SearXNG") from exc
        if not isinstance(results, list):
            raise WebUnavailable("invalid answer from SearXNG")

        hits: list[SearchHit] = []
        seen: set[str] = set()
        for r in results:
            url = r.get("url") if isinstance(r, dict) else None
            # Brave's links came back as "http:///go/…": no host, nothing to open.
            if not isinstance(url, str) or not site_of(url) or _skipped(url) or url in seen:
                continue
            seen.add(url)
            hits.append(SearchHit(url=url, title=str(r.get("title") or "")[:200]))
        return hits

    def fetch(self, url: str) -> Page | None:
        """The page's HTML, or None if it is unsafe, not HTML, too big or unreachable."""
        for _ in range(MAX_REDIRECTS + 1):
            try:
                check_public(url, self._resolve)
            except UnsafeAddress as exc:
                log.info("web page skipped: %s", exc)
                return None
            try:
                with self._pages.stream("GET", url) as resp:
                    if resp.is_redirect and "location" in resp.headers:
                        url = urljoin(url, resp.headers["location"])
                        continue
                    if resp.status_code != 200:
                        return None
                    if "html" not in resp.headers.get("content-type", "text/html"):
                        return None
                    body = bytearray()
                    for chunk in resp.iter_bytes():
                        body += chunk
                        if len(body) > self._settings.web_page_max_bytes:
                            return None
                    encoding = resp.charset_encoding or "utf-8"
            except httpx.HTTPError as exc:
                log.info("web page failed: %s: %s", url[:100], exc)
                return None
            try:
                html = body.decode(encoding, errors="replace")
            except LookupError:  # an unknown charset name
                html = body.decode("utf-8", errors="replace")
            return Page(url=url, html=html)
        return None  # too many redirects


@lru_cache
def get_web_client() -> WebClient:
    """Process-wide client, so the rate limit bucket is shared by all requests."""
    return WebClient(get_settings())
