from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, status

from app.core.deps import SessionDep
from app.modules.auth.deps import CurrentUser
from app.modules.catalog import service as catalog
from app.modules.catalog.off.client import OffClient, get_off_client
from app.modules.catalog.schemas import (
    AdoptRequest,
    AdoptResponse,
    CatalogProductRead,
    CatalogSearchResponse,
)

router = APIRouter(prefix="/catalog", tags=["catalog"])

OffDep = Annotated[OffClient, Depends(get_off_client)]


@router.get("/search", response_model=CatalogSearchResponse)
def search(
    session: SessionDep,
    user: CurrentUser,
    off: OffDep,
    q: str = Query(min_length=1, max_length=100, description="Product name or brand"),
    limit: int = Query(default=20, ge=1, le=50),
) -> Any:
    """Search Open Food Facts (all countries), cached on the server."""
    return catalog.search(session, user.id, off, q, limit)


@router.get("/barcode/{code}", response_model=CatalogProductRead)
def barcode(code: str, session: SessionDep, user: CurrentUser, off: OffDep) -> Any:
    return catalog.by_barcode(session, user.id, off, code)


@router.post("/{code}/adopt", response_model=AdoptResponse, status_code=status.HTTP_201_CREATED)
def adopt(code: str, body: AdoptRequest, session: SessionDep, user: CurrentUser) -> Any:
    """Copy a catalog product into my products, with my name, aliases and portions."""
    return catalog.adopt(session, user.id, code, body)
