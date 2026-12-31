for c in 7 13; do echo "=== $c"; TRIAL_CHUNK=$c bun trial/run.ts $PWD new 3 none,none "$1" | cut -c1-150; bun trial/judge.ts new | cut -c1-190; done
