//! NaN normalization adapted from pinned coglet-transform/src/rewrite.rs.
//! Its public rewrite profile excludes the DB import; this local build-only
//! pass preserves every import and leaves actual admission to the native engine.
use wasm_encoder::reencode::{Error as ReencodeError, Reencode};
use wasm_encoder::{CodeSection, Function, Ieee32, Ieee64, Instruction as I, Module, ValType};
use wasmparser::{Parser, Payload};
const F32_CANON: u32 = 0x7fc0_0000;
const F64_CANON: u64 = 0x7ff8_0000_0000_0000;
fn wrap_kind(op: &wasmparser::Operator<'_>) -> Option<u8> {
    use wasmparser::Operator::*;
    match op {
        F32Add | F32Sub | F32Mul | F32Div | F32Sqrt | F32Ceil | F32Floor | F32Trunc
        | F32Nearest | F32Min | F32Max | F32DemoteF64 => Some(32),
        F64Add | F64Sub | F64Mul | F64Div | F64Sqrt | F64Ceil | F64Floor | F64Trunc
        | F64Nearest | F64Min | F64Max | F64PromoteF32 => Some(64),
        _ => None,
    }
}

fn param_counts(bytes: &[u8]) -> Result<Vec<u32>, String> {
    let mut types = Vec::new();
    let mut fn_types = Vec::new();
    for payload in Parser::new(0).parse_all(bytes) {
        match payload.map_err(|_| "malformed Wasm".to_string())? {
            Payload::TypeSection(section) => {
                for ty in section.into_iter_err_on_gc_types() {
                    types.push(ty.map_err(|_| "malformed Wasm".to_string())?.params().len() as u32);
                }
            }
            Payload::FunctionSection(section) => {
                for t in section {
                    fn_types.push(t.map_err(|_| "malformed Wasm".to_string())?);
                }
            }
            _ => {}
        }
    }
    fn_types
        .into_iter()
        .map(|t| {
            types
                .get(t as usize)
                .copied()
                .ok_or("malformed Wasm".to_string())
        })
        .collect()
}

struct Canon {
    nparams: Vec<u32>,
    next: usize,
}

impl Reencode for Canon {
    type Error = std::convert::Infallible;

    fn parse_function_body(
        &mut self,
        code: &mut CodeSection,
        func: wasmparser::FunctionBody<'_>,
    ) -> Result<(), ReencodeError<Self::Error>> {
        let mut n = self.nparams[self.next];
        self.next += 1;
        let mut locals = Vec::new();
        for local in func.get_locals_reader()? {
            let (c, t) = local?;
            n += c;
            locals.push((c, self.val_type(t)?));
        }
        let needs = {
            let mut yes = false;
            for op in func.get_operators_reader()? {
                if wrap_kind(&op?).is_some() {
                    yes = true;
                    break;
                }
            }
            yes
        };
        if needs {
            locals.push((1, ValType::F32));
            locals.push((1, ValType::F64));
        }
        let (t32, t64) = (n, n + 1);
        let mut f = Function::new(locals);
        for op in func.get_operators_reader()? {
            let op = op?;
            let kind = wrap_kind(&op);
            f.instruction(&self.instruction(op)?);
            match kind {
                Some(32) => {
                    f.instruction(&I::LocalSet(t32));
                    f.instruction(&I::LocalGet(t32));
                    f.instruction(&I::F32Const(Ieee32::from(f32::from_bits(F32_CANON))));
                    f.instruction(&I::LocalGet(t32));
                    f.instruction(&I::LocalGet(t32));
                    f.instruction(&I::F32Eq);
                    f.instruction(&I::Select);
                }
                Some(64) => {
                    f.instruction(&I::LocalSet(t64));
                    f.instruction(&I::LocalGet(t64));
                    f.instruction(&I::F64Const(Ieee64::from(f64::from_bits(F64_CANON))));
                    f.instruction(&I::LocalGet(t64));
                    f.instruction(&I::LocalGet(t64));
                    f.instruction(&I::F64Eq);
                    f.instruction(&I::Select);
                }
                _ => {}
            }
        }
        code.function(&f);
        Ok(())
    }
}

pub fn canonicalize(bytes: &[u8]) -> Result<Vec<u8>, String> {
    let nparams = param_counts(bytes)?;
    let mut c = Canon { nparams, next: 0 };
    let mut module = Module::new();
    c.parse_core_module(&mut module, Parser::new(0), bytes)
        .map_err(|_| "malformed Wasm".to_string())?;
    Ok(module.finish())
}
