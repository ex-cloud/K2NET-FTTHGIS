# K2NET FTTH GIS — Unified Spatial + Routing + Vector PostgreSQL Image
# Base: PostGIS 3.5 + pgRouting 4.0 on PostgreSQL 16 (Debian bullseye)
# Addition: postgresql-16-pgvector (0.8.6) from PGDG archive for AI Gateway HNSW (ADR-0045 / V122)
# Built exclusively via GitHub Actions -> ghcr.io/ex-cloud/k2net-ftthgis/postgres-gis-vector:16-3.5-4.0
FROM pgrouting/pgrouting:16-3.5-4.0

RUN sed -i 's|http://apt.postgresql.org/pub/repos/apt/|https://apt-archive.postgresql.org/pub/repos/apt/|g' /etc/apt/sources.list.d/pgdg.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends postgresql-16-pgvector \
    && test -f /usr/lib/postgresql/16/lib/vector.so \
    && rm -rf /var/lib/apt/lists/*
