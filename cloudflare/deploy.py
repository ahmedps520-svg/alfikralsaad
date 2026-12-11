#!/usr/bin/env python3
"""Deploy the الفكر الصاعد API to Cloudflare Workers (free plan).

    CF_API_TOKEN=…  python3 cloudflare/deploy.py            # upload code + settings
    CF_API_TOKEN=…  python3 cloudflare/deploy.py --secrets secrets.json   # also set secrets

The Worker runs cloudflare/worker.js with the shared business logic from
forgebase/functions/api/index.js (uploaded as api.js). Secrets (PIN_KEY, FILE_KEY,
EMAIL_API_KEY, EMAIL_FROM_ADDRESS) are never stored in this repository; they are set
once with --secrets from a local file and kept by Cloudflare across later deploys.
"""
import json, os, sys, urllib.request, uuid

ACCOUNT = os.environ.get('CF_ACCOUNT_ID', 'a311e9804ed4ec005b62311f556ba2c6')
SCRIPT = 'api'
D1_ID = '871dad5b-5846-419b-bdb0-72b8ce09c11e'
R2_BUCKET = 'alfikr-files'
VARS = {
    'PUBLIC_URL': 'https://api.alfikr.workers.dev',
    'ALLOWED_ORIGINS': 'https://ahmedps520-svg.github.io,https://projects.mamar.site',
    'HASH_ITER': '10000',  # Workers allow at most 100,000 PBKDF2 iterations; the free plan has ~10 ms CPU
    'FORGEBASE_URL': 'https://api.forgebase.art/p/eavvmysvbnldzaevrtki',  # email delivery only
}
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOKEN = os.environ.get('CF_API_TOKEN', '')
BASE = f'https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}/workers/scripts/{SCRIPT}'


def req(method, url, data=None, ctype='application/json'):
    body = data if isinstance(data, (bytes, type(None))) else json.dumps(data).encode()
    r = urllib.request.Request(url, data=body, method=method, headers={'Authorization': f'Bearer {TOKEN}', 'Content-Type': ctype})
    try:
        with urllib.request.urlopen(r, timeout=60) as res:
            return json.load(res)
    except urllib.error.HTTPError as e:
        sys.exit(f'{method} {url} -> {e.code}: {e.read().decode()[:800]}')


def deploy():
    read = lambda p: open(os.path.join(ROOT, p), 'rb').read()
    meta = {
        'main_module': 'worker.js',
        'compatibility_date': '2025-09-01',
        'compatibility_flags': ['nodejs_compat'],
        'bindings': [
            {'type': 'd1', 'name': 'DB', 'id': D1_ID},
            {'type': 'r2_bucket', 'name': 'FILES', 'bucket_name': R2_BUCKET},
            *({'type': 'plain_text', 'name': k, 'text': v} for k, v in VARS.items()),
        ],
        'keep_bindings': ['secret_text'],
        'observability': {'enabled': True},
    }
    parts = [
        ('metadata', 'metadata.json', 'application/json', json.dumps(meta).encode()),
        ('worker.js', 'worker.js', 'application/javascript+module', read('cloudflare/worker.js')),
        ('api.js', 'api.js', 'application/javascript+module', read('forgebase/functions/api/index.js')),
    ]
    b = uuid.uuid4().hex
    body = b''.join(
        f'--{b}\r\nContent-Disposition: form-data; name="{n}"; filename="{f}"\r\nContent-Type: {t}\r\n\r\n'.encode() + c + b'\r\n'
        for n, f, t, c in parts) + f'--{b}--\r\n'.encode()
    r = req('PUT', BASE, body, f'multipart/form-data; boundary={b}')
    print('deployed', r['result'].get('id'), r['result'].get('modified_on'))
    req('POST', BASE + '/subdomain', {'enabled': True, 'previews_enabled': False})
    print('live at', VARS['PUBLIC_URL'])


def set_secrets(path):
    for k, v in json.load(open(path)).items():
        req('PUT', BASE + '/secrets', {'name': k, 'text': v, 'type': 'secret_text'})
        print('secret set:', k)


if __name__ == '__main__':
    if not TOKEN:
        sys.exit('Set CF_API_TOKEN')
    deploy()
    if '--secrets' in sys.argv:
        set_secrets(sys.argv[sys.argv.index('--secrets') + 1])
