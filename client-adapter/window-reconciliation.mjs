// Fence sequential native clicks on authoritative reconciliation. This observes
// real protocol packets; it never sends a fabricated event or retries a click.
import { isDeepStrictEqual } from 'node:util';
const item = s => !s || !s.itemCount ? null : {
  id:s.itemId,count:s.itemCount,components:s.components??[],removed:s.removeComponents??[],
};
export function installWindowReconciliation(bot,kernel) {
  const write=bot._client.write;
  // Capture the genuine primitive before body decoration. Its task-level
  // cancellation wrapper must not prohibit returning an already lifted cursor.
  const cleanupClick=bot.clickWindow?.bind(bot);
  const reject=()=>{ throw new Error('native window click diverged from server reconciliation'); };
  const copy=s=>s?Object.assign(Object.create(Object.getPrototypeOf(s)),structuredClone(s)):null;
  const snapshot=w=>Array.isArray(w.slots)?{slots:w.slots.map(copy),cursor:copy(w.selectedItem)}:null;
  const restore=tx=>{
    // Mineflayer predicts BEFORE calling write. If we refuse that unsent
    // continuation, discard its prediction using the last actual server frame.
    if(tx.pending || !tx.snapshot) return;
    tx.snapshot.slots.forEach((s,i)=>tx.window.updateSlot(i,copy(s)));
    tx.window.selectedItem=copy(tx.snapshot.cursor);
  };
  bot._client.write=function(name,packet) {
    const tx=kernel.windowTransaction;
    if(name==='window_click' && kernel.fenced) return reject();
    if(name==='window_click' && tx && packet.windowId===tx.window.id) {
      if(tx.pending || (!tx.cleaning && (tx.failed || bot.interrupt_code))) { restore(tx); return reject(); }
      if(!tx.cleaning) { tx.clicks++; tx.source??=packet.slot; }
      tx.pending={slots:packet.changedSlots??[],cursor:packet.cursorItem};
    }
    return write.call(this,name,packet);
  };
  bot._client.on('block_change',packet=>{
    const tx=kernel.windowTransaction,p=packet.location,q=tx?.block?.position;
    // Include an adjacent double half. A block-entity replacement invalidates
    // menu custody even if the final block state is identical to the old state.
    if(p && q && p.y===q.y && Math.abs(p.x-q.x)+Math.abs(p.z-q.z)<=1) tx.replaced=true;
  });
  bot._client.on('window_items',packet=>{
    const tx=kernel.windowTransaction;
    if(!tx || packet.windowId!==tx.window.id) return;
    // A matching first frame can be followed by a correction in the same burst.
    // Retain its expectation until the next click and always refresh rollback
    // state from the latest actual frame, not the first acknowledgement.
    const expected=tx.pending??tx.lastExpected;
    if(expected) tx.failed ||= expected.slots.some(s=>!isDeepStrictEqual(item(s.item),item(packet.items[s.location]))) ||
      !isDeepStrictEqual(item(expected.cursor),item(packet.carriedItem));
    tx.lastExpected=expected;
    tx.pending=null;
    tx.snapshot=snapshot(tx.window);
  });
  return async function transaction(window,fn,block) {
    if(kernel.windowTransaction) throw new Error('window transaction already active');
    const tx={window,block,pending:null,failed:false,clicks:0,replaced:false,snapshot:snapshot(window)};kernel.windowTransaction=tx;
    try {
      const answer=await fn();
      if(tx.failed || tx.pending || window.selectedItem) return reject();
      return answer;
    } catch(error) {
      // A corrected/cancelled first pickup can leave the real server cursor
      // holding the stack. Return it to that same empty source through a real
      // click, only after authoritative settlement and without a detached menu.
      // This is cleanup, not a transfer retry, and cannot create a success.
      const source=tx.source;
      // A primitive can reject before its write hook (for example a stale
      // task guard). Discard any unsent prediction here as well, before
      // deciding whether the authoritative cursor can return to its source.
      restore(tx);

      if(!tx.pending && tx.clicks===1 && Number.isInteger(source) && source>=0 &&
          bot.currentWindow===window && window.selectedItem && !window.slots[source] &&
          (!tx.replaced || source>=window.inventoryStart)) {
        tx.cleaning=true; tx.failed=false;
        let timer;
        try {
          await Promise.race([cleanupClick(source,0,0),new Promise((_,reject)=>{
            timer=setTimeout(()=>reject(new Error('cursor cleanup did not settle')),2000);
          })]);
          if(tx.pending || tx.failed || window.selectedItem) kernel.fenced=true;
        } catch { kernel.fenced=true; }
        finally { clearTimeout(timer); tx.cleaning=false; }
      }
      throw error;
    } finally {
      // A sent but unreconciled click may still apply after a timeout. Never
      // reuse this actor through a fresh wire session in that uncertain state.
      if(tx.pending || window.selectedItem || tx.snapshot?.cursor) kernel.fenced=true;
      if(kernel.windowTransaction===tx) kernel.windowTransaction=null;
    }
  };
}
