#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
i="$1"
export CRAFTMAX_STATE="$PWD/paper-$i" MC_HOST=127.0.0.1 BIND=127.0.0.1
export MC_PORT=$((29100+i*100)) RCON_PORT=$((29110+i*100)) ADAPTER_PORT=$((29115+i*100))
export JAVA=/usr/lib/jvm/java-21-openjdk-amd64/bin/java JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64
export PAPER_XMX=1G CRAFTMAX_FILL_AREA=true CRAFTMAX_POSITIVE_PROGRESS=1
export JAVA_TOOL_OPTIONS=-XX:ActiveProcessorCount=2
export BORDER_BASE_PORT=$((45000+i*100))
trap 'bash craftmax/demo/server.sh down > "cleanup-$i.log" 2>&1' EXIT
bash craftmax/demo/server.sh up
eval "$(bash craftmax/demo/server.sh env)"
node capture.mjs "$i"
