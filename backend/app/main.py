from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.config import settings
from app.db import engine
from app.errores import registrar_manejadores
from app.routers import (
    admin_evaluacion,
    admin_parametros,
    admin_usuarios,
    administracion,
    autenticacion,
    contratos,
    corpus,
    estadisticas,
    firmas,
    hitos,
)

app = FastAPI(title="Detección de Riesgos Contractuales API", version="0.9.4")
registrar_manejadores(app)  # antes de CORS: así las respuestas de error también llevan los encabezados CORS

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(autenticacion.router)
app.include_router(contratos.router)
app.include_router(firmas.router)
app.include_router(hitos.router)
app.include_router(administracion.router)
app.include_router(admin_usuarios.router)
app.include_router(admin_parametros.router)
app.include_router(estadisticas.router)
app.include_router(admin_evaluacion.router)
app.include_router(corpus.router)


@app.get("/health", tags=["Sistema"])
def health():
    with engine.connect() as conn:
        pgvector = conn.execute(
            text("SELECT extversion FROM pg_extension WHERE extname='vector'")
        ).scalar()
    return {"status": "ok", "database": "connected", "pgvector": pgvector}