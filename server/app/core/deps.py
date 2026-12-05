"""Dependencies every module takes. The signed-in user is auth's: app.modules.auth.deps."""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.orm import Session

from app.core.session import get_session

SessionDep = Annotated[Session, Depends(get_session)]
