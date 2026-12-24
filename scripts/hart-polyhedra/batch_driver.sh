#!/bin/bash
# Run finish_convert.py one model at a time with a hard per-model timeout.
cd "$(dirname "$0")/.."
: > batch_timeouts.txt
for f in raw/*/*.vrml; do
  rel="${f#raw/}"; rel="${rel%.vrml}.wrl"
  timeout -k 5 120 python3 -u scripts/finish_convert.py "$rel" >> batch.log 2>&1 || { [ $? -ge 124 ] && echo "$rel" >> batch_timeouts.txt; }
done
echo BATCH_DONE >> batch.log
