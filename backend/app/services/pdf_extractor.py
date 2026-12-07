
import os
import shutil
import pytesseract
import pymupdf

from pathlib import Path
from PIL import Image
import io

# Use the configured Tesseract executable, or find it on PATH.
tesseract_path = os.getenv("TESSERACT_CMD") or shutil.which("tesseract")

if tesseract_path:
    pytesseract.pytesseract.tesseract_cmd = tesseract_path
elif os.name == "nt":
    pytesseract.pytesseract.tesseract_cmd = (
        r"C:\Program Files\Tesseract-OCR\tesseract.exe"
    )


def extract_text_from_pdf(file_path: str) -> str:
    """
    Extract text from digital PDFs.
    Use Tesseract OCR when a page contains no digital text.
    """

    path = Path(file_path)

    if not path.exists():
        raise FileNotFoundError("Invoice PDF not found")

    extracted_pages = []

    with pymupdf.open(path) as pdf:
        for page_number, page in enumerate(pdf, start=1):
            text = page.get_text("text").strip()

            if not text:
                pix = page.get_pixmap(dpi=200)
                image = Image.open(io.BytesIO(pix.tobytes("png")))
                text = pytesseract.image_to_string(
                    image,
                    lang="eng"
                ).strip()

            extracted_pages.append(
                f"--- Page {page_number} ---\n{text}"
            )

    return "\n\n".join(extracted_pages)
