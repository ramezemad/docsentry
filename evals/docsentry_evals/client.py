"""Minimal HTTP client for a running DocSentry deployment."""

from __future__ import annotations

import time
from typing import Any

import httpx


class DocSentryError(RuntimeError):
    pass


class DocSentryClient:
    """One client = one guest workspace preloaded with the sample documents."""

    def __init__(self, base_url: str, timeout: float = 90.0) -> None:
        self.base_url = base_url.rstrip("/")
        # The API rejects state-changing requests without a same-origin Origin header (CSRF defense).
        self._http = httpx.Client(base_url=self.base_url, timeout=timeout, headers={"origin": self.base_url})

    def __enter__(self) -> DocSentryClient:
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()

    def close(self) -> None:
        self._http.close()

    def _check(self, res: httpx.Response) -> dict[str, Any]:
        if res.status_code >= 400:
            try:
                msg = res.json().get("error", res.text)
            except ValueError:
                msg = res.text
            raise DocSentryError(f"{res.request.method} {res.request.url.path} -> {res.status_code}: {msg}")
        return res.json()

    def start_guest(self) -> None:
        self._check(self._http.post("/api/auth/guest"))

    def upload(self, filename: str, content: str) -> dict[str, Any]:
        files = {"file": (filename, content.encode("utf-8"), "text/plain")}
        return self._check(self._http.post("/api/documents", files=files))["document"]

    def ask(self, question: str, retries: int = 4) -> dict[str, Any]:
        """Asks a question, backing off when a free-tier model is busy (HTTP 503)."""
        for attempt in range(retries + 1):
            res = self._http.post("/api/ask", json={"question": question})
            if res.status_code == 503 and attempt < retries:
                time.sleep(20 * (attempt + 1))
                continue
            return self._check(res)
        raise DocSentryError("unreachable")
