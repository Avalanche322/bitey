"""Every synced table, its model and its schemas. Order matters: parents come first, so a
push applies a product before its portions (see service._TABLE_ORDER)."""

from pydantic import BaseModel

from app.core.db import SyncMixin
from app.core.schemas import sync_row_schema
from app.modules.foods.models import Portion, Product, ProductAlias, Recipe
from app.modules.foods.schemas import (
    PORTION,
    PRODUCT,
    PRODUCT_ALIAS,
    RECIPE,
    PortionFields,
    ProductAliasFields,
    ProductFields,
    RecipeFields,
)
from app.modules.log.models import Goal, LogEntry, Profile
from app.modules.log.schemas import (
    GOAL,
    LOG_ENTRY,
    PROFILE,
    GoalFields,
    LogEntryFields,
    ProfileFields,
)

SYNC_MODELS: tuple[type[SyncMixin], ...] = (
    Product,
    ProductAlias,
    Recipe,
    Portion,
    LogEntry,
    Goal,
    Profile,
)

# One base for everyone (docs/adr/0011-shared-foods.md): every user sees and edits these;
# user_id only says who created the row. The diary, goals and profile stay private.
SHARED_TABLES = frozenset({"products", "product_aliases", "recipes", "portions"})

SYNC_ROW_SCHEMAS: dict[str, type[BaseModel]] = {
    "products": sync_row_schema(ProductFields),
    "product_aliases": sync_row_schema(ProductAliasFields),
    "recipes": sync_row_schema(RecipeFields),
    "portions": sync_row_schema(PortionFields),
    "log_entries": sync_row_schema(LogEntryFields),
    "goals": sync_row_schema(GoalFields),
    "profile": sync_row_schema(ProfileFields),
}
SYNC_READ_SCHEMAS: dict[str, type[BaseModel]] = {
    "products": PRODUCT.read,
    "product_aliases": PRODUCT_ALIAS.read,
    "recipes": RECIPE.read,
    "portions": PORTION.read,
    "log_entries": LOG_ENTRY.read,
    "goals": GOAL.read,
    "profile": PROFILE.read,
}
