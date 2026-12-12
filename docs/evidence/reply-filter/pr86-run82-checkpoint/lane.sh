#!/usr/bin/env bash
# usage: lane.sh name port-base env... ; runs from craftmax
n=$1; b=$2; shift 2
export JAVA_HOME=/tmp/hermes-work/6d75610b-bad3-4c94-a95c-414aac4d3579/work/../.cache/craftmax/jdk/21.0.13.1_2/jdk-21.0.13.1+2
export JAVA_HOME=$(cd $JAVA_HOME && pwd); export PATH=$JAVA_HOME/bin:$PATH JAVA=$JAVA_HOME/bin/java
export CRAFTMAX_STATE=/tmp/hermes-work/6d75610b-bad3-4c94-a95c-414aac4d3579/work/paper-$n MC_PORT=$b RCON_PORT=$((b+10)) ADAPTER_PORT=$((b+15)) CRAFTMAX_FILL_AREA=true CRAFTMAX_MAX_HELPERS_PER_OWNER=2 CAPTURE_FILE=full35-$n.jsonl
cd /tmp/hermes-work/6d75610b-bad3-4c94-a95c-414aac4d3579/work/craftmax
demo/server.sh up || exit 9
eval "$(demo/server.sh env)"
env "$@" node ../capture-full.mjs > ../progress-$n.log 2>&1
echo lane-exit=$? >> ../progress-$n.log
demo/server.sh down
