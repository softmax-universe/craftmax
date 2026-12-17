import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const app=()=>readFile(new URL('../App.swift',import.meta.url),'utf8');
const layout=()=>readFile(new URL('../Layout.swift',import.meta.url),'utf8');
const info=()=>readFile(new URL('../Info.plist',import.meta.url),'utf8');

test('native shell loads only loopback HTTP and never bypasses TCC',async()=>{
  const source=await app(),windows=await layout(),plist=await info();
  assert.match(source,/WKWebView/);
  assert.match(source,/--check/);
  assert.doesNotMatch(source,/AXMakeTrusted|private\/var\/db\/TCC|tccutil|csrutil/);
  assert.match(windows,/AXIsProcessTrustedWithOptions/);
  assert.match(windows,/kAXTrustedCheckOptionPrompt/);
  assert.doesNotMatch(windows,/AXMakeTrusted|AXUIElementSetMessagingTimeout/);
  assert.match(plist,/NSAppleEventsUsageDescription|Accessibility/);
  assert.match(await readFile(new URL('../Session.swift',import.meta.url),'utf8'),/127\.0\.0\.1/);
  assert.match(source,/applicationShouldHandleReopen/);
  assert.ok(source.indexOf('--check')<source.indexOf('NSApplication.shared'));
});
