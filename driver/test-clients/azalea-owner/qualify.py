import os, pathlib, socket, subprocess, time, hashlib
root=pathlib.Path(__file__).resolve().parents[3]
import tempfile
scratch=pathlib.Path(os.environ.get('TMPDIR') or root/'driver/test-clients/azalea-owner/target/qualification')
scratch.mkdir(parents=True, exist_ok=True)
workspace=tempfile.TemporaryDirectory(prefix='scripted-owner-', dir=scratch)
work=pathlib.Path(workspace.name)
jar=pathlib.Path(os.environ['AZALEA_PAPER_JAR']).resolve()
assert hashlib.sha256(jar.read_bytes()).hexdigest()=='8de7c52c3b02403503d16fac58003f1efef7dd7a0256786843927fa92ee57f1e'
def port():
 with socket.socket() as s:s.bind(('127.0.0.1',0));return s.getsockname()[1]
mc,rc=port(),port();password=os.urandom(20).hex()
(work/'eula.txt').write_text('eula=true\n')
(work/'server.properties').write_text(f'server-ip=127.0.0.1\nserver-port={mc}\nonline-mode=false\nenforce-secure-profile=false\nlevel-type=minecraft:flat\nspawn-protection=0\nview-distance=2\nsimulation-distance=2\nenable-rcon=true\nrcon.port={rc}\nrcon.password={password}\nbroadcast-rcon-to-ops=false\n')
java=os.environ['AZALEA_JAVA']
log=open(work/'paper.log','w')
p=subprocess.Popen([java,'-XX:ActiveProcessorCount=2','-Xms256M','-Xmx1G','-jar',str(jar),'--nogui'],cwd=work,stdin=subprocess.PIPE,stdout=log,stderr=subprocess.STDOUT,text=True)
try:
 end=time.monotonic()+180
 while 'Done (' not in (work/'paper.log').read_text():
  assert p.poll() is None,'Paper stopped: '+(work/'paper.log').read_text()[-3000:]
  assert time.monotonic()<end,'Paper startup timed out'
  time.sleep(.25)
 env={**os.environ,'MC_HOST':'127.0.0.1','MC_PORT':str(mc),'RCON_PORT':str(rc),'RCON_PASSWORD':password,'AZALEA_OWNER_BIN':str(root/'driver/test-clients/azalea-owner/target/debug/craftmax-azalea-owner')}
 for client in ['azalea','mineflayer']:
  print('QUALIFY',client,'Paper 1.21.8 build 60',flush=True)
  result=subprocess.run(['npm','--prefix','driver','run','conformance','--','--suite','owner'],cwd=root,env={**env,'OWNER_CLIENT':client},timeout=90)
  print('RESULT',client,result.returncode,flush=True)
  if result.returncode: raise SystemExit(result.returncode)
finally:
 if p.poll() is None:
  assert p.stdin is not None
  p.stdin.write('stop\n');p.stdin.flush()
  try:p.wait(timeout=30)
  except subprocess.TimeoutExpired:p.terminate();p.wait(timeout=10)
 log.close()
 workspace.cleanup()
