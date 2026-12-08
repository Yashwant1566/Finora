"""Encrypts the digital fixture for password-protected import tests.

Run with the AI virtualenv (pypdf is already installed there):
  ..\\..\\ai\\.venv\\Scripts\\python.exe encrypt.py
"""
from pathlib import Path

from pypdf import PdfReader, PdfWriter

here = Path(__file__).resolve().parent
reader = PdfReader(here / "statement-digital.pdf")
writer = PdfWriter()
for page in reader.pages:
    writer.add_page(page)
writer.encrypt("finora-statement-pass")
with (here / "statement-encrypted.pdf").open("wb") as handle:
    writer.write(handle)
print("Wrote", here / "statement-encrypted.pdf")
