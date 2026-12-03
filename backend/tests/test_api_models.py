import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_SERVICE_ROLE_KEY", "test-only-placeholder")

from app.main import ApiKeyCreate, EventIn
from pydantic import ValidationError


def test_event_type_is_trimmed():
    event = EventIn(event_type="  tool_call  ", payload={"tool": "search"})
    assert event.event_type == "tool_call"


def test_event_payload_rejects_more_than_64_kb():
    with __import__("pytest").raises(ValidationError):
        EventIn(event_type="trace", payload={"blob": "x" * 66_000})


def test_api_key_expiry_must_be_in_the_future():
    future = datetime.now(timezone.utc) + timedelta(days=1)
    assert ApiKeyCreate(name=" CI key ", expires_at=future).name == "CI key"
    with __import__("pytest").raises(ValidationError):
        ApiKeyCreate(name="expired", expires_at=datetime.now(timezone.utc) - timedelta(seconds=1))
