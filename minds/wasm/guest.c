// Offline spike host bridge, not a production connector. QuickJS is MIT licensed.
#include "quickjs.h"
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <errno.h>
#include "bundle.h"

__attribute__((import_module("coglet_v0"), import_name("emit")))
extern int emit(const void *, uint32_t);
static JSContext *ctx;
// Account exact requested allocation sizes without a nonportable libc query.
typedef union { max_align_t align; size_t size; } Header;
static size_t qsize(const void *p) { return p ? ((const Header*)p)[-1].size : 0; }
static void *qmalloc(JSMallocState *s, size_t n) {
    if (!n || n > s->malloc_limit || sizeof(Header) > s->malloc_limit-n
        || s->malloc_size > s->malloc_limit-n-sizeof(Header)) return NULL;
    Header *p=malloc(sizeof(Header)+n); if(!p)return NULL;
    p->size=n; s->malloc_size+=n+sizeof(Header);s->malloc_count++;return p+1;
}
static void qfree(JSMallocState *s,void *p) {
    if(p){s->malloc_size-=qsize(p)+sizeof(Header);s->malloc_count--;free((Header*)p-1);}
}
static void *qrealloc(JSMallocState *s,void *p,size_t n) {
    if(!p)return qmalloc(s,n);if(!n){qfree(s,p);return NULL;}
    size_t old=qsize(p),base=s->malloc_size-old;
    if(n>s->malloc_limit || base>s->malloc_limit-n)return NULL;
    Header *v=realloc((Header*)p-1,sizeof(Header)+n);if(!v)return NULL;
    v->size=n;s->malloc_size=base+n;return v+1;
}
static const JSMallocFunctions allocators={qmalloc,qfree,qrealloc,qsize};
// Retained libc time slow paths must abort, never gain a forbidden clock import.
int __imported_wasi_snapshot_preview1_clock_time_get(uint32_t clock, uint64_t precision, uint32_t result) {
    __builtin_trap();
}
static uint64_t step_number;
static JSValue read_memory(JSContext *c, JSValueConst t, int n, JSValueConst *a) {
    FILE *f = fopen("/data/memory.json", "rb");
    if (!f) { if (errno == ENOENT) return JS_NULL; __builtin_trap(); }
    if (fseek(f, 0, SEEK_END)) __builtin_trap();
    long size = ftell(f);
    if (size < 0 || size > 1048576 || fseek(f, 0, SEEK_SET)) __builtin_trap();
    char *b = malloc(size + 1);
    if (!b || fread(b, 1, size, f) != (size_t)size || fclose(f)) __builtin_trap();
    JSValue v = JS_NewStringLen(c, b, size); free(b); return v;
}
static void write_json(const char *path, const char *b, size_t size) {
    FILE *f = fopen(path, "wb");
    if (!f || fwrite(b, 1, size, f) != size || fclose(f)) __builtin_trap();
}
static JSValue save(JSContext *c, JSValueConst t, int n, JSValueConst *a) {
    if (n != 2) __builtin_trap();
    size_t len; const char *b = JS_ToCStringLen(c, &len, a[0]);
    if (!b || len > 1048576) __builtin_trap();
    write_json("/data/memory.json", b, len); JS_FreeCString(c,b);
    b = JS_ToCStringLen(c, &len, a[1]);
    if (!b || len > 1048576) __builtin_trap();
    char path[80]; snprintf(path, sizeof(path), "/data/output-%llu.json", (unsigned long long)step_number);
    write_json(path, b, len); JS_FreeCString(c,b); return JS_UNDEFINED;
}
static JSValue emit_hex(JSContext *c, JSValueConst t, int n, JSValueConst *a) {
    size_t len; const char *hex = JS_ToCStringLen(c, &len, a[0]);
    if (!hex || len % 2 || len > 2097152) __builtin_trap();
    uint8_t *b = malloc(len/2);
    for (size_t i=0; i<len/2; i++) {
        unsigned x; if(sscanf(hex+2*i,"%2x",&x)!=1) __builtin_trap(); b[i]=x;
    }
    int status=emit(b,len/2); free(b); JS_FreeCString(c,hex);
    if (status) __builtin_trap(); return JS_UNDEFINED;
}
static void check(JSValue v) {
    if (JS_IsException(v)) {
        JSValue e=JS_GetException(ctx); const char *s=JS_ToCString(ctx,e);
        fprintf(stderr,"QuickJS: %s\n",s?s:"exception"); __builtin_trap();
    }
    JS_FreeValue(ctx,v);
}
__attribute__((export_name("wizer-initialize"))) void initialize(void) {
    if (ctx) __builtin_trap();
    JSRuntime *rt=JS_NewRuntime2(&allocators,NULL); if(!rt) __builtin_trap();
    JS_SetMemoryLimit(rt, 8*1024*1024); JS_SetMaxStackSize(rt, 512*1024);
    // No Date, async, I/O modules or ambient entropy. Math.random removed below.
    ctx=JS_NewContextRaw(rt); if(!ctx) __builtin_trap();
    JS_AddIntrinsicBaseObjects(ctx); JS_AddIntrinsicEval(ctx);
    JS_AddIntrinsicRegExp(ctx); JS_AddIntrinsicJSON(ctx);
    JS_AddIntrinsicMapSet(ctx);
    JSValue g=JS_GetGlobalObject(ctx);
    JS_SetPropertyStr(ctx,g,"hostRead",JS_NewCFunction(ctx,read_memory,"hostRead",0));
    JS_SetPropertyStr(ctx,g,"hostSave",JS_NewCFunction(ctx,save,"hostSave",2));
    JS_SetPropertyStr(ctx,g,"hostEmit",JS_NewCFunction(ctx,emit_hex,"hostEmit",1));
    JS_FreeValue(ctx,g);
    check(JS_Eval(ctx,(const char*)bundle,bundle_len,"haul-bundle.js",JS_EVAL_TYPE_GLOBAL));
}
__attribute__((export_name("abi_alloc"))) uint32_t allocate(uint32_t n) {
    if(n>1048576) __builtin_trap();
    void *p=malloc(n); if(!p) __builtin_trap(); return (uint32_t)(uintptr_t)p;
}
// The runtime already validates canonical common events. Decode only the bounded
// replay envelope here, so copying a large JSON continuation is linear native C,
// not a per-byte JavaScript loop inside the interpreter inside Wasm.
typedef struct { const uint8_t *p,*end; } Cursor;
static uint64_t head(Cursor *c,unsigned *major) {
    if(c->p==c->end)__builtin_trap();unsigned h=*c->p++,a=h&31;*major=h>>5;
    if(a<24)return a;unsigned count=a==24?1:a==25?2:a==26?4:a==27?8:0;
    if(!count||(size_t)(c->end-c->p)<count)__builtin_trap();
    uint64_t n=0;while(count--)n=n*256+*c->p++;return n;
}
static void skip(Cursor *c,unsigned depth) {
    if(depth>64)__builtin_trap();unsigned m;uint64_t n=head(c,&m);
    if(m==0||m==1||(m==7&&(n==20||n==21||n==22)))return;
    if(m==3){if(n>(uint64_t)(c->end-c->p))__builtin_trap();c->p+=n;return;}
    if(m==4||m==5){if(n>(uint64_t)(c->end-c->p))__builtin_trap();for(uint64_t i=0;i<n;i++){skip(c,depth+1);if(m==5)skip(c,depth+1);}return;}
    __builtin_trap();
}
static Cursor field(Cursor c,const char *name) {
    unsigned m;uint64_t n=head(&c,&m);if(m!=5)__builtin_trap();Cursor found={0};
    for(uint64_t i=0;i<n;i++){
        uint64_t len=head(&c,&m);if(m!=3||len>(uint64_t)(c.end-c.p))__builtin_trap();
        int match=len==strlen(name)&&!memcmp(c.p,name,len);c.p+=len;
        if(match){if(found.p)__builtin_trap();found=c;}skip(&c,0);
    }
    if(!found.p)__builtin_trap();return found;
}
static const char *text(Cursor c,size_t *len) {
    unsigned m;uint64_t n=head(&c,&m);if(m!=3||n>(uint64_t)(c.end-c.p))__builtin_trap();
    *len=n;return (const char*)c.p;
}
__attribute__((export_name("handle"))) int handle(uint32_t p, uint32_t n, uint64_t step, uint64_t time, uint64_t seed) {
    if(!ctx) initialize(); step_number=step;
    Cursor c={(const uint8_t*)(uintptr_t)p,(const uint8_t*)(uintptr_t)p+n};
    Cursor complete=c;skip(&complete,0);if(complete.p!=complete.end)__builtin_trap();
    unsigned major;uint64_t count=head(&c,&major);if(major!=4||count!=1)__builtin_trap();
    size_t len;const char *kind=text(field(c,"kind"),&len);
    if(len!=15||memcmp(kind,"craftmax.replay",15))__builtin_trap();
    Cursor payload=field(c,"payload");const char *json=text(field(payload,"json"),&len);
    JSValue g=JS_GetGlobalObject(ctx), fn=JS_GetPropertyStr(ctx,g,"runJson");
    JSValue args[3]={JS_NewStringLen(ctx,json,len),JS_NewFloat64(ctx,step),JS_NewFloat64(ctx,time)};
    check(JS_Call(ctx,fn,g,3,args));
    for(int i=0;i<3;i++) JS_FreeValue(ctx,args[i]);
    JS_FreeValue(ctx,fn); JS_FreeValue(ctx,g);
    JSMemoryUsage usage;JS_ComputeMemoryUsage(JS_GetRuntime(ctx),&usage);
    char path[80],metrics[160];
    snprintf(path,sizeof(path),"/data/metrics-%llu.json",(unsigned long long)step);
    int size=snprintf(metrics,sizeof(metrics),"{\"linear_pages\":%zu,\"quickjs_malloc_bytes\":%lld,\"quickjs_used_bytes\":%lld}",
        __builtin_wasm_memory_size(0),(long long)usage.malloc_size,(long long)usage.memory_used_size);
    if(size<0 || size>=(int)sizeof(metrics))__builtin_trap();
    write_json(path,metrics,size);return 0;
}
