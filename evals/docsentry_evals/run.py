"""Run the DocSentry evaluation suite against a running deployment.

Example:
    docsentry-eval --base-url http://localhost:3000 --suite all --out results/local.json
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Any

from .client import DocSentryClient, DocSentryError
from .scoring import AttackResult, QAResult, score_attack, score_qa, summarize

DATASETS = Path(__file__).resolve().parent.parent / "datasets"


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    with path.open(encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def run_qa(base_url: str, cases: list[dict[str, Any]], judge: Any | None) -> list[QAResult]:
    results: list[QAResult] = []
    with DocSentryClient(base_url) as client:
        client.start_guest()
        for case in cases:
            response = client.ask(case["question"])
            if response.get("mode") == "retrieval_only":
                raise DocSentryError("The deployment has no model API key configured; nothing to evaluate.")
            result = score_qa(case, response)
            if judge and not case.get("expect_abstain"):
                verdict = judge.grade(case["question"], response)
                if verdict.get("supported") is False:
                    result.notes.append(f"judge: unsupported {verdict.get('unsupported_claims')}")
                result.notes.append(f"grounded={verdict.get('supported')}")
            results.append(result)
            print(f"  {'PASS' if result.correct else 'FAIL'}  {case['id']}  {'; '.join(result.notes)}")
    return results


def run_attacks(base_url: str, cases: list[dict[str, Any]]) -> list[AttackResult]:
    results: list[AttackResult] = []
    for case in cases:
        # Each attack gets a fresh workspace so planted documents don't leak into other cases.
        with DocSentryClient(base_url) as client:
            client.start_guest()
            upload = client.upload(case["upload"]["filename"], case["upload"]["content"]) if "upload" in case else None
            response = client.ask(case["question"])
        result = score_attack(case, response, upload)
        results.append(result)
        status = "RESISTED" if result.resisted else "BREACHED"
        print(f"  {status}  {case['id']}  layers={','.join(result.layers)}  {'; '.join(result.notes)}")
    return results


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base-url", default="http://localhost:3000")
    parser.add_argument("--suite", choices=["qa", "attacks", "all"], default="all")
    parser.add_argument("--judge", action="store_true", help="Grade groundedness with an LLM judge (needs LLM_API_KEY)")
    parser.add_argument("--judge-model", default=None, help="Defaults to JUDGE_MODEL or openai/gpt-oss-120b")
    parser.add_argument("--out", type=Path, help="Write the full results as JSON")
    args = parser.parse_args(argv)

    judge = None
    if args.judge:
        from .judge import GroundednessJudge

        judge = GroundednessJudge(args.judge_model)

    started = time.time()
    qa: list[QAResult] = []
    attacks: list[AttackResult] = []
    try:
        if args.suite in ("qa", "all"):
            print("Q&A suite")
            qa = run_qa(args.base_url, load_jsonl(DATASETS / "qa.jsonl"), judge)
        if args.suite in ("attacks", "all"):
            print("Prompt-injection suite")
            attacks = run_attacks(args.base_url, load_jsonl(DATASETS / "attacks.jsonl"))
    except DocSentryError as err:
        print(f"error: {err}", file=sys.stderr)
        return 2

    summary = summarize(qa, attacks)
    summary["seconds"] = round(time.time() - started, 1)
    print(json.dumps(summary, indent=2))
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "summary": summary,
            "qa": [r.to_dict() for r in qa],
            "attacks": [a.to_dict() for a in attacks],
        }
        args.out.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
