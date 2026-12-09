// Reproduce every native-evidence line reported by GitGuardian incident 42747904.
// No detector substring or incident-disposition access is claimed. These precise
// reported lines contain a source path and its proven SHA256, not a credential.
// Do not suppress checks or rewrite historical evidence to hide this finding.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('../../',import.meta.url));
const show=ref=>execFileSync('git',['show',ref],{cwd});
const path='adapter/src/main/java/com/softmax/craftmax/adapter/wire/TokenFile.java';
const cases=[
 ['32c5a72cfa5142ead852f072c9c3690cbb95886b','native-holder-completion-paper.json',173],
 ['b5b8e11ff2d81bc7c8f71830dfd03e130853f6e6','native-block-entity-paper.json',188],
 ['02a737141acd587ba2bec030552303d1d5c69281','native-resume-consumer-paper.json',189],
 ['f73d0dce44fb8efa77bfd9e129615f325ac88838','native-grouped-consumer-paper.json',190],
 ['4510fd775c0d7a95ca19120eee3ddd6e55b88e96','native-atomic-address-imposter-paper.json',199],
 ['e80e8f0826f11d4cdab1c782fccf4368cf45a3ce','native-instruction-lifecycle-paper.json',205],
 ['e6ab2a13fbb9b96fe798911d68a1d189bfb261d3','native-static-interpretation-paper.json',209],
 ['bafe3dd0c5518fd5a4a5d9496925c406c9e69363','native-language-table-paper.json',222],
 ['937eb014bc719185272c7038062f93731231aab5','native-string-storage-paper.json',253],
 ['7546aa8e525df5ebc29f033012ef7a732e90bee8','native-pdc-string-paper.json',280],
];
for(const [revision,file,line] of cases) test(`reported ${file}:${line} is exactly the recorded source SHA256`,()=>{
 const raw=show(`${revision}:adapter/custody/evidence/${file}`).toString('utf8');
 const hash=createHash('sha256').update(show(`${revision}:${path}`)).digest('hex');
 assert.equal(raw.split('\n')[line-1],`    "${path}": "${hash}",`);
 assert.equal(JSON.parse(raw).sourceSha256[path],hash);
});
