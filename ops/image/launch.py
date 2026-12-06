"""Product entrypoint; retain explicit foundation commands unchanged."""
import json
from pathlib import Path
import os
import sys
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
if sys.argv[1:] == ['version']:
    print((HERE/'product-version.json').read_text().strip())
elif sys.argv[1:] == ['health']:
    # Container health is product readiness, not the foundation's /live endpoint.
    sys.path.insert(0, str(ROOT/'connector/runtime/product'))
    sys.path.insert(0, str(HERE))
    from service import read_private
    from contract import parse_json, validate_config
    from urllib.request import urlopen
    try:
        config = validate_config(parse_json(read_private('/config/service.json', 65536)))
        with urlopen('http://127.0.0.1:'+str(config['health']['port'])+'/ready', timeout=1) as response:
            value = json.load(response)
            if response.status != 200 or value != {'status':'ready','configVersion':2}:
                raise ValueError('unready')
    except Exception:
        sys.exit(1)
elif sys.argv[1:2] == ['product']:
    os.execv(sys.executable, [sys.executable, str(ROOT/'connector/runtime/product/supervisor.py'), *sys.argv[2:]])
else:
    os.execv(sys.executable, [sys.executable, str(HERE/'service.py'), *sys.argv[1:]])
