
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.routers.invoices import router as invoice_router
from app.routers.vendors import router as vendor_router


app = FastAPI(
    title="SmartInvoice AI",
    description="AI-powered invoice processing system",
    version="1.0.0",
)

allowed_origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]

frontend_url = os.getenv("FRONTEND_URL")

if frontend_url:
    allowed_origins.append(frontend_url.rstrip("/"))

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(invoice_router)
app.include_router(vendor_router)


@app.get("/")
def home():
    return {
        "message": "SmartInvoice AI API is running"
    }
