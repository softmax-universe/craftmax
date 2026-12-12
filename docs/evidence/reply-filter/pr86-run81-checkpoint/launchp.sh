#!/usr/bin/env bash
n=$1; ids=$2
set -a; . /tmp/hermes-work/967c177c-e887-4f58-8dfa-bb83c70400ce/env-$n.sh; set +a
export JAVA_HOME=/tmp/hermes-work/967c177c-e887-4f58-8dfa-bb83c70400ce/.cache/craftmax/jdk/21.0.13.1_2/jdk-21.0.13.1+2 CRAFTMAX_FILL_AREA=true ONLY_PAIRS=$ids CAPTURE_FILE=full35-$n.jsonl
cd /tmp/hermes-work/967c177c-e887-4f58-8dfa-bb83c70400ce/work && exec node capture-pairs.mjs
