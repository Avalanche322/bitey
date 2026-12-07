"""CRUD over my products, aliases, recipes and portions (the app itself uses /sync)."""

from fastapi import APIRouter

from app.modules.foods import models, schemas
from app.modules.sync.crud import crud_router

router = APIRouter()

for _model, _schemas, _prefix, _tag in (
    (models.Product, schemas.PRODUCT, "/products", "products"),
    (models.ProductAlias, schemas.PRODUCT_ALIAS, "/product-aliases", "products"),
    (models.Recipe, schemas.RECIPE, "/recipes", "recipes"),
    (models.RecipeItem, schemas.RECIPE_ITEM, "/recipe-items", "recipes"),
    (models.Portion, schemas.PORTION, "/portions", "portions"),
):
    router.include_router(crud_router(_model, _schemas, _prefix, _tag))
