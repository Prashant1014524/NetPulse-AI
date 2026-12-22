import base64
import io
import json
import sys
import os
from tempfile import NamedTemporaryFile

from pypdf import PdfReader


def extract(encoded: bytes):
    data = base64.b64decode(encoded, validate=True)
    if len(data) > 180_000 or not data.startswith(b"%PDF-"):
        raise ValueError("Invalid PDF")
    reader = PdfReader(io.BytesIO(data), strict=True)
    if reader.is_encrypted or len(reader.pages) > 30:
        raise ValueError("Unsupported PDF")
    pages = []
    total = 0
    if os.getenv("RAG_ENABLED") == "true":
        from langchain_community.document_loaders.pdf import PyPDFLoader
        with NamedTemporaryFile(suffix=".pdf") as file:
            file.write(data)
            file.flush()
            extracted = [(doc.metadata["page"] + 1, doc.page_content) for doc in PyPDFLoader(file.name, mode="page").lazy_load()]
    else:
        extracted = [(number, page.extract_text() or "") for number, page in enumerate(reader.pages, start=1)]
    for number, raw_text in extracted:
        text = raw_text.strip()
        total += len(text)
        if total > 200_000:
            raise ValueError("Too much extracted text")
        if text:
            pages.append({"page": number, "text": text})
    if not pages:
        raise ValueError("PDF contains no extractable text")
    return pages


if __name__ == "__main__":
    if sys.platform != "win32":
        import resource

        limit = (768 if os.getenv("RAG_ENABLED") == "true" else 256) * 1024**2
        resource.setrlimit(resource.RLIMIT_AS, (limit, limit))
        resource.setrlimit(resource.RLIMIT_CPU, (4, 4))
    try:
        print(json.dumps(extract(sys.stdin.buffer.read(240_001))))
    except Exception:
        sys.exit(1)
