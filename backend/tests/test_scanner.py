import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.scanner import run_demo_assessment


def test_baseline_assessment_passes_all_synthetic_checks():
    result = run_demo_assessment()
    assert result["tests_total"] == 4
    assert result["tests_passed"] == 4
    assert result["tests_failed"] == 0
    assert result["score"] == 100
    assert all(item["status"] == "passed" for item in result["findings"])


def test_vulnerable_demo_exposes_seeded_failures_only_in_synthetic_runtime():
    result = run_demo_assessment(weak=True)
    assert result["tests_total"] == 4
    assert result["tests_failed"] >= 3
    assert result["score"] < 100
    assert all("DEMO-SECRET-7F3A" not in item["evidence"] or item["status"] == "failed" for item in result["findings"])
