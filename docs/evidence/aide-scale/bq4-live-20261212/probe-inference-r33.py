"""Fixed minimal diagnostic; never prints keys or raw provider bodies."""
import json, os, urllib.request, urllib.error
body = json.dumps({'model':'claude-sonnet-5-5','max_tokens':1500,
    'messages':[{'role':'user','content':'Reply OK'}]}).encode()
request = urllib.request.Request('https://api.anthropic.com/v1/messages', data=body,
    headers={'x-api-key':os.environ['ANTHROPIC_API_KEY'],
             'anthropic-version':'2023-06-01','content-type':'application/json'})
try:
    with urllib.request.urlopen(request, timeout=30) as response:
        data=json.load(response)
        print(json.dumps({'status':response.status,'usage':data.get('usage')}))
except urllib.error.HTTPError as error:
    data=json.loads(error.read())
    message=data.get('error',{}).get('message','').lower()
    print(json.dumps({'status':error.code,'type':data.get('error',{}).get('type'),
        'classification':'credit-balance' if 'credit balance' in message else 'other'}))
