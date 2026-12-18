FROM python:3.12-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc libpq-dev \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY shared/ ./shared/
COPY inventory_service/ ./inventory_service/

EXPOSE 8003
CMD ["uvicorn", "inventory_service.main:app", "--host", "0.0.0.0", "--port", "8003", "--app-dir", "/app"]
