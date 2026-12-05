import os
from logging.config import fileConfig

from sqlalchemy import create_engine

from alembic import context
from app.core.db import Base
from app.modules.ai import models as _ai_models  # noqa: F401  (each import registers its
from app.modules.auth import models as _auth_models  # noqa: F401  tables on Base.metadata)
from app.modules.catalog import models as _catalog_models  # noqa: F401
from app.modules.foods import models as _foods_models  # noqa: F401
from app.modules.log import models as _log_models  # noqa: F401

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def _include_object(obj, name, type_, reflected, compare_to) -> bool:
    # Trigram expression indexes are managed by hand in migrations
    # (see app/modules/catalog/models.py).
    return not (type_ == "index" and name is not None and name.endswith("_trgm"))


def _database_url() -> str:
    url = os.environ.get("DATABASE_URL")
    if not url:
        raise RuntimeError("DATABASE_URL is not set")
    return url


def run_migrations_offline() -> None:
    context.configure(url=_database_url(), target_metadata=target_metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    engine = create_engine(_database_url())
    with engine.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            include_object=_include_object,
        )
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
