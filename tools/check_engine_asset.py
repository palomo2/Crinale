"""Verifica che app/js/engine_loops.js contenga data-URI OGG validi per ogni chiave."""
import base64
import re
from pathlib import Path

JS = Path(__file__).resolve().parents[1] / "app" / "js" / "engine_loops.js"
t = JS.read_text(encoding="utf-8")
keys = re.findall(r"(\w+):\s*'(data:audio/ogg;base64,[^']+)'", t)
assert keys, "nessuna chiave trovata nel js"
for key, m in keys:
    b = base64.b64decode(m.split(",", 1)[1])
    assert b[:4] == b"OggS", f"'{key}' non è un ogg valido"
    print(f"{key}: ogg ok, {len(b)/1024:.0f} KB")
print("OK")