"""Optional LLM-as-judge for groundedness: is every claim in the answer supported by the retrieved passages?

Uses any OpenAI-compatible API (Groq's free tier by default), configured with
LLM_API_KEY, and optionally LLM_BASE_URL and JUDGE_MODEL.
"""

from __future__ import annotations

import json
import os
import time
from typing import Any

import httpx

JUDGE_PROMPT = """You are grading an answer produced by a document Q&A system.

Question: {question}

Answer: {answer}

Source passages the system retrieved (numbered as in the answer's [n] markers):
{sources}

Is every factual claim in the answer supported by the source passages? Ignore style. \
An answer that correctly says the passages don't contain the information counts as supported.

Reply with JSON only: {{"supported": true or false, "unsupported_claims": ["..."]}}"""


class GroundednessJudge:
    def __init__(self, model: str | None = None) -> None:
        key = os.environ.get("LLM_API_KEY")
        if not key:
            raise SystemExit("--judge needs LLM_API_KEY (for example a free Groq key)")
        self.model = model or os.environ.get("JUDGE_MODEL", "openai/gpt-oss-120b")
        base = os.environ.get("LLM_BASE_URL", "https://api.groq.com/openai/v1").rstrip("/")
        self._http = httpx.Client(base_url=base, timeout=60, headers={"authorization": f"Bearer {key}"})

    def grade(self, question: str, response: dict[str, Any]) -> dict[str, Any]:
        sources = "\n\n".join(f"[{s['n']}] {s['filename']}:\n{s['excerpt']}" for s in response.get("sources", []))
        prompt = JUDGE_PROMPT.format(question=question, answer=response.get("answer") or "", sources=sources)
        body = {
            "model": self.model,
            "temperature": 0,
            "response_format": {"type": "json_object"},
            "messages": [{"role": "user", "content": prompt}],
        }
        for attempt in range(4):
            res = self._http.post("/chat/completions", json=body)
            if res.status_code == 429 and attempt < 3:
                time.sleep(15 * (attempt + 1))
                continue
            res.raise_for_status()
            content = res.json()["choices"][0]["message"]["content"]
            try:
                return json.loads(content)
            except json.JSONDecodeError:
                return {"supported": None, "unsupported_claims": [], "error": "judge returned invalid JSON"}
        return {"supported": None, "unsupported_claims": [], "error": "judge rate limited"}
