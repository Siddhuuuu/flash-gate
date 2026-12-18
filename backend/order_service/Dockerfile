FROM python:3.12-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc libpq-dev \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY shared/ ./shared/
COPY order_service/ ./order_service/

EXPOSE 8004
CMD ["uvicorn", "order_service.main:app", "--host", "0.0.0.0", "--port", "8004", "--app-dir", "/app"]
