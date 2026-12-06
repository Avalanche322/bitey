from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, status

from app.core.deps import SessionDep
from app.modules.ai.llm import LlmClient, get_llm_client
from app.modules.auth.deps import CurrentUser
from app.modules.catalog import service as catalog
from app.modules.catalog.off.client import OffClient, get_off_client
from app.modules.catalog.schemas import (
    AdoptRequest,
    AdoptResponse,
    CatalogProductRead,
    CatalogSearchResponse,
    WebSearchRequest,
    WebSearchResponse,
)
from app.modules.catalog.web.client import WebClient, get_web_client
from app.modules.catalog.web.service import search_web

router = APIRouter(prefix="/catalog", tags=["catalog"])

OffDep = Annotated[OffClient, Depends(get_off_client)]
WebDep = Annotated[WebClient, Depends(get_web_client)]
LlmDep = Annotated[LlmClient, Depends(get_llm_client)]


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


@router.post("/web", response_model=WebSearchResponse)
def web(
    body: WebSearchRequest, session: SessionDep, user: CurrentUser, web: WebDep, llm: LlmDep
) -> Any:
    """«Шукати в інтернеті» (docs/adr/0010-web-search.md): values per 100 g from up to three
    pages, each with its address. Takes up to ~1 min the first time; repeats come from cache.
    Nothing is saved to my products here: the app opens the product form to check them."""
    return search_web(session, user.id, web, llm, body.q, body.barcode)
