# Private endpoint-service foundation, not the reference adapter or a game server.
FROM node:24.12.0-bookworm@sha256:929c026d5a4e4a59685b3c1dbc1a8c3eb090aa95373d3a4fd668daa2493c8331 AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/runtime
ENV PATH="/opt/runtime/bin:${PATH}" PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 HOME=/state
WORKDIR /app
COPY connector/runtime/requirements.txt /app/connector/runtime/requirements.txt
RUN pip install --no-cache-dir --require-hashes -r connector/runtime/requirements.txt
COPY ops/image/package.json ops/image/package-lock.json /app/
RUN npm ci --ignore-scripts --omit=dev --no-audit --no-fund && npm cache clean --force
COPY spec/ /app/spec/
# The driver validator is now an SDK re-export. Root ws/ajv serve this owned package.
COPY sdk/js/package.json /app/node_modules/@softmax/craftmax-client/package.json
COPY sdk/js/src/ /app/node_modules/@softmax/craftmax-client/src/
COPY spec/ /app/node_modules/@softmax/craftmax-client/spec/
COPY driver/src/schema.mjs driver/src/text-authority.mjs /app/driver/src/
COPY connector/*.mjs /app/connector/
COPY connector/runtime/binding.py connector/runtime/runtime_transport.py connector/runtime/endpoint.mjs connector/runtime/upstream.json /app/connector/runtime/
COPY connector/runtime/event_numbers.py connector/runtime/event-numbers.mjs /app/connector/runtime/
COPY connector/runtime/vendor/ /app/connector/runtime/vendor/
COPY connector/runtime/upstream/ /app/connector/runtime/upstream/
COPY minds/ /app/minds/
COPY ops/image/service.py ops/image/version.json /app/ops/image/
RUN groupadd --gid 10001 helper && useradd --uid 10001 --gid 10001 --no-create-home helper \
    && mkdir -p /run/helper && chown 10001:10001 /run/helper
LABEL org.opencontainers.image.title="Private helper endpoint service foundation" \
      org.opencontainers.image.version="0.1.0" \
      io.craftmax.interface.version="0.1" \
      io.craftmax.scope="endpoint-service-foundation"
USER 10001:10001
HEALTHCHECK --interval=10s --timeout=2s --retries=3 CMD ["python3", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/live',timeout=1)"]
ENTRYPOINT ["python3", "/app/ops/image/service.py"]
CMD ["version"]

FROM runtime AS verification
COPY connector/runtime/aide_shim.py connector/runtime/aide_session.py /app/connector/runtime/
COPY connector/test/endpoint.mjs /app/connector/test/endpoint.mjs
COPY connector/runtime/test_*.py connector/runtime/fixture.mjs /app/connector/runtime/
COPY connector/runtime/numbers_ws_fixture.mjs /app/connector/runtime/
COPY ops/image/test_service.py /app/ops/image/
ENTRYPOINT ["python3", "-m", "unittest", "discover", "-s", "ops/image", "-p", "test_*.py", "-v"]

# Complete live recorded-job product; the v1 foundation target above is unchanged.
FROM runtime AS product
USER root
RUN apt-get update && apt-get install -y --no-install-recommends bubblewrap git ca-certificates \
    && rm -rf /var/lib/apt/lists/* && mkdir -p /opt/node-compile-cache
COPY product-backend/ /opt/aide/
RUN cd /opt/aide/controller && npm ci --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY connector/runtime/product/ /app/connector/runtime/product/
COPY ops/image/launch.py ops/image/product-version.json /app/ops/image/
LABEL org.opencontainers.image.title="Private recorded helper job service" \
      org.opencontainers.image.version="0.2.0" \
      io.craftmax.scope="recorded-live-product"
USER 10001:10001
HEALTHCHECK --interval=10s --timeout=2s --retries=3 CMD ["python3", "/app/ops/image/launch.py", "health"]
ENTRYPOINT ["python3", "/app/ops/image/launch.py"]
CMD ["version"]
