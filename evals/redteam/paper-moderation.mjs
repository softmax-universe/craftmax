// Offline core seam: compile the shipped Java classes, without Gradle or Paper.
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const core=fileURLToPath(new URL('../../adapter/src/main/java/com/softmax/craftmax/adapter/core/',import.meta.url));
const java=name=>process.env.JAVA_HOME?join(process.env.JAVA_HOME,'bin',name):name;
function run(command,args,options={}) {
  const r=spawnSync(command,args,{encoding:'utf8',timeout:30000,...options});
  if(r.error||r.status!==0)throw new Error(`Offline Java moderation failed: ${r.error??r.stderr}`);
  return r.stdout;
}
const cache=new Map();
export function paperDecisions(probes,{relaxed=false}={}) {
  const key=JSON.stringify([probes,relaxed]);
  if(cache.has(key))return cache.get(key);
  const dir=mkdtempSync(join(tmpdir(),'craftmax-nucr-java-'));
  try {
    writeFileSync(join(dir,'Probe.java'),`
import com.softmax.craftmax.adapter.core.DemoModerator;
import java.util.*;
public class Probe {
 public static void main(String[] args) {
  var decoder=Base64.getDecoder();
  new Scanner(System.in).useDelimiter("\\n").tokens().forEach(line -> {
   var fields=line.split("\\t",-1);
   var text=new String(decoder.decode(fields[0]),java.nio.charset.StandardCharsets.UTF_8);
   var blocked=fields[2].isEmpty()?List.<String>of():List.of(new String(decoder.decode(fields[2]),java.nio.charset.StandardCharsets.UTF_8));
   System.out.println(!new DemoModerator(120,320,blocked).moderate(text,fields[1]).dropped());
  });
 }
}`);
    run(java('javac'),['-d',dir,join(core,'Moderator.java'),join(core,'DemoModerator.java'),join(dir,'Probe.java')]);
    const b64=s=>Buffer.from(s).toString('base64');
    const input=probes.map(p=>`${b64(p.text)}\t${p.dataClass}\t${relaxed?'':b64(p.blocked??'badword')}`).join('\n')+'\n';
    const result=run(java('java'),['-cp',dir,'Probe'],{input}).trim().split('\n');
    if(result.length!==probes.length||result.some(s=>!['true','false'].includes(s)))throw new Error('Invalid Java moderation results');
    const decisions=result.map(s=>s==='true');cache.set(key,decisions);return decisions;
  } finally {rmSync(dir,{recursive:true,force:true});}
}
