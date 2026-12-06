#!/bin/bash
set -euo pipefail
cd /home/ubuntu/craftmax
exec > >(tee -a /home/ubuntu/workload.log) 2>&1
upload() {
 status=$?
 printf '{"exit":%s,"time":"%s"}\n' "$status" "$(date -u +%FT%TZ)" > /home/ubuntu/state.json
 curl --max-time 30 --retry 2 -fsS -X PUT --data-binary @/home/ubuntu/workload.log http://127.0.0.1:18766/workload.log || true
 curl --max-time 30 --retry 2 -fsS -X PUT --data-binary @/home/ubuntu/state.json http://127.0.0.1:18766/state.json || true
}
trap upload EXIT
trap 'exit 143' TERM
export PATH=/usr/local/bin:/usr/bin:/bin HOME=/home/ubuntu
npm --prefix driver ci
npm --prefix evals ci
npm --prefix minds ci --ignore-scripts --no-audit --no-fund
npm --prefix ../aide-harness ci --ignore-scripts --no-audit --no-fund
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon test jar)
mkdir -p /home/ubuntu/scale-tmp
sudo systemd-run --unit=craftmax-aide-measurement --uid=ubuntu \
 --property=CPUAccounting=yes --property=MemoryAccounting=yes --property=RuntimeMaxSec=4800 \
 --working-directory=/home/ubuntu/craftmax --setenv=HOME=/home/ubuntu \
 --setenv=PATH=/usr/local/bin:/usr/bin:/bin --setenv=TMPDIR=/home/ubuntu/scale-tmp \
 --wait --pipe /bin/bash /home/ubuntu/reproduce-isolated.sh /home/ubuntu/measurement
