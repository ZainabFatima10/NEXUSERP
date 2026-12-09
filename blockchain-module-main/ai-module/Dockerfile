# NEXUS ERP backend (FastAPI). Built by Render (Root Directory =
# blockchain-module-main/ai-module). Works anywhere that sets $PORT, defaults to 8000.

# ── Stage 1: build wheels ─────────────────────────────────────────────────────
# Some dependencies (lru-dict, pulled in by web3 6.x) ship no prebuilt Linux
# wheel for Python 3.12 and must be compiled, which needs gcc. The compiler
# stays in this stage and never reaches the final image.
FROM python:3.12-slim AS builder

ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /build
COPY requirements.txt .
RUN pip wheel --wheel-dir /wheels -r requirements.txt

# ── Stage 2: runtime ──────────────────────────────────────────────────────────
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# libgomp1: OpenMP runtime xgboost needs at import time on slim images.
RUN apt-get update \
 && apt-get install -y --no-install-recommends libgomp1 \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY --from=builder /wheels /wheels
COPY requirements.txt .
RUN pip install --no-index --find-links=/wheels -r requirements.txt \
 && rm -rf /wheels

COPY . .

# Train the forecast models into models/saved/ (the .pkl files are
# gitignored): outage + demand (models/train.py) and inventory demand
# (models/train_inventory.py). Seeded synthetic data, so every build produces
# the same models, made with the exact xgboost/scikit-learn versions that
# serve them. Takes a few seconds. The build fails if training fails.
RUN python data/generate_sample.py && python models/train.py > /tmp/train.log \
 && tail -n 15 /tmp/train.log && test -f models/saved/outage_model.pkl \
 && python data/generate_inventory_ml.py && python models/train_inventory.py > /tmp/train_inv.log \
 && grep -E "MAE|R" /tmp/train_inv.log | tail -n 3 && test -f models/saved/inventory_model.pkl

RUN useradd --create-home appuser && chown -R appuser /app
USER appuser

EXPOSE 8000
# One worker: the free tier has 512 MB RAM, and the APScheduler reminder jobs
# must run in exactly one process.
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1 --proxy-headers --forwarded-allow-ips='*'"]
