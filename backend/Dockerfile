FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt /app/requirements.txt

RUN pip install --no-cache-dir -r /app/requirements.txt \
    && useradd --create-home --shell /bin/bash aeropulse \
    && mkdir -p /app/data \
    && chown -R aeropulse:aeropulse /app

COPY --chown=aeropulse:aeropulse . /app/backend

EXPOSE 8080

USER aeropulse

CMD ["uvicorn", "backend.app:app", "--host", "0.0.0.0", "--port", "8080"]
