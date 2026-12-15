//! Apply the pinned Coglet R3 publication transform before offline host tests.
//! This does not create production provenance or bypass native admission.
fn main() {
    let path = std::env::args_os()
        .nth(1)
        .expect("usage: qualify_guest WASM");
    let bytes = std::fs::read(&path).expect("read guest");
    let (qualified, count) = coglet_engine::nancanon::canonicalize(&bytes).expect("R3 transform");
    std::fs::write(&path, qualified).expect("write qualified guest");
    eprintln!("canonicalized {count} floating-point operations");
}
