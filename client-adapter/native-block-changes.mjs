// Only raw inbound protocol updates: local blockUpdate includes predictions.
export function watchNativeBlocks(bot,callback) {
  const section=p=>{
    if(!Array.isArray(p.records)) return;
    for(const record of p.records) {
      if(bot.supportFeature('usesMultiblockSingleLong')) {
        const value=BigInt(record),coords=bot.supportFeature('usesMultiblock3DChunkCoords')?p.chunkCoordinates:{x:p.chunkX,y:0,z:p.chunkZ};
        callback({location:{x:coords.x*16+Number((value>>8n)&15n),y:coords.y*16+Number(value&15n),z:coords.z*16+Number((value>>4n)&15n)},type:Number(value>>12n)});
      } else callback({location:{x:p.chunkX*16+(record.horizontalPos>>4&15),y:record.y,z:p.chunkZ*16+(record.horizontalPos&15)},type:record.blockId});
    }
  };
  bot._client?.on('block_change',callback);bot._client?.on('multi_block_change',section);
  return ()=>{bot._client?.off('block_change',callback);bot._client?.off('multi_block_change',section);};
}
