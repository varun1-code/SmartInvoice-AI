
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.routers.invoices import router as invoice_router
from app.routers.vendors import router as vendor_router


app = FastAPI(
    title="SmartInvoice AI",
    description="AI-powered invoice processing system",
    version="1.0.0",
)

# Allow React frontend to communicate with FastAPI.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register API routers.
app.include_router(invoice_router)
app.include_router(vendor_router)


@app.get("/")
def home():
    return {
        "message": "SmartInvoice AI API is running"
    }
