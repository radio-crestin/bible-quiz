D=$(mktemp -d); tar -xzf trial/old.tgz -C $D; ln -s $PWD/node_modules $D/node_modules; uptime
echo "==== OLD"; bun trial/run.ts $D old 3 "" ""; echo "==== NEW"; bun trial/run.ts $PWD new 3 "" ""; rm -rf $D; bun trial/judge.ts; uptime
