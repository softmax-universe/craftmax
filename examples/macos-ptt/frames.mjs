// Newline-delimited native frame reader. An oversized frame is dropped up to its
// terminating newline and reported once; the stream stays usable afterwards.
export class FrameReader {
  constructor({maxFrame,onFrame,onOversize}) {
    Object.assign(this,{maxFrame,onFrame,onOversize});this.pending='';this.discarding=false;this.dropped=0;
  }
  push(chunk) {
    if(this.discarding) {
      const end=chunk.indexOf('\n');
      if(end<0){this.dropped+=chunk.length;return;}
      this.dropped+=end;this.discarding=false;chunk=chunk.slice(end+1);
    }
    this.pending+=chunk;let end;
    while((end=this.pending.indexOf('\n'))>=0) {
      const line=this.pending.slice(0,end);this.pending=this.pending.slice(end+1);
      if(line.length>this.maxFrame){this.onOversize(line.length);continue;}
      this.onFrame(line);
    }
    if(this.pending.length>this.maxFrame) {
      this.dropped=this.pending.length;this.pending='';this.discarding=true;this.onOversize(this.dropped);
    }
  }
}
