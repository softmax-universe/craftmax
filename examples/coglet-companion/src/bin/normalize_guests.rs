//! Diagnostic: export exactly the production transformation for setup profiling.
#[path = "../normalize.rs"]
mod normalize;
fn main() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(".build");
    for name in [
        "fast-loop",
        "fast-loop-work",
        "face",
        "memory",
        "coworld",
        "factory",
    ] {
        let raw = std::fs::read(root.join(format!("{name}.wasm"))).unwrap();
        let code = normalize::canonicalize(&raw).unwrap();
        let mut operations = 0;
        for payload in wasmparser::Parser::new(0).parse_all(&raw) {
            if let wasmparser::Payload::CodeSectionEntry(body) = payload.unwrap() {
                for op in body.get_operators_reader().unwrap() {
                    if matches!(
                        op.unwrap(),
                        wasmparser::Operator::F32Add
                            | wasmparser::Operator::F32Sub
                            | wasmparser::Operator::F32Mul
                            | wasmparser::Operator::F32Div
                            | wasmparser::Operator::F32Sqrt
                            | wasmparser::Operator::F32Ceil
                            | wasmparser::Operator::F32Floor
                            | wasmparser::Operator::F32Trunc
                            | wasmparser::Operator::F32Nearest
                            | wasmparser::Operator::F32Min
                            | wasmparser::Operator::F32Max
                            | wasmparser::Operator::F32DemoteF64
                            | wasmparser::Operator::F64Add
                            | wasmparser::Operator::F64Sub
                            | wasmparser::Operator::F64Mul
                            | wasmparser::Operator::F64Div
                            | wasmparser::Operator::F64Sqrt
                            | wasmparser::Operator::F64Ceil
                            | wasmparser::Operator::F64Floor
                            | wasmparser::Operator::F64Trunc
                            | wasmparser::Operator::F64Nearest
                            | wasmparser::Operator::F64Min
                            | wasmparser::Operator::F64Max
                            | wasmparser::Operator::F64PromoteF32
                    ) {
                        operations += 1;
                    }
                }
            }
        }
        std::fs::write(root.join(format!("{name}.normalized.wasm")), &code).unwrap();
        println!(
            "{name}: raw={} normalized={} governed_fp_ops={operations}",
            raw.len(),
            code.len()
        );
    }
}
