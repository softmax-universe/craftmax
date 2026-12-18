# Harbor builds with this directory as context. Immutable fixture source includes
# checksum-pinned Paper 26.4-53, ViaProxy 3.5.0 and Temurin 25 in demo/*.sh.
FROM node:24.12.0-bookworm@sha256:929c026d5a4e4a59685b3c1dbc1a8c3eb090aa95373d3a4fd668daa2493c8331
RUN apt-get update && apt-get install -y --no-install-recommends git python3 ca-certificates \
    && rm -rf /var/lib/apt/lists/*
RUN git clone https://github.com/softmax-universe/craftmax.git /opt/craftmax \
    && cd /opt/craftmax && git checkout --detach 065933f19140f32d2aaaf6acf28c8f7bc9ea7588 \
    && npm --prefix driver ci && npm --prefix minds ci && npm --prefix evals ci \
    && export JAVA_HOME="$(demo/jdk.sh home)" \
    && cd adapter && ./gradlew --no-daemon jar
ENV CRAFTMAX_HARBOR_FIXTURE=1 JAVA_TOOL_OPTIONS=-XX:ActiveProcessorCount=2
WORKDIR /opt/craftmax
CMD ["sleep", "infinity"]
