FROM eclipse-temurin:25-jdk AS adapter-build
WORKDIR /src
COPY adapter/ adapter/
COPY spec/v0.1/ spec/v0.1/
COPY minds/core/build-palette.json minds/core/build-palette.json
RUN cd adapter && chmod +x gradlew && ./gradlew --no-daemon --max-workers=2 jar -x test

FROM node:22-bookworm-slim AS sidecar
WORKDIR /app
COPY LICENSE ./LICENSE
COPY spec/v0.1/ spec/v0.1/
COPY sdk/js/ sdk/js/
COPY driver/package.json driver/package-lock.json driver/.npmrc driver/
COPY driver/bin/gen-types.mjs driver/bin/gen-types.mjs
COPY driver/src/ driver/src/
COPY minds/ minds/
COPY packs/demo-town/ packs/demo-town/
COPY examples/quickstart-sidecar.mjs examples/quickstart-sidecar.mjs
RUN npm --prefix driver ci --omit=dev --no-audit --no-fund
# minds/ resolves its own dependencies (villager reply validation).
RUN npm --prefix minds ci --omit=dev --ignore-scripts --no-audit --no-fund
RUN mkdir -m 700 /home/node/.craftmax-text-safety /usage && chown node:node /home/node/.craftmax-text-safety /usage
ENV HOME=/home/node
ENV CRAFTMAX_USAGE_LOG=/usage/llm-usage.jsonl
USER node
CMD ["node", "examples/quickstart-sidecar.mjs"]

FROM itzg/minecraft-server:java25 AS paper
COPY --from=adapter-build /src/adapter/build/libs/craftmax-adapter.jar /plugins/craftmax-adapter.jar
COPY demo/quickstart-config.yml /plugins/CraftmaxAdapter/config.yml
