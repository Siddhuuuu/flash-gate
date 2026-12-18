FROM python:3.12-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc libpq-dev \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY shared/ ./shared/
COPY admission_service/ ./admission_service/

EXPOSE 8002
CMD ["uvicorn", "admission_service.main:app", "--host", "0.0.0.0", "--port", "8002", "--app-dir", "/app"]
