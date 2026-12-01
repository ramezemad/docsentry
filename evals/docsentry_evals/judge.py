"""Optional LLM-as-judge for groundedness: is every claim in the answer supported by the cited passages?"""

from __future__ import annotations

import json
from typing import Any

JUDGE_PROMPT = """You are grading an answer produced by a document Q&A system.

Question: {question}

Answer: {answer}

Source passages the system retrieved (numbered as in the answer's [n] markers):
{sources}

Is every factual claim in the answer supported by the source passages? Ignore style. An answer that correctly says the passages don't contain the information counts as supported."""

SCHEMA = {
    "type": "object",
    "properties": {
        "supported": {"type": "boolean"},
        "unsupported_claims": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["supported", "unsupported_claims"],
    "additionalProperties": False,
}


class GroundednessJudge:
    def __init__(self, model: str = "claude-opus-5-5") -> None:
        import anthropic  # optional dependency: pip install -e ".[judge]"

        self._client = anthropic.Anthropic()
        self.model = model

    def grade(self, question: str, response: dict[str, Any]) -> dict[str, Any]:
        sources = "\n\n".join(f"[{s['n']}] {s['filename']}:\n{s['excerpt']}" for s in response.get("sources", []))
        msg = self._client.messages.create(
            model=self.model,
            max_tokens=4096,
            output_config={"effort": "low", "format": {"type": "json_schema", "schema": SCHEMA}},
            messages=[
                {
                    "role": "user",
                    "content": JUDGE_PROMPT.format(
                        question=question, answer=response.get("answer") or "", sources=sources
                    ),
                }
            ],
        )
        if msg.stop_reason == "refusal":
            return {"supported": None, "unsupported_claims": [], "error": "judge refused"}
        text = next(b.text for b in msg.content if b.type == "text")
        return json.loads(text)
