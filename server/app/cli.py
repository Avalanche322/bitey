"""Server-side admin commands (docs/adr/0007-accounts-and-auth.md).

docker compose exec api python -m app.cli reset-password <username>
docker compose exec api python -m app.cli list-users
"""

import argparse
import getpass
import sys

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.session import get_engine
from app.models import AuthSession, User
from app.schemas import PASSWORD_MIN_LENGTH as MIN_PASSWORD
from app.services import auth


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


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    commands = parser.add_subparsers(dest="command", required=True)
    reset = commands.add_parser("reset-password", help="задати новий пароль і завершити сесії")
    reset.add_argument("username")
    commands.add_parser("list-users", help="користувачі й кількість сесій")
    args = parser.parse_args(argv)
    if args.command == "reset-password":
        return _reset_password(args.username)
    return _list_users()


if __name__ == "__main__":
    sys.exit(main())
