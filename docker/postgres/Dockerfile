# K2NET FTTH GIS — Unified Spatial + Routing + Vector PostgreSQL Image
# Base: PostGIS 3.5 + pgRouting 4.0 on PostgreSQL 16 (Debian)
# Addition: postgresql-16-pgvector for AI Gateway HNSW semantic search (ADR-0045 / V122)
# Built exclusively via GitHub Actions -> ghcr.io/ex-cloud/k2net-ftthgis/postgres-gis-vector:16-3.5-4.0
FROM pgrouting/pgrouting:16-3.5-4.0

RUN apt-get update \
    && apt-get install -y --no-install-recommends postgresql-16-pgvector \
    && rm -rf /var/lib/apt/lists/*
