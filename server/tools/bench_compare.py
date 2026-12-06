"""Keeps a phrase-parsing benchmark run and compares it with the one before (tools/bench.py).

`just bench` pipes the run's output here: the `BENCH_RESULT {...}` line is saved as
tools/bench-results/<date>_<prompt>.json, then compared with the previous file there.
Two saved runs can also be compared directly: `python3 tools/bench_compare.py old.json new.json`.
Standard library only: it runs on the Mac, outside the server's environment.
"""

import json
import re
import sys
from pathlib import Path
from typing import Any

RESULTS = Path(__file__).with_name("bench-results")
MARK = "BENCH_RESULT "


def result_from_output(text: str) -> dict[str, Any]:
    for line in text.splitlines():
        if line.startswith(MARK):
            return json.loads(line[len(MARK) :])
    raise ValueError("no BENCH_RESULT line: did the benchmark finish?")


def file_name(result: dict[str, Any]) -> str:
    """«2026-12-06T14:05:00» and «qwen3:4b@1a2b3c4d» → «2026-12-06-1405_qwen3-4b-1a2b3c4d.json»."""
    date = re.sub(r"[^0-9T]", "", result["date"])[:13]  # 20261206T1405
    stamp = f"{date[:4]}-{date[4:6]}-{date[6:8]}-{date[9:13]}"
    return f"{stamp}_{re.sub(r'[^A-Za-z0-9.]+', '-', result['prompt'])}.json"


def save(result: dict[str, Any], folder: Path = RESULTS) -> Path:
    folder.mkdir(exist_ok=True)
    path = folder / file_name(result)
    path.write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return path


def previous(path: Path) -> Path | None:
    """The run saved just before `path` (names start with the date)."""
    older = sorted(p for p in path.parent.glob("*.json") if p.name < path.name)
    return older[-1] if older else None


def _pct(r: dict[str, Any]) -> str:
    return f"{r['score']}/{r['total']} ({100 * r['score'] // max(r['total'], 1)}%)"


def compare(old: dict[str, Any], new: dict[str, Any]) -> list[str]:
    """What changed between two runs: prompt, score, time, and phrases fixed or broken."""
    lines = [
        f"prompt  {old['prompt']} → {new['prompt']}"
        + ("" if old["prompt"] != new["prompt"] else "  (same prompt)"),
        f"score   {_pct(old)} → {_pct(new)}",
        f"time    median {old['median_s']:.1f}s → {new['median_s']:.1f}s, "
        f"max {old['max_s']:.1f}s → {new['max_s']:.1f}s",
    ]
    before = {c["phrase"]: c for c in old["cases"]}
    fixed, broken, new_cases = [], [], []
    for case in new["cases"]:
        was = before.get(case["phrase"])
        good = case["ok"] == case["total"]
        if was is None:
            new_cases.append(case)
        elif good and was["ok"] < was["total"]:
            fixed.append(case)
        elif not good and was["ok"] == was["total"]:
            broken.append(case)
    for title, cases in (("fixed", fixed), ("broken", broken), ("new phrases", new_cases)):
        if cases:
            lines.append(f"{title}:")
            for c in cases:
                notes = f"   [{'; '.join(c['notes'])}]" if c["notes"] else ""
                lines.append(f"  {'✓' if c['ok'] == c['total'] else '✗'} {c['phrase']}{notes}")
    if not (fixed or broken or new_cases):
        lines.append("no phrase changed")
    return lines


def main(argv: list[str]) -> int:
    if len(argv) == 2:  # two saved runs
        old, new = (json.loads(Path(p).read_text(encoding="utf-8")) for p in argv)
        print("\n".join(compare(old, new)))
        return 0
    if len(argv) != 1:
        print(__doc__, file=sys.stderr)
        return 2
    result = result_from_output(Path(argv[0]).read_text(encoding="utf-8"))
    path = save(result)
    print(f"\nsaved {path}")
    before = previous(path)
    if before is None:
        print("no earlier run to compare with")
        return 0
    print(f"compared with {before.name}:")
    print("\n".join(compare(json.loads(before.read_text(encoding="utf-8")), result)))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
