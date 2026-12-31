use std::{env, fs, path::Path};

fn collect(root: &Path, dir: &Path, assets: &mut Vec<String>) {
    println!("cargo:rerun-if-changed={}", dir.display());
    for entry in fs::read_dir(dir).expect("read bundled skills directory") {
        let path = entry.expect("read bundled skill entry").path();
        if path.is_dir() {
            collect(root, &path, assets);
        } else {
            let relative = path.strip_prefix(root).unwrap();
            if path.extension().is_some_and(|ext| ext == "js")
                || (relative.parent() == Some(Path::new("packs"))
                    && path.extension().is_some_and(|ext| ext == "json"))
            {
                assets.push(
                    relative
                        .to_str()
                        .expect("UTF-8 skill path")
                        .replace('\\', "/"),
                );
            }
        }
    }
}

fn main() {
    let root = Path::new(&env::var_os("CARGO_MANIFEST_DIR").unwrap()).join("../../skills");
    let mut assets = Vec::new();
    collect(&root, &root, &mut assets);
    assets.sort();
    let mut table = String::from("&[\n");
    for asset in assets {
        table.push_str(&format!(
            "({asset:?}, include_bytes!({:?}) as &[u8]),\n",
            root.join(&asset)
        ));
    }
    table.push_str("]\n");
    fs::write(
        Path::new(&env::var_os("OUT_DIR").unwrap()).join("bundled_skills.rs"),
        table,
    )
    .expect("write bundled skills table");
}
