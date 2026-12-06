// Prepare package assets from the single wire contract, never from driver dependencies.
import {cpSync, mkdirSync, copyFileSync, rmSync} from 'node:fs';
import {generateTypes} from '../../driver/bin/gen-types.mjs';
import {writeFileSync} from 'node:fs';
const here=new URL('./',import.meta.url);
mkdirSync(new URL('spec/',here),{recursive:true});
rmSync(new URL('spec/v0.1/',here),{recursive:true,force:true});
cpSync(new URL('../../spec/v0.1/',here),new URL('spec/v0.1/',here),{recursive:true});
writeFileSync(new URL('src/protocol.d.ts',here),generateTypes());
copyFileSync(new URL('../../LICENSE',here),new URL('LICENSE',here));