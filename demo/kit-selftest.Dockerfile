# Internal qualification fixture only; never included in the conformance archive.
# Official multi-platform index verified from registry-1.docker.io, 2026-12-14.
FROM node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070 AS build
RUN apt-get update && apt-get install -y --no-install-recommends python3 ca-certificates curl unzip && rm -rf /var/lib/apt/lists/*
WORKDIR /source
COPY adapter adapter
COPY spec spec
COPY minds/core/build-palette.json minds/core/build-palette.json
COPY demo/jdk.sh demo/server.sh demo/mesh.sh demo/validate-bind.py demo/
RUN demo/jdk.sh home > /jdk-home
RUN JAVA_HOME="$(cat /jdk-home)" adapter/gradlew -p adapter --no-daemon jar -x test && \
    mkdir /jars && cp adapter/build/libs/*.jar /jars/
# Disable exactly the unsupported-version rejection; no runtime mutation switch.
RUN python3 -c 'from pathlib import Path; p=Path("adapter/src/main/java/com/softmax/craftmax/adapter/wire/Endpoint.java"); s=p.read_text(); old="if (!h.version().equals(Schemas.VERSION)) {"; assert s.count(old)==1; p.write_text(s.replace(old,"if (false && !h.version().equals(Schemas.VERSION)) {"))'
RUN JAVA_HOME="$(cat /jdk-home)" adapter/gradlew -p adapter --no-daemon jar -x test && \
    cp adapter/build/libs/craftmax-adapter.jar /jars/version-check-disabled.jar
# Acquire Paper's server/libraries/remapping assets while networking is available.
RUN ADAPTER_JAR=/jars/craftmax-adapter.jar demo/server.sh up && demo/server.sh down && \
    mkdir /paper-assets && \
    for name in libraries versions cache; do \
      if [ -d "/root/.cache/craftmax/server/paper/$name" ]; then cp -a "/root/.cache/craftmax/server/paper/$name" /paper-assets/; fi; \
    done && rm -rf /root/.cache/craftmax/server
# Resolve Velocity and its runtime assets before disabling external networking.
RUN ADAPTER_JAR=/jars/craftmax-adapter.jar CRAFTMAX_STATE=/warm-mesh demo/server.sh up --mesh && \
    CRAFTMAX_STATE=/warm-mesh demo/server.sh down --mesh && rm -rf /warm-mesh

# Official multi-platform index verified from registry-1.docker.io, 2026-12-14.
FROM node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070
LABEL org.craftmax.qualification.base="sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070"
# Runtime has --network none and copied JDK/Paper/Velocity caches; curl is build-only.
# Apply available distro security fixes inherited from the pinned base too.
# Installing fixture packages alone leaves already-installed libc/util-linux stale.
RUN apt-get update && apt-get upgrade -y --no-install-recommends && \
    apt-get install -y --no-install-recommends python3 ca-certificates iproute2 && \
    rm -rf /var/lib/apt/lists/*
COPY --from=build /root/.cache/craftmax /root/.cache/craftmax
COPY --from=build /jars /fixture/jars
COPY --from=build /jars/craftmax-protection-fixture.jar /fixture/adapter/build/libs/craftmax-protection-fixture.jar
COPY --from=build /paper-assets /fixture/paper-assets
COPY demo/jdk.sh demo/server.sh demo/mesh.sh demo/validate-bind.py /fixture/demo/
COPY demo/kit-selftest-run.sh demo/kit-isolation.py demo/kit-selftest-verify.mjs demo/kit-shards.mjs /fixture/
COPY dist/craftmax-conformance-0.1.0.tar.gz /tmp/kit.tar.gz
RUN mkdir /kit && tar -xzf /tmp/kit.tar.gz --strip-components=1 -C /kit && rm /tmp/kit.tar.gz && \
    npm --prefix /kit/driver ci --omit=dev --ignore-scripts --no-audit --no-fund && \
    rm -rf /usr/local/lib/node_modules/npm && rm -f /usr/local/bin/npm /usr/local/bin/npx
# The extracted kit executes JavaScript directly; no compiler or package installer
# runs during offline qualification. Keep all locked production dependencies.
WORKDIR /kit
ENTRYPOINT ["bash", "/fixture/kit-selftest-run.sh"]
