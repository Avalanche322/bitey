from fastapi import FastAPI

from app.api.routes import api_router, health_router


def create_app() -> FastAPI:
    app = FastAPI(
        title="Traking Calories API",
        version="0.1.0",
        description="Personal calorie tracker: data, sync and Open Food Facts catalog.",
    )
    app.include_router(health_router)
    app.include_router(api_router)
    return app


app = create_app()
