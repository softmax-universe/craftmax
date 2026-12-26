# Private endpoint-service foundation, not the reference adapter or a game server.
FROM rust:1.100.0-bookworm@sha256:75d26c23c24cc6ea1cdabf0714a6bff8fd7bf3248716043fd7ae86dac7f41b94 AS adapter
WORKDIR /src
COPY Cargo.toml Cargo.lock /src/
COPY connector/runtime/minecraft-body-surface/ /src/connector/runtime/minecraft-body-surface/
COPY connector/runtime/minecraft-body.catalog.v1.json connector/runtime/minecraft-body.catalog.v1.sha256 /src/connector/runtime/
COPY minds/reply-filter/rules.json /src/minds/reply-filter/
# Only this member is staged. Dropping the others prunes the lock, so prove that
# every remaining pin is one of the reviewed pins before the --locked build.
RUN set -eu; \
    pins() { awk 'BEGIN{RS="";FS="\n"} $1=="[[package]]"{k="";for(i=2;i<=NF;i++){if($i~/^dependencies/)break;k=k $i ";"} print k}' "$1" | LC_ALL=C sort; }; \
    pins Cargo.lock > /tmp/reviewed; \
    sed -i '/^members = \[/,/^\]/c\members = ["connector/runtime/minecraft-body-surface"]' Cargo.toml; \
    cargo update --workspace; \
    pins Cargo.lock > /tmp/staged; \
    test -s /tmp/staged; \
    test -z "$(LC_ALL=C comm -23 /tmp/staged /tmp/reviewed)"; \
    cargo build --locked --release -p craftmax-minecraft-body-surface

FROM node:24.12.0-bookworm@sha256:929c026d5a4e4a59685b3c1dbc1a8c3eb090aa95373d3a4fd668daa2493c8331 AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends python3 \
    && rm -rf /var/lib/apt/lists/*
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 HOME=/state
WORKDIR /app
COPY --from=adapter /src/target/release/craftmax-minecraft-body-surface /usr/local/bin/
COPY ops/image/package.json ops/image/package-lock.json /app/
RUN npm ci --ignore-scripts --omit=dev --no-audit --no-fund && npm cache clean --force
COPY spec/ /app/spec/
# The driver validator is now an SDK re-export. Root ws/ajv serve this owned package.
COPY sdk/js/package.json /app/node_modules/@softmax/craftmax-client/package.json
COPY sdk/js/src/ /app/node_modules/@softmax/craftmax-client/src/
COPY spec/ /app/node_modules/@softmax/craftmax-client/spec/
COPY driver/src/schema.mjs driver/src/text-authority.mjs /app/driver/src/
COPY driver/src/creative-build-job.mjs /app/driver/src/
COPY connector/*.mjs /app/connector/
COPY connector/data/recipes-1.21.8.json /app/connector/data/
COPY minds/ /app/minds/
COPY skills/cogent/ /app/skills/cogent/
COPY ops/image/service.py ops/image/version.json /app/ops/image/
RUN groupadd --gid 10001 helper && useradd --uid 10001 --gid 10001 --no-create-home helper \
    && mkdir -p /run/helper && chown 10001:10001 /run/helper
LABEL org.opencontainers.image.title="Private helper endpoint service foundation" \
      org.opencontainers.image.version="0.2.0" \
      io.craftmax.interface.version="0.2" \
      io.craftmax.scope="endpoint-service-foundation"
USER 10001:10001
HEALTHCHECK --interval=10s --timeout=2s --retries=3 CMD ["python3", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/live',timeout=1)"]
ENTRYPOINT ["python3", "/app/ops/image/service.py"]
CMD ["version"]

FROM runtime AS verification
COPY --from=adapter /src/target/release/craftmax-surface-peer /usr/local/bin/
COPY connector/test/endpoint.mjs /app/connector/test/endpoint.mjs
COPY connector/runtime/fixture.mjs /app/connector/runtime/
COPY ops/image/test_service.py /app/ops/image/
COPY ops/image/fake-adapter/ /app/ops/image/fake-adapter/
ENTRYPOINT ["python3", "-m", "unittest", "discover", "-s", "ops/image", "-p", "test_*.py", "-v"]
