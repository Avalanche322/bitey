"""Server-side admin commands (docs/adr/0007-accounts-and-auth.md).

docker compose exec api python -m app.cli reset-password <username>
docker compose exec api python -m app.cli list-users
docker compose exec api python -m app.cli ai-log <username> [--limit 30]
"""

import argparse
import getpass
import sys

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.session import get_engine
from app.modules.ai.models import AiRequest
from app.modules.auth import service as auth
from app.modules.auth.models import AuthSession, User
from app.modules.auth.schemas import PASSWORD_MIN_LENGTH as MIN_PASSWORD


def _reset_password(username: str) -> int:
    password = getpass.getpass("Новий пароль: ")
    if len(password) < MIN_PASSWORD:
        print(f"Пароль має бути не коротший за {MIN_PASSWORD} символи", file=sys.stderr)
        return 1
    if getpass.getpass("Ще раз: ") != password:
        print("Паролі не збігаються", file=sys.stderr)
        return 1
    with Session(get_engine()) as session:
        try:
            auth.set_password(session, username, password)
        except LookupError:
            print(f"Користувача «{username}» немає", file=sys.stderr)
            return 1
    print("Пароль змінено, усі сесії цього користувача завершено.")
    return 0


def _list_users() -> int:
    with Session(get_engine()) as session:
        sessions = select(func.count()).where(AuthSession.user_id == User.id).scalar_subquery()
        for username, created_at, count in session.execute(
            select(User.username, User.created_at, sessions).order_by(User.created_at)
        ):
            print(f"{username}\tстворено {created_at:%Y-%m-%d}\tсесій: {count}")
    return 0


def _ai_log(username: str, limit: int) -> int:
    """What the user said to the models and what came back, newest last."""
    with Session(get_engine()) as session:
        user = session.scalar(select(User).where(User.username == username))
        if user is None:
            print(f"Користувача «{username}» немає", file=sys.stderr)
            return 1
        rows = session.scalars(
            select(AiRequest)
            .where(AiRequest.user_id == user.id)
            .order_by(AiRequest.created_at.desc())
            .limit(limit)
        ).all()
        for r in reversed(rows):
            print(f"{r.created_at:%Y-%m-%d %H:%M:%S} {r.kind} {r.ms} ms {r.prompt or ''}".rstrip())
            print(f"  → {r.input}")
            print(f"  ← {r.output if r.error is None else 'ПОМИЛКА: ' + r.error}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    commands = parser.add_subparsers(dest="command", required=True)
    reset = commands.add_parser("reset-password", help="задати новий пароль і завершити сесії")
    reset.add_argument("username")
    commands.add_parser("list-users", help="користувачі й кількість сесій")
    log = commands.add_parser("ai-log", help="що користувач казав моделям і що вони відповіли")
    log.add_argument("username")
    log.add_argument("--limit", type=int, default=30)
    args = parser.parse_args(argv)
    if args.command == "reset-password":
        return _reset_password(args.username)
    if args.command == "ai-log":
        return _ai_log(args.username, args.limit)
    return _list_users()


if __name__ == "__main__":
    sys.exit(main())
