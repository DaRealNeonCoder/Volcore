// Embeds the expected SHA-256 of every tracked sandbox file, so the app can
// tell when the VM's security config no longer matches what it shipped with.

use sha2::{Digest, Sha256};
use std::{env, fs, path::PathBuf};

fn main() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let sandbox_dir = manifest_dir.join("../../../sandbox");
    let list_path = sandbox_dir.join("tracked-files.txt");
    println!("cargo:rerun-if-changed={}", list_path.display());

    let list = fs::read_to_string(&list_path).expect("sandbox/tracked-files.txt is missing");
    let mut entries = String::new();
    for line in list.lines().map(str::trim) {
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let file = sandbox_dir.join("rootfs").join(line);
        println!("cargo:rerun-if-changed={}", file.display());
        let bytes = fs::read(&file).unwrap_or_else(|_| panic!("tracked sandbox file missing: {line}"));
        assert!(
            !bytes.contains(&b'\r'),
            "{line} has CRLF line endings; sandbox files must be LF (see sandbox/.gitattributes)"
        );
        let hash = Sha256::digest(&bytes);
        let hex: String = hash.iter().map(|b| format!("{b:02x}")).collect();
        entries.push_str(&format!("    (\"/{line}\", \"{hex}\"),\n"));
    }

    let out = PathBuf::from(env::var("OUT_DIR").unwrap()).join("sandbox_hashes.rs");
    fs::write(
        out,
        format!("pub const EXPECTED_FILE_HASHES: &[(&str, &str)] = &[\n{entries}];\n"),
    )
    .unwrap();
}
