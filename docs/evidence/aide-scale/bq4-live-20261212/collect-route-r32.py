"""Read-only subscription route evidence; never exports account IDs or keys."""
import collections
import datetime
import json
import os
import pathlib
import urllib.request

base = os.environ['HERMES_POOL_LLM_BASE_URL'].rstrip('/')
headers = {'Authorization': 'Bearer ' + os.environ['POOL_LLM_API_KEY']}
def get(path):
    with urllib.request.urlopen(urllib.request.Request(base + path, headers=headers), timeout=20) as response:
        return json.load(response)

models = get('/v1/models')
health = get('/v1/accounts/health')
accounts = [a for a in health['accounts'] if a['provider'] == 'anthropic']
result = {
    'collectedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
    'operation': 'read-only models and account health; zero inference calls',
    'models': [{'id': m['id'], 'owned_by': m['owned_by']} for m in models['data']],
    'anthropic': {
        'total': len(accounts),
        'statusCounts': dict(collections.Counter(a['effective_status'] for a in accounts)),
        'billingCounts': dict(collections.Counter(a['billing_kind'] for a in accounts)),
        'healthy': health['providers']['anthropic']['healthy_accounts'],
        'activeModelCooldownAccounts': sum(bool(a['model_cooldowns']) for a in accounts),
        'pausedAccounts': sum(a['paused_until'] is not None for a in accounts),
        'quotaHeadroomPositiveAccounts': sum(a['headroom_pct'] > 0 for a in accounts),
    },
    'candidateCalls': 0,
    'calibrationCalls': 0,
    'quality': None,
}
path = pathlib.Path(__file__).with_name('route-health-r32.json')
path.write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps(result, indent=2))
