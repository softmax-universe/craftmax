// Pinned Mineflayer openBlock waits forever for windowOpen when a server denies
// it. Cancel ONLY that call's newly registered waiters, not a fabricated event.
// The original primitive still opens/extends the actual server window on success.
import { installWindowReconciliation } from './window-reconciliation.mjs';
import { preserveWindowComponents } from './components.mjs';
export function installCancellableOpen(bot, kernel) {
  const transaction=bot._client?.write ? installWindowReconciliation(bot,kernel) : async (_w,fn)=>fn();
  const original=bot.openBlock;
  bot.openBlock=function(...args) {
    if(kernel.cancelOpen) return Promise.reject(new Error('container open already pending'));
    const before=new Set(bot.listeners('windowOpen'));
    let reject, settled=false;
    const cancelled=new Promise((_,r)=>{reject=r;});
    const pending=Promise.resolve(original.apply(this,args));
    const owned=bot.listeners('windowOpen').filter(f=>!before.has(f));
    const cancel=()=>{
      if(settled) return;
      for(const listener of owned) bot.removeListener('windowOpen',listener);
      reject(new Error('container open cancelled'));
    };
    kernel.cancelOpen=cancel;
    return Promise.race([pending,cancelled]).then(window=>{
      // Validate the actual populated server window before the caller receives
      // it (and therefore before upstream can withdraw/deposit its first item).
      if(kernel.validateWindow && kernel.validateWindow(window,args[0])!==true) {
        if(bot.currentWindow===window) bot.closeWindow(window);
        throw new Error('container window refused');
      }
      // Mineflayer's withdraw rejects a full inventory even when a matching
      // stack has room. Its lower-level transfer performs real cursor clicks
      // and returns the remainder to the source; keep that merge path available.
      const withdraw=window.withdraw,deposit=window.deposit;
      preserveWindowComponents(window);
      window.withdraw=(itemType,metadata,count,nbt)=>transaction(window,()=>{
        if(bot.inventory.emptySlotCount()!==0) return withdraw(itemType,metadata,count,nbt);
        return bot.transfer({window,itemType,metadata,count,nbt,
          sourceStart:0,sourceEnd:window.inventoryStart,
          destStart:window.inventoryStart,destEnd:window.inventoryEnd});
      },args[0]);
      window.deposit=(...a)=>transaction(window,()=>deposit(...a),args[0]);
      return window;
    }).finally(()=>{
      settled=true;
      if(kernel.cancelOpen===cancel) kernel.cancelOpen=null;
    });
  };
}
