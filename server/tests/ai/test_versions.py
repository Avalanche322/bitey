"""Prompt versions (app/modules/ai/version.py) and saved benchmark runs (tools/bench_compare.py)."""

import importlib.util
import json
from pathlib import Path

from app.modules.ai.llm import SCHEMA, SYSTEM
from app.modules.ai.version import prompt_version

_spec = importlib.util.spec_from_file_location(
    "bench_compare", Path(__file__).parents[2] / "tools" / "bench_compare.py"
)
bench_compare = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(bench_compare)


def test_prompt_version_follows_the_prompt_not_key_order():
    v = prompt_version("qwen3:4b", SYSTEM, SCHEMA)
    assert v.startswith("qwen3:4b@") and len(v) == len("qwen3:4b@") + 8
    assert prompt_version("qwen3:4b", SYSTEM, dict(reversed(SCHEMA.items()))) == v
    assert prompt_version("qwen3:4b", SYSTEM + " ", SCHEMA) != v
    assert prompt_version("qwen3:8b", SYSTEM, SCHEMA) != v


def _run(prompt, date, score, cases):
    return {
        "prompt": prompt, "date": date, "score": score, "total": 10,
        "median_s": 3.0, "max_s": 6.0,
        "cases": [{"phrase": p, "ok": ok, "total": 2, "notes": [] if ok == 2 else ["no x"],
                   "got": ""} for p, ok in cases],
    }  # fmt: skip


def test_runs_are_saved_by_date_and_compared_with_the_one_before(tmp_path):
    old = _run("qwen3:4b@aaaa1111", "2026-12-05T10:00:00", 8, [("три тости", 2), ("банан", 1)])
    new = _run(
        "qwen3:4b@bbbb2222", "2026-12-06T14:05:09", 9, [("три тости", 1), ("банан", 2), ("чай", 2)]
    )
    output = "✓ три тости\nscore 9/10\nBENCH_RESULT " + json.dumps(new) + "\n"

    first = bench_compare.save(old, tmp_path)
    path = bench_compare.save(bench_compare.result_from_output(output), tmp_path)

    assert path.name == "2026-12-06-1405_qwen3-4b-bbbb2222.json"
    assert bench_compare.previous(path) == first and bench_compare.previous(first) is None
    lines = bench_compare.compare(old, new)
    assert lines[0] == "prompt  qwen3:4b@aaaa1111 → qwen3:4b@bbbb2222"
    assert lines[1] == "score   8/10 (80%) → 9/10 (90%)"
    assert lines[3:] == ["fixed:", "  ✓ банан", "broken:", "  ✗ три тости   [no x]",
                         "new phrases:", "  ✓ чай"]  # fmt: skip
    assert bench_compare.compare(new, new)[-1] == "no phrase changed"
