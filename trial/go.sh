set -e
D=$(mktemp -d); tar -xzf trial/old.tgz -C $D; ln -s $PWD/node_modules $D/node_modules
uptime
[ "$1" = old ] && bun trial/run.ts $D old $2 "" "$3" print || bun trial/run.ts $PWD new-$1 $2 $1 "$3" print
