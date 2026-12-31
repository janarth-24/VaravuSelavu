from datetime import datetime, timedelta, timezone
from decimal import Decimal
import uuid

from models import FinancialHabit, HabitLog
from routers.savings_hub import _calc_habit_stats, _compute_challenge_target
from schemas import SavingsChallengeCreate


def test_365_day_formula():
    payload = SavingsChallengeCreate(challenge_type="365_day", title="365-Day", mode="fixed")
    target, cfg = _compute_challenge_target(payload)
    assert target == Decimal("66795.00"), f"Expected 66795.00, got {target}"
    assert cfg["total_slots"] == 365


def test_100_box_formula():
    payload = SavingsChallengeCreate(challenge_type="100_box", title="100-Box", mode="fixed", step_amount=Decimal("20"))
    target, cfg = _compute_challenge_target(payload)
    assert target == Decimal("101000.00"), f"Expected 101000.00, got {target}"
    assert cfg["total_slots"] == 100
    assert cfg["step_amount"] == 20.0


def test_100_box_custom_beginner():
    payload = SavingsChallengeCreate(challenge_type="100_box", title="100-Box Mini", mode="flexible", step_amount=Decimal("10"))
    target, _ = _compute_challenge_target(payload)
    assert target == Decimal("50500.00"), f"Expected 50500.00, got {target}"


def test_100_day_dynamic_target():
    payload = SavingsChallengeCreate(challenge_type="100_day", title="100-Day", mode="fixed", daily_amount=Decimal("75"))
    target, cfg = _compute_challenge_target(payload)
    assert target == Decimal("7500.00"), f"Expected 7500.00, got {target}"
    assert cfg["daily_amount"] == 75.0


def test_habit_streak_and_skip_recovery():
    today = datetime.now(timezone.utc).date()
    h = FinancialHabit(
        id=uuid.uuid4(),
        user_id=uuid.uuid4(),
        title="Save daily",
        frequency="daily",
        status="active",
        is_default=True,
        created_at=datetime.now(timezone.utc),
    )
    logs = [
        HabitLog(habit_id=h.id, user_id=h.user_id, log_date=today.strftime("%Y-%m-%d"), status="completed"),
        HabitLog(habit_id=h.id, user_id=h.user_id, log_date=(today - timedelta(days=1)).strftime("%Y-%m-%d"), status="skipped"),
        HabitLog(habit_id=h.id, user_id=h.user_id, log_date=(today - timedelta(days=2)).strftime("%Y-%m-%d"), status="completed"),
    ]
    out = _calc_habit_stats(h, logs)
    assert out.current_streak == 2, f"Expected streak 2 across skipped day, got {out.current_streak}"
    assert out.longest_streak >= 2


if __name__ == "__main__":
    test_365_day_formula()
    test_100_box_formula()
    test_100_box_custom_beginner()
    test_100_day_dynamic_target()
    test_habit_streak_and_skip_recovery()
    print("ALL_SAVINGS_HUB_TESTS_PASSED")
