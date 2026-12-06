#!/usr/bin/env python3
"""Print WebAssembly import names without trusting custom sections."""
import json
import pathlib
import sys

def imports(path):
    data=path.read_bytes()
    if data[:8]!=b'\0asm\1\0\0\0': raise ValueError('not Wasm 1')
    p=8
    def uint():
        nonlocal p
        n=shift=0
        while True:
            x=data[p];p+=1;n|=(x&127)<<shift
            if x<128:return n
            shift+=7
            if shift>63:raise ValueError('LEB')
    def text():
        nonlocal p
        n=uint();s=data[p:p+n].decode();p+=n;return s
    while p<len(data):
        section=data[p];p+=1;size=uint();end=p+size
        if section==2:
            result=[]
            for _ in range(uint()):
                module=text();name=text();kind=data[p];p+=1
                if kind!=0:raise ValueError('non-function import')
                result.append({'module':module,'name':name,'type':uint()})
            return result
        p=end
    return []

if __name__=='__main__':print(json.dumps(imports(pathlib.Path(sys.argv[1])),indent=2))
