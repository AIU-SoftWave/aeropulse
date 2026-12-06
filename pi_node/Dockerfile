FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt /app/requirements.txt

RUN pip install --no-cache-dir -r /app/requirements.txt \
    && useradd --create-home --shell /bin/bash aeropulse \
    && chown -R aeropulse:aeropulse /app

COPY --chown=aeropulse:aeropulse . /app/pi_node

ENV PYTHONPATH=/app

USER aeropulse

CMD ["python", "-m", "pi_node.main"]
