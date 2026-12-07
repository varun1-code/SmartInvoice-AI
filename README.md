# SmartInvoice AI: Varun K V

## The problem, in my words

A city council receives hundreds of supplier invoices as PDFs and scanned documents. Manually entering invoice details takes time and can lead to mistakes, including duplicate payments.

SmartInvoice AI helps automate this process using AI. It extracts invoice information, checks calculations, identifies possible errors and helps accounts staff decide which invoices need human review before approval.

## Questions I asked (and the answers), and questions I'd still ask

Before building this system, I identified the following questions I would ask the council:

1. What invoice formats do suppliers normally submit?
2. Should the system support both digital PDFs and scanned documents?
3. Which invoice fields are mandatory?
4. How should duplicate invoices be identified?
5. Who has permission to approve or reject invoices?
6. Should the system maintain an audit history of human decisions?
7. What accounting or payment system should the application integrate with?

These questions would need to be discussed with the council before production deployment.

## Assumptions I made

- Invoices are uploaded in PDF format.
- Both digitally generated and scanned PDFs should be supported.
- GSTIN is used to help verify registered vendors.
- AI-extracted information must be checked before approval.
- Duplicate detection should flag potential duplicates rather than automatically delete invoices.
- Failed verification checks require human attention.
- Human approval or rejection decisions must be recorded.
- The application is initially designed as a standalone invoice-processing tool.

## What I built and how to run it

SmartInvoice AI is a web application with a React frontend and FastAPI backend.

### Main features

- Upload supplier invoice PDFs.
- Extract invoice information using Google Gemini.
- Extract text from PDFs using PyMuPDF.
- Use Tesseract OCR for scanned PDFs.
- Store invoice and vendor information in PostgreSQL.
- Register and manage vendors.
- Verify vendor GSTIN.
- Compare uploaded and AI-extracted invoice numbers.
- Check duplicate invoices.
- Verify line item calculations, subtotal, tax and grand total.
- Display verification results.
- Allow human reviewers to approve or reject invoices.
- Maintain audit logs of important decisions.

### Technology stack

| Component       | Technology      |
| --------------- | --------------- |
| Frontend        | React, Vite     |
| Backend         | Python, FastAPI |
| Database        | PostgreSQL      |
| ORM             | SQLAlchemy      |
| Migrations      | Alembic         |
| AI extraction   | Google Gemini   |
| PDF processing  | PyMuPDF         |
| OCR             | Tesseract       |
| HTTP client     | Axios           |
| Version control | Git, GitHub     |

### Run locally

**1. Clone the repository**

```bash
git clone https://github.com/varun1-code/SmartInvoice-AI.git
cd SmartInvoice-AI
```

**2. Backend setup**

```bash
cd backend
python -m venv venv
```

Activate the virtual environment and install dependencies:

```bash
pip install -r requirements.txt
```

Configure the required environment variables:

- DATABASE_URL
- GEMINI_API_KEY
- GEMINI_MODEL

Run database migrations:

```bash
alembic upgrade head
```

Start the backend:

```bash
uvicorn app.main:app --reload
```

Backend API documentation:

[http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)

**3. Frontend setup**

Open another terminal:

```bash
cd frontend
npm install
npm run dev
```

Open:

[http://localhost:5173](http://localhost:5173)

## How I checked it works

I tested the application using invoice uploads and API requests through FastAPI Swagger and the React frontend.

### Verification checks implemented

- Vendor GSTIN matching
- Invoice number matching
- Duplicate invoice detection
- Line item calculations
- Subtotal verification
- Tax verification
- Grand total verification

### Verification log

| Test scenario           | Expected behaviour                                  | Observed result                                                                                |
| ----------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Valid invoice           | All verification checks pass                        | Calculation and GSTIN checks passed; invoice number mismatch was detected in the test document |
| GSTIN mismatch          | Flag vendor GSTIN mismatch                          | Mismatch detection implemented and tested                                                      |
| Invoice number mismatch | Flag different uploaded and extracted numbers       | Successfully detected                                                                          |
| Duplicate invoice       | Identify matching invoice and block unsafe approval | Duplicate detection and approval blocking tested                                               |
| Unregistered vendor     | Allow invoice processing and require human review   | Optional vendor handling implemented                                                           |

The tests helped confirm that the system does not blindly trust AI extraction. It compares extracted information against registered data and calculated values.

Note: These are representative development test scenarios, not a claim that five separate production invoices passed every test.

### Deployment and application logs

The repository includes [logs.txt](./logs.txt), which contains Render deployment output and runtime request logs. It records successful service startup, backend health access, vendor and invoice API requests, invoice upload, PDF text extraction, Gemini analysis, and invoice approval with audit-log activity.


## How I used AI tools

I used AI-assisted development tools during implementation to:

- Understand project requirements and break them into smaller tasks.
- Design the backend architecture and database models.
- Implement and debug FastAPI endpoints.
- Integrate Google Gemini for invoice extraction.
- Develop invoice verification logic.
- Debug PostgreSQL and database migration issues.
- Improve frontend functionality.
- Review errors and test application workflows.

I reviewed and tested the generated code and took responsibility for the final implementation.

## What I'd do next with more time

- Improve OCR accuracy for low-quality scanned invoices.
- Add role-based authentication and access control.
- Introduce more advanced duplicate detection.
- Add cloud object storage for uploaded invoice PDFs.
- Improve automated testing and test coverage.
- Integrate with an existing accounting or payment system.
- Add reporting and analytics dashboards.
- Improve deployment reliability and monitoring.

## Demo

**GitHub repository:**\
[https://github.com/varun1-code/SmartInvoice-AI](https://github.com/varun1-code/SmartInvoice-AI)

**Live application:&#x20;**[https://smart-invoice-ai-umber.vercel.app/](https://smart-invoice-ai-umber.vercel.app/)

**Video demonstration:** Sorry unable to make vedio if i get chance i can explain it one on one /face to face
