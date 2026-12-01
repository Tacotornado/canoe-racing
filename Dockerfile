FROM python:3.14-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    APP_HOST=0.0.0.0 \
    PORT=8000 \
    DATABASE_PATH=/app/data/captures.sqlite3

COPY app.py contract.py migrate.py storage.py ./
COPY migrations ./migrations
COPY web ./web

RUN addgroup --system app && adduser --system --ingroup app app \
    && mkdir -p /app/data \
    && chown -R app:app /app

USER app
EXPOSE 8000
CMD ["sh", "-c", "python migrate.py && exec python app.py"]
