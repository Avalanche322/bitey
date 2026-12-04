from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import api_router, health_router
from app.config import get_settings


def create_app() -> FastAPI:
    app = FastAPI(
        title="Traking Calories API",
        version="0.1.0",
        description="Personal calorie tracker: data, sync and Open Food Facts catalog.",
    )
    origins = get_settings().cors_origins
    if origins:  # development only, see Settings.cors_origins
        app.add_middleware(
            CORSMiddleware,
            allow_origins=origins,
            allow_methods=["GET", "POST", "PATCH", "DELETE"],
            allow_headers=["Authorization", "Content-Type"],
        )
    app.include_router(health_router)
    app.include_router(api_router)
    return app


app = create_app()
