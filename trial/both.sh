D=$(mktemp -d); tar -xzf trial/old.tgz -C $D; ln -s $PWD/node_modules $D/node_modules; uptime
echo "==== OLD"; bun trial/run.ts $D old 1 "" "" > $D/a; echo "==== NEW" > $D/n; bun trial/run.ts $PWD new 2 none,none "" print > $D/b
cat $D/a; grep -v "^- " $D/b | grep -v "^places\|^fits\|^##\|^$"; grep -A18 "^## \(sf\|Anul\|Moise, p\|cum să\|Tihic\|Harvest\)" $D/b | cut -c1-150; rm -rf $D
