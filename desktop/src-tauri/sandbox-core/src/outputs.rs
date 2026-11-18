//! Output files a job leaves in /out. The sandbox packs them after the job
//! ends (see `volcore-run collect`); this module turns that tar into files the
//! host app may send back. Anything unusual is skipped and explained, never
//! passed on: links, folders, odd names, and sets over the limits.

use std::collections::HashSet;
use std::io::Read;

use crate::SandboxError;

/// At most this many files come back for one job.
pub const MAX_FILES: usize = 50;
/// Total size of the returned files. Kept small enough that the whole result
/// fits in one message to the Volcore server.
pub const MAX_TOTAL_BYTES: usize = 2 * 1024 * 1024;
const MAX_NAME_LEN: usize = 128;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OutputFile {
    pub name: String,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct OutputBundle {
    pub files: Vec<OutputFile>,
    /// Plain-language reasons for anything that was not returned.
    pub notes: Vec<String>,
}

impl OutputBundle {
    /// A bundle with no files and one explanation (the sandbox refused the set).
    pub fn refused(reason: impl Into<String>) -> Self {
        Self { files: Vec::new(), notes: vec![reason.into()] }
    }
}

/// Flat names only: letters, digits, '.', '-' and '_', starting with a letter
/// or digit, no "..", at most 128 characters.
pub fn is_valid_output_name(name: &str) -> bool {
    let b = name.as_bytes();
    !b.is_empty()
        && b.len() <= MAX_NAME_LEN
        && b[0].is_ascii_alphanumeric()
        && b.iter().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'-' | b'_'))
        && !name.contains("..")
}

/// Parses the tar produced by `volcore-run collect`.
pub fn parse_tar(tar_bytes: &[u8]) -> Result<OutputBundle, SandboxError> {
    let unreadable = || SandboxError::new("could not read the job's output files");
    let mut bundle = OutputBundle::default();
    let mut seen = HashSet::new();
    let mut total = 0usize;
    let mut archive = tar::Archive::new(tar_bytes);
    for entry in archive.entries().map_err(|_| unreadable())? {
        let mut entry = entry.map_err(|_| unreadable())?;
        let path = entry.path().map_err(|_| unreadable())?.to_string_lossy().into_owned();
        let kind = entry.header().entry_type();
        if kind.is_dir() {
            continue;
        }
        let name = path.strip_prefix("./").unwrap_or(&path).to_string();
        if !kind.is_file() {
            bundle.notes.push(format!("{name} was not returned: only plain files are"));
            continue;
        }
        if name.contains('/') {
            bundle.notes.push(format!("{name} was not returned: subfolders are not returned"));
            continue;
        }
        if !is_valid_output_name(&name) {
            bundle.notes.push(format!("{name} was not returned: unsupported file name"));
            continue;
        }
        if !seen.insert(name.clone()) {
            bundle.notes.push(format!("{name} was not returned: the name is used twice"));
            continue;
        }
        if bundle.files.len() >= MAX_FILES {
            bundle.notes.push(format!("more than {MAX_FILES} files: the rest were not returned"));
            break;
        }
        let size = entry.size() as usize;
        if total + size > MAX_TOTAL_BYTES {
            bundle.notes.push(format!("the files are over 2 MiB: {name} and the rest were not returned"));
            break;
        }
        let mut bytes = Vec::with_capacity(size);
        entry.read_to_end(&mut bytes).map_err(|_| unreadable())?;
        total += bytes.len();
        bundle.files.push(OutputFile { name, bytes });
    }
    Ok(bundle)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tar_of(entries: &[(&str, tar::EntryType, Vec<u8>)]) -> Vec<u8> {
        let mut builder = tar::Builder::new(Vec::new());
        for (path, kind, data) in entries {
            let mut header = tar::Header::new_gnu();
            header.set_entry_type(*kind);
            header.set_size(data.len() as u64);
            header.set_mode(0o644);
            if *kind == tar::EntryType::Symlink {
                header.set_link_name("/etc/passwd").unwrap();
            }
            builder.append_data(&mut header, path, data.as_slice()).unwrap();
        }
        builder.into_inner().unwrap()
    }

    #[test]
    fn returns_plain_files_with_their_bytes() {
        let tar = tar_of(&[
            ("./", tar::EntryType::Directory, vec![]),
            ("./result.txt", tar::EntryType::Regular, b"hello".to_vec()),
        ]);
        let bundle = parse_tar(&tar).unwrap();
        assert_eq!(bundle.files, vec![OutputFile { name: "result.txt".into(), bytes: b"hello".to_vec() }]);
        assert!(bundle.notes.is_empty());
    }

    #[test]
    fn skips_links_and_subfolders_and_says_why() {
        let tar = tar_of(&[
            ("./link", tar::EntryType::Symlink, vec![]),
            ("./sub/nested.txt", tar::EntryType::Regular, b"x".to_vec()),
            ("./ok.csv", tar::EntryType::Regular, b"a,b".to_vec()),
        ]);
        let bundle = parse_tar(&tar).unwrap();
        assert_eq!(bundle.files.len(), 1);
        assert_eq!(bundle.files[0].name, "ok.csv");
        assert!(bundle.notes.iter().any(|n| n.starts_with("link was not returned")));
        assert!(bundle.notes.iter().any(|n| n.contains("subfolders")));
    }

    #[test]
    fn refuses_odd_names_and_duplicates() {
        let tar = tar_of(&[
            ("./.hidden", tar::EntryType::Regular, b"x".to_vec()),
            ("./bad name.txt", tar::EntryType::Regular, b"x".to_vec()),
            ("./dup.txt", tar::EntryType::Regular, b"1".to_vec()),
            ("./dup.txt", tar::EntryType::Regular, b"2".to_vec()),
        ]);
        let bundle = parse_tar(&tar).unwrap();
        assert_eq!(bundle.files.len(), 1);
        assert_eq!(bundle.files[0].bytes, b"1");
        assert_eq!(bundle.notes.len(), 3);
    }

    #[test]
    fn stops_at_the_file_count_and_size_limits() {
        let many: Vec<(String, tar::EntryType, Vec<u8>)> =
            (0..MAX_FILES + 1).map(|i| (format!("./f{i}.txt"), tar::EntryType::Regular, b"x".to_vec())).collect();
        let refs: Vec<(&str, tar::EntryType, Vec<u8>)> = many.iter().map(|(p, k, d)| (p.as_str(), *k, d.clone())).collect();
        let bundle = parse_tar(&tar_of(&refs)).unwrap();
        assert_eq!(bundle.files.len(), MAX_FILES);
        assert!(bundle.notes.iter().any(|n| n.contains("more than 50 files")));

        let big = vec![0u8; MAX_TOTAL_BYTES];
        let bundle = parse_tar(&tar_of(&[
            ("./a.bin", tar::EntryType::Regular, big.clone()),
            ("./b.bin", tar::EntryType::Regular, b"x".to_vec()),
        ]))
        .unwrap();
        assert_eq!(bundle.files.len(), 1, "the first file fills the budget");
        assert!(bundle.notes.iter().any(|n| n.contains("2 MiB")));
    }

    #[test]
    fn name_rules() {
        assert!(is_valid_output_name("result-1.final_v2.csv"));
        assert!(!is_valid_output_name(".env"));
        assert!(!is_valid_output_name("a..b"));
        assert!(!is_valid_output_name("a/b"));
        assert!(!is_valid_output_name(&"a".repeat(129)));
        assert!(!is_valid_output_name(""));
    }

    #[test]
    fn garbage_is_an_error_not_a_panic() {
        assert!(parse_tar(b"not a tar at all, just some bytes that are long enough to try").map(|b| b.files.is_empty()).unwrap_or(true));
    }
}
