FROM node:22.16.0-bookworm-slim
# Build context is the repository root, not this environment directory.
WORKDIR /opt/craftmax
COPY evals/jobs/small-saved-score.mjs evals/jobs/small-saved-tasks.json ./evals/jobs/
COPY evals/harbor/collect-killed/ ./evals/harbor/collect-killed/
CMD ["sleep", "infinity"]
