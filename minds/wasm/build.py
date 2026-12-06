#!/usr/bin/env python3
"""Build only experimental local artifacts. Tool paths are explicit, never fetched silently."""
import argparse
import hashlib
import json
import pathlib
import re
import subprocess
import shutil
import tempfile

HERE = pathlib.Path(__file__).resolve().parent

def build(sdk, quickjs, esbuild, wizer, output):
    output.mkdir(parents=True, exist_ok=True)
    if (sdk/'VERSION').read_text().splitlines()[0] != '34.0':
        raise ValueError('requires pinned wasi-sdk 34.0')
    if hashlib.sha256((quickjs/'quickjs.c').read_bytes()).hexdigest() != 'f1c17b0c9bda1e7e7a3436f3b426085962d361294c5ada2a21b719ac39287170':
        raise ValueError('requires unmodified QuickJS 2025-09-13-2 source')
    esbuild_version=subprocess.check_output([str(esbuild),'--version'],text=True).strip()
    if esbuild_version != '0.25.12':raise ValueError('requires esbuild 0.25.12')
    if hashlib.sha256(wizer.read_bytes()).hexdigest() != 'a081ff0c2f2689e84680189d1a17b3369bab8c8c04490c5ee8179cba44a34a98':
        raise ValueError('requires pinned Linux x86_64 Wizer 11.0.3 binary')
    subprocess.run([str(esbuild), str(HERE/'bridge.js'), '--bundle', '--format=iife',
                    '--platform=neutral', '--target=es2022', '--outfile='+str(output/'bundle.js')], check=True)
    data = (output/'bundle.js').read_bytes()
    (output/'bundle.h').write_text('static const unsigned char bundle[] = {'+','.join(map(str,data))+',0};\n'
                                  +f'static const unsigned bundle_len = {len(data)};\n')
    source=(quickjs/'quickjs.c').read_text()
    # Preserve the exact upstream source except this audited deterministic init.
    pattern=r'static void js_random_init\(JSContext \*ctx\)\n\{.*?\n\}'
    source, count=re.subn(pattern, 'static void js_random_init(JSContext *ctx)\n{\n    ctx->random_state = 1; /* Math.random is removed by the spike bundle. */\n}',source,count=1,flags=re.S)
    if count != 1: raise ValueError('unsupported QuickJS random initialization')
    # wasi-libc has no malloc_usable_size; upstream explicitly permits zero.
    source=source.replace('return malloc_usable_size((void *)ptr);', 'return 0;')
    (output/'quickjs.c').write_text(source)
    # dtoa uses setjmp solely to unwind allocation failure. In a transactional
    # coglet an allocation failure aborts the whole step instead; never resume.
    (output/'setjmp.h').write_text('typedef int jmp_buf[1];\n#define setjmp(b) 0\n#define longjmp(b,n) __builtin_trap()\n')
    cmd=[str(sdk/'bin/clang'), '--sysroot='+str(sdk/'share/wasi-sysroot'), '-O2',
         '-mexec-model=reactor','-fno-exceptions', '-ffunction-sections','-fdata-sections',
         '-D_GNU_SOURCE', '-DCONFIG_VERSION="2025-09-13"', '-I'+str(quickjs), '-I'+str(output),
         str(HERE/'guest.c'),str(output/'quickjs.c')]
    cmd += [str(quickjs/p) for p in ['dtoa.c','libregexp.c','libunicode.c','cutils.c']]
    cmd += ['-Wl,--gc-sections','-Wl,-z,stack-size=1048576','-Wl,--initial-memory=4194304',
            '-Wl,--max-memory=16777216','-lm','-o',str(output/'cold.wasm')]
    subprocess.run(cmd, check=True)
    # No --allow-wasi, no directories, no environment. Any import during init traps.
    subprocess.run([str(wizer),str(output/'cold.wasm'),'-o',str(output/'snapshot.wasm')],check=True)
    # ADR-0035 is a Git SHA-256 tree with regular 100644 blobs. Build an
    # explicit local source snapshot; never label a concatenation digest a tree.
    source_files=[HERE/'guest.c',HERE/'bridge.js',HERE/'build.py',*sorted(HERE.parent.joinpath('core').glob('*.js'))]
    with tempfile.TemporaryDirectory(prefix='source-',dir=output) as directory:
        tree=pathlib.Path(directory)
        for p in source_files:
            destination=tree/p.relative_to(HERE.parent.parent)
            destination.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,destination);destination.chmod(0o644)
        for p in sorted([*quickjs.glob('*.c'),*quickjs.glob('*.h')]):
            destination=tree/'quickjs'/p.name;destination.parent.mkdir(exist_ok=True)
            shutil.copyfile(p,destination);destination.chmod(0o644)
        subprocess.run(['git','init','--quiet','--object-format=sha256',str(tree)],check=True)
        subprocess.run(['git','-C',str(tree),'add','.'],check=True)
        source_tree=subprocess.check_output(['git','-C',str(tree),'write-tree'],text=True).strip()
    proof={'quickjs':'2025-09-13-2','wasi_sdk':'34.0','esbuild':'0.25.12','wizer':'11.0.3',
           'source_tree':source_tree,
           'initialization':'no host imports permitted; interpreter + bundle only',
           'sources':{p.relative_to(HERE.parent.parent).as_posix():hashlib.sha256(p.read_bytes()).hexdigest()
                      for p in [HERE/'guest.c',HERE/'bridge.js',HERE/'build.py',*sorted(HERE.parent.joinpath('core').glob('*.js'))]},
           'sha256':{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in [output/'cold.wasm',output/'snapshot.wasm',output/'bundle.js',output/'quickjs.c']}}
    (output/'build.json').write_text(json.dumps(proof,indent=2)+'\n')
    print(json.dumps(proof,indent=2))

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    for key in ['sdk','quickjs','esbuild','wizer']:p.add_argument('--'+key,type=pathlib.Path,required=True)
    p.add_argument('--output',type=pathlib.Path,default=HERE/'.build')
    a=p.parse_args();build(a.sdk.resolve(),a.quickjs.resolve(),a.esbuild.resolve(),a.wizer.resolve(),a.output.resolve())
