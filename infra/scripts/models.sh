#!/bin/sh
# Download the models (first deploy only, ~4 GB) and load them into memory, so the first
# phrase does not wait ~30 s. Run on the server from infra/; deploy.sh calls it.
set -eu

LLM_MODEL="${LLM_MODEL:-qwen3:4b}"
STT_MODEL="${STT_MODEL:-Systran/faster-whisper-small}"

docker compose exec -T ollama ollama pull "$LLM_MODEL" >/dev/null
echo "LLM $LLM_MODEL ready"

# The api container can reach both services by name; it has Python but not curl.
docker compose exec -T api python - "$LLM_MODEL" "$STT_MODEL" <<'PY'
import json, sys, time, urllib.request

llm, stt = sys.argv[1], sys.argv[2]

def post(url, body=None, timeout=900):
    data = json.dumps(body).encode() if body is not None else b""
    req = urllib.request.Request(url, data, {"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()

for attempt in range(30):  # whisper takes a few seconds to start
    try:
        post(f"http://whisper:8000/v1/models/{stt}")
        break
    except OSError:
        time.sleep(2)
else:
    sys.exit("whisper did not start")
print(f"Speech model {stt} ready")

t = time.time()
post("http://ollama:11434/api/chat", {"model": llm, "stream": False, "keep_alive": -1,
     "messages": [{"role": "user", "content": "ok"}], "options": {"num_predict": 1}})
print(f"LLM loaded in {time.time() - t:.0f} s")
PY
