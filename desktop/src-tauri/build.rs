use std::{env, fs, path::Path};

fn main() {
    // Job signing public key(s): passed through from the build environment.
    println!("cargo:rerun-if-env-changed=VOLCORE_JOB_PUBKEY");

    // Sandbox image hash: written by sandbox/build.ps1 next to the tarball.
    let hash_file = Path::new("../../sandbox/dist/volcore-sandbox.sha256");
    println!("cargo:rerun-if-changed={}", hash_file.display());
    if let Ok(text) = fs::read_to_string(hash_file) {
        let hash = text.split_whitespace().next().unwrap_or_default();
        if hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_hexdigit()) {
            println!("cargo:rustc-env=VOLCORE_SANDBOX_SHA256={hash}");
        }
    }

    // Never ship a release that cannot verify jobs or its sandbox image.
    if env::var("PROFILE").as_deref() == Ok("release")
        && env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows")
    {
        assert!(
            env::var("VOLCORE_JOB_PUBKEY").map(|k| !k.trim().is_empty()).unwrap_or(false),
            "release builds need VOLCORE_JOB_PUBKEY (run `npm run keygen` in server/)"
        );
        assert!(
            Path::new("resources/volcore-sandbox.tar").exists() && hash_file.exists(),
            "release builds need the sandbox image: run sandbox/build.ps1 first"
        );
    }

    tauri_build::build()
}
