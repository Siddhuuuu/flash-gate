FROM python:3.12-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc libpq-dev \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY shared/ ./shared/
COPY payment_service/ ./payment_service/

EXPOSE 8005
CMD ["uvicorn", "payment_service.main:app", "--host", "0.0.0.0", "--port", "8005", "--app-dir", "/app"]
