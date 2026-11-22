FROM python:3.10-slim-bookworm

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    OMP_NUM_THREADS=1 \
    OPENBLAS_NUM_THREADS=1 \
    MKL_NUM_THREADS=1 \
    MPLCONFIGDIR=/tmp/matplotlib

RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /service
COPY requirements.txt .
# The CPU wheel prevents a transitive GPU runtime from entering the free-tier image.
RUN pip install --index-url https://download.pytorch.org/whl/cpu 'torch==2.14.1+cpu' \
    && pip install -r requirements.txt

COPY app ./app
RUN groupadd --system causallens && useradd --system --gid causallens causallens
USER causallens

EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port \"${PORT:-8000}\" --workers 1"]
