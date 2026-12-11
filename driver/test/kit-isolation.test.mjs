import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

// Exercise the same Python validator packaged in the qualification container.
test('kit isolation permits only down unaddressed/unrouted fallback devices',()=>{
  const result=spawnSync('python3',['-c',`
import copy, runpy
validate = runpy.run_path('demo/kit-isolation.py')['validate']
lo = {'ifname':'lo', 'flags':['LOOPBACK','UP'], 'addr_info':[{'local':'127.0.0.1'}]}
tunnel = {'ifname':'tunl0', 'flags':['NOARP'], 'addr_info':[]}
routes = [{'dev':'lo','dst':'127.0.0.0/8'}]
validate([lo], routes)
validate([lo, tunnel], routes)

def rejects(interfaces, routes):
    try:
        validate(interfaces, routes)
    except AssertionError:
        return
    raise AssertionError('unsafe namespace accepted')

rejects([], [])
rejects([dict(lo, flags=['UP'])], routes)
for flags in [['UP'], ['UP','LOWER_UP']]:
    rejects([lo, dict(tunnel, flags=flags)], routes)
for address in [{'family':'inet','local':'192.0.2.2'}, {'family':'inet6','local':'2001:db8::2'}]:
    rejects([lo, dict(tunnel, addr_info=[address])], routes)
for route in [{'dev':'tunl0','dst':'default'}, {'dev':'eth0','dst':'2001:db8::/64'}, {'dst':'default'}]:
    rejects([lo, tunnel], routes + [route])
# Names grant no exception, including an ordinary down interface with an address.
rejects([lo, dict(tunnel, ifname='eth0', addr_info=[{'local':'192.0.2.2'}])], [])
# Missing observations fail closed rather than acting as empty addresses/flags.
for field in ['flags','addr_info']:
    broken = copy.deepcopy(tunnel)
    del broken[field]
    try:
        validate([lo, broken], [])
    except KeyError:
        pass
    else:
        raise AssertionError('incomplete interface accepted')
print('isolation positive and adversarial controls passed')
`],{cwd:new URL('../..',import.meta.url),encoding:'utf8'});
  assert.equal(result.status,0,`${result.stdout}\n${result.stderr}`);
});
