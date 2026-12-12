#!/bin/sh
set -e
export NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost
env -u HTTP_PROXY -u HTTPS_PROXY -u ALL_PROXY nohup node server/relay/dist/index.js --port=7778 --data=/tmp/ow-relay-data.json > /tmp/ow-relay2.log 2>&1 &
RELAY_PID=$!
sleep 0.5
mkdir -p /tmp/ow-torznab-fixture /tmp/ow-torznab-out
printf 'demo weights\n' > /tmp/ow-torznab-fixture/README.md
head -c 65536 /dev/urandom > /tmp/ow-torznab-fixture/model.gguf
node apps/cli/dist/cli.js publish /tmp/ow-torznab-fixture --id openweights/demo-model --title "OpenWeights Demo" --license apache-2.0 --arch llama --quant Q4_K_M --params 8B --nsec 2222222222222222222222222222222222222222222222222222222222222222 --relays ws://127.0.0.1:7778 --out /tmp/ow-torznab-out > /tmp/ow-torznab-publish.json
env -u HTTP_PROXY -u HTTPS_PROXY -u ALL_PROXY nohup node apps/cli/dist/cli.js torznab --port 9118 --relay ws://127.0.0.1:7778 > /tmp/ow-torznab.log 2>&1 &
TORZNAB_PID=$!
sleep 0.8
echo "=== GET /api?t=caps ==="
curl -s "http://127.0.0.1:9118/api?t=caps"
echo
echo "=== GET /api?t=search&q=demo ==="
curl -s "http://127.0.0.1:9118/api?t=search&q=demo"
echo
echo "=== GET /api?t=search&q=demo --json ==="
env -u HTTP_PROXY -u HTTPS_PROXY -u ALL_PROXY node apps/cli/dist/cli.js torznab --port 9119 --relay ws://127.0.0.1:7778 --json > /tmp/ow-torznab-json.log 2>&1 &
TORZNAB_JSON_PID=$!
sleep 0.8
curl -s "http://127.0.0.1:9119/api?t=search&q=demo" | head -30
kill $RELAY_PID $TORZNAB_PID $TORZNAB_JSON_PID 2>/dev/null || true
