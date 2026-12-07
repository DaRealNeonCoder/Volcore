//! Bounded GGUF header, metadata, and tensor-descriptor parser.
//!
//! Reads only the metadata and tensor table (never weight payloads) using
//! checked arithmetic and strict size caps so malformed files fail cleanly.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::Path;

const MAX_KV_COUNT: u64 = 16_384;
const MAX_TENSOR_COUNT: u64 = 65_536;
const MAX_STRING_LEN: u64 = 1024 * 1024;
const MAX_ARRAY_LEN: u64 = 1_048_576;
const MAX_DIMS: u32 = 8;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum KvType {
    F32,
    #[default]
    F16,
    Bf16,
    Q8_0,
    Q5_0,
    Q5_1,
    Q4_0,
    Q4_1,
    Iq4Nl,
}

impl KvType {
    pub fn as_llama_arg(self) -> &'static str {
        match self {
            KvType::F32 => "f32",
            KvType::F16 => "f16",
            KvType::Bf16 => "bf16",
            KvType::Q8_0 => "q8_0",
            KvType::Q5_0 => "q5_0",
            KvType::Q5_1 => "q5_1",
            KvType::Q4_0 => "q4_0",
            KvType::Q4_1 => "q4_1",
            KvType::Iq4Nl => "iq4_nl",
        }
    }

    /// Bytes per element (fractional for block-quantized types, expressed as (block_bytes, block_elems)).
    pub fn block_size_and_bytes(self) -> (u64, u64) {
        match self {
            KvType::F32 => (1, 4),
            KvType::F16 | KvType::Bf16 => (1, 2),
            KvType::Q8_0 => (32, 34),
            KvType::Q5_0 => (32, 22),
            KvType::Q5_1 => (32, 24),
            KvType::Q4_0 => (32, 18),
            KvType::Q4_1 => (32, 20),
            KvType::Iq4Nl => (32, 18),
        }
    }

    pub fn bytes_for_elements(self, elems: u64) -> u64 {
        let (block_elems, block_bytes) = self.block_size_and_bytes();
        elems.div_ceil(block_elems).saturating_mul(block_bytes)
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GgufSummary {
    pub version: u32,
    pub architecture: String,
    pub name: Option<String>,
    pub file_bytes: u64,
    pub tensor_count: u64,
    pub block_count: u32,
    pub context_length: Option<u32>,
    pub embedding_length: Option<u32>,
    pub head_count: Option<u32>,
    pub head_count_kv: u32,
    pub key_length: u32,
    pub value_length: u32,
    pub sliding_window: Option<u32>,
    pub expert_count: u32,
    pub expert_used_count: u32,
    pub has_ple: bool,
    pub total_tensor_bytes: u64,
    pub non_layer_bytes: u64,
    pub layer_bytes_avg: u64,
    pub expert_tensor_bytes: u64,
    pub ple_tensor_bytes: u64,
}

impl GgufSummary {
    /// Conservative KV cache bytes per token for a single sequence.
    pub fn kv_bytes_per_token(&self, k_type: KvType, v_type: KvType) -> u64 {
        let k_elems = u64::from(self.head_count_kv).saturating_mul(u64::from(self.key_length));
        let v_elems = u64::from(self.head_count_kv).saturating_mul(u64::from(self.value_length));
        let per_layer = k_type.bytes_for_elements(k_elems).saturating_add(v_type.bytes_for_elements(v_elems));
        per_layer.saturating_mul(u64::from(self.block_count.max(1)))
    }

    /// Estimated KV cache bytes across `ctx` tokens and `slots` parallel sequences.
    /// For models with a sliding window, conservatively assumes up to half of layers may
    /// still use global attention (common in hybrid SWA architectures such as Gemma 2/3/4).
    /// Includes a small 5% metadata/alignment overhead.
    pub fn estimate_kv_bytes(&self, ctx: u32, slots: u32, k_type: KvType, v_type: KvType) -> u64 {
        let effective_tokens = match self.sliding_window {
            Some(sw) if sw > 0 && sw < ctx => sw.saturating_add(ctx) / 2,
            _ => ctx,
        };
        let raw = self
            .kv_bytes_per_token(k_type, v_type)
            .saturating_mul(u64::from(effective_tokens))
            .saturating_mul(u64::from(slots.max(1)));
        raw.saturating_add(raw / 20)
    }

    /// Fallback synthetic summary when a GGUF is not yet downloaded locally,
    /// derived from file size alone.
    pub fn fallback_from_bytes(file_bytes: u64) -> Self {
        let block_count = if file_bytes > 20_000_000_000 {
            64
        } else if file_bytes > 10_000_000_000 {
            48
        } else if file_bytes > 6_000_000_000 {
            40
        } else {
            32
        };
        let non_layer_bytes = file_bytes / 12;
        let layer_pool = file_bytes.saturating_sub(non_layer_bytes);
        Self {
            version: 3,
            architecture: "unknown".into(),
            name: None,
            file_bytes,
            tensor_count: 0,
            block_count,
            context_length: Some(32768),
            embedding_length: Some(4096),
            head_count: Some(32),
            head_count_kv: 8,
            key_length: 128,
            value_length: 128,
            sliding_window: None,
            expert_count: 0,
            expert_used_count: 0,
            has_ple: false,
            total_tensor_bytes: file_bytes,
            non_layer_bytes,
            layer_bytes_avg: layer_pool / u64::from(block_count),
            expert_tensor_bytes: 0,
            ple_tensor_bytes: 0,
        }
    }
}

pub fn parse_file(path: &Path) -> Result<GgufSummary, String> {
    let file = std::fs::File::open(path).map_err(|e| format!("Failed to open GGUF: {e}"))?;
    let file_bytes = file.metadata().map(|m| m.len()).unwrap_or(0);
    let mut reader = BufReader::with_capacity(64 * 1024, file);
    parse_reader(&mut reader, file_bytes)
}

pub fn parse_reader<R: Read + Seek>(reader: &mut R, file_bytes: u64) -> Result<GgufSummary, String> {
    let mut magic = [0u8; 4];
    reader.read_exact(&mut magic).map_err(|e| format!("Invalid GGUF header: {e}"))?;
    if &magic != b"GGUF" {
        return Err("Not a GGUF file (missing GGUF magic).".into());
    }
    let version = read_u32(reader)?;
    if version != 2 && version != 3 {
        return Err(format!("Unsupported GGUF version {version}."));
    }
    let tensor_count = read_u64(reader)?;
    let kv_count = read_u64(reader)?;
    if tensor_count > MAX_TENSOR_COUNT {
        return Err(format!("GGUF tensor count ({tensor_count}) exceeds safety limit."));
    }
    if kv_count > MAX_KV_COUNT {
        return Err(format!("GGUF metadata count ({kv_count}) exceeds safety limit."));
    }

    let mut arch = String::from("llama");
    let mut name: Option<String> = None;
    let mut kv_ints: HashMap<String, u64> = HashMap::new();

    for _ in 0..kv_count {
        let key = read_string(reader)?;
        let val_type = read_u32(reader)?;
        match val_type {
            8 => {
                // STRING
                let s = read_string(reader)?;
                if key == "general.architecture" {
                    arch = s;
                } else if key == "general.name" {
                    name = Some(s);
                }
            }
            0 | 1 | 7 => {
                // UINT8 | INT8 | BOOL
                let v = read_u8(reader)?;
                if is_relevant_key(&key) {
                    kv_ints.insert(key, u64::from(v));
                }
            }
            2 | 3 => {
                // UINT16 | INT16
                let v = read_u16(reader)?;
                if is_relevant_key(&key) {
                    kv_ints.insert(key, u64::from(v));
                }
            }
            4 | 5 => {
                // UINT32 | INT32
                let v = read_u32(reader)?;
                if is_relevant_key(&key) {
                    kv_ints.insert(key, u64::from(v));
                }
            }
            6 => {
                // FLOAT32
                let _ = read_u32(reader)?;
            }
            10 | 11 => {
                // UINT64 | INT64
                let v = read_u64(reader)?;
                if is_relevant_key(&key) {
                    kv_ints.insert(key, v);
                }
            }
            12 => {
                // FLOAT64
                let _ = read_u64(reader)?;
            }
            9 => {
                // ARRAY
                let elem_type = read_u32(reader)?;
                let len = read_u64(reader)?;
                if len > MAX_ARRAY_LEN {
                    return Err(format!("GGUF array '{key}' length ({len}) exceeds safety limit."));
                }
                if is_relevant_key(&key) && matches!(elem_type, 4 | 5 | 10 | 11) && len > 0 {
                    let mut max_val = 0u64;
                    for _ in 0..len {
                        let v = match elem_type {
                            4 | 5 => u64::from(read_u32(reader)?),
                            10 | 11 => read_u64(reader)?,
                            _ => 0,
                        };
                        max_val = max_val.max(v);
                    }
                    kv_ints.insert(key, max_val);
                } else {
                    skip_array_elements(reader, elem_type, len)?;
                }
            }
            other => return Err(format!("Unknown GGUF metadata value type {other}.")),
        }
    }

    let mut total_tensor_bytes = 0u64;
    let mut non_layer_bytes = 0u64;
    let mut layer_bytes_sum = 0u64;
    let mut expert_tensor_bytes = 0u64;
    let mut ple_tensor_bytes = 0u64;
    let mut has_ple = false;

    for _ in 0..tensor_count {
        let t_name = read_string(reader)?;
        let n_dims = read_u32(reader)?;
        if n_dims > MAX_DIMS {
            return Err(format!("GGUF tensor '{t_name}' has {n_dims} dims (exceeds limit)."));
        }
        let mut elems = 1u64;
        for _ in 0..n_dims {
            let d = read_u64(reader)?;
            elems = elems
                .checked_mul(d)
                .ok_or_else(|| format!("Overflow in dimensions for tensor '{t_name}'."))?;
        }
        let ggml_type = read_u32(reader)?;
        let _offset = read_u64(reader)?;
        let bytes = ggml_type_bytes(ggml_type, elems);

        total_tensor_bytes = total_tensor_bytes.saturating_add(bytes);
        let is_ple_tensor = t_name.contains("per_layer")
            || t_name.starts_with("ple.")
            || t_name.contains(".ple.")
            || t_name.contains("_ple_");
        if is_ple_tensor {
            has_ple = true;
            ple_tensor_bytes = ple_tensor_bytes.saturating_add(bytes);
        }
        if t_name.contains("exps") {
            expert_tensor_bytes = expert_tensor_bytes.saturating_add(bytes);
        }
        if t_name.starts_with("blk.") {
            layer_bytes_sum = layer_bytes_sum.saturating_add(bytes);
        } else {
            non_layer_bytes = non_layer_bytes.saturating_add(bytes);
        }
    }

    let get_u32 = |suffix: &str| -> Option<u32> {
        kv_ints
            .get(&format!("{arch}.{suffix}"))
            .and_then(|&v| u32::try_from(v).ok())
    };

    let block_count = get_u32("block_count").unwrap_or(32).max(1);
    let context_length = get_u32("context_length");
    let embedding_length = get_u32("embedding_length");
    let head_count = get_u32("attention.head_count");
    let head_count_kv = get_u32("attention.head_count_kv")
        .or(head_count)
        .unwrap_or(8);
    let default_head_dim = match (embedding_length, head_count) {
        (Some(emb), Some(hc)) if hc > 0 => emb / hc,
        _ => 128,
    };
    let key_length = get_u32("attention.key_length").unwrap_or(default_head_dim);
    let value_length = get_u32("attention.value_length").unwrap_or(key_length);
    let sliding_window = get_u32("attention.sliding_window");
    let expert_count = get_u32("expert_count").unwrap_or(0);
    let expert_used_count = get_u32("expert_used_count").unwrap_or(0);

    let layer_bytes_avg = layer_bytes_sum / u64::from(block_count);

    Ok(GgufSummary {
        version,
        architecture: arch,
        name,
        file_bytes,
        tensor_count,
        block_count,
        context_length,
        embedding_length,
        head_count,
        head_count_kv,
        key_length,
        value_length,
        sliding_window,
        expert_count,
        expert_used_count,
        has_ple,
        total_tensor_bytes,
        non_layer_bytes,
        layer_bytes_avg,
        expert_tensor_bytes,
        ple_tensor_bytes,
    })
}

fn is_relevant_key(key: &str) -> bool {
    key.ends_with(".block_count")
        || key.ends_with(".context_length")
        || key.ends_with(".embedding_length")
        || key.ends_with(".attention.head_count")
        || key.ends_with(".attention.head_count_kv")
        || key.ends_with(".attention.key_length")
        || key.ends_with(".attention.value_length")
        || key.ends_with(".attention.sliding_window")
        || key.ends_with(".expert_count")
        || key.ends_with(".expert_used_count")
}

/// Maps GGML tensor type IDs to (block_elements, block_bytes).
fn ggml_type_bytes(ggml_type: u32, elems: u64) -> u64 {
    let (block_elems, block_bytes): (u64, u64) = match ggml_type {
        0 => (1, 4),     // F32
        1 => (1, 2),     // F16
        2 => (32, 18),   // Q4_0
        3 => (32, 20),   // Q4_1
        6 => (32, 22),   // Q5_0
        7 => (32, 24),   // Q5_1
        8 => (32, 34),   // Q8_0
        9 => (32, 36),   // Q8_1
        10 => (256, 84), // Q2_K
        11 => (256, 110),// Q3_K
        12 => (256, 144),// Q4_K
        13 => (256, 176),// Q5_K
        14 => (256, 210),// Q6_K
        15 => (256, 292),// Q8_K
        16 => (256, 66), // IQ2_XXS
        17 => (256, 74), // IQ2_XS
        18 => (256, 110),// IQ3_XXS
        19 => (256, 50), // IQ1_S
        20 => (32, 18),  // IQ4_NL
        21 => (256, 110),// IQ3_S
        22 => (256, 82), // IQ2_S
        23 => (256, 136),// IQ4_XS
        24 => (1, 1),    // I8
        25 => (1, 2),    // I16
        26 => (1, 4),    // I32
        27 => (1, 8),    // I64
        28 => (1, 8),    // F64
        29 => (256, 56), // IQ1_M
        30 => (1, 2),    // BF16
        34 => (32, 18),  // TQ1_0
        35 => (256, 66), // TQ2_0
        _ => (32, 18),   // Conservative fallback (~4.5 bpw)
    };
    elems.div_ceil(block_elems).saturating_mul(block_bytes)
}

fn skip_array_elements<R: Read + Seek>(reader: &mut R, elem_type: u32, len: u64) -> Result<(), String> {
    let fixed_size: Option<u64> = match elem_type {
        0 | 1 | 7 => Some(1),
        2 | 3 => Some(2),
        4 | 5 | 6 => Some(4),
        10 | 11 | 12 => Some(8),
        _ => None,
    };
    if let Some(sz) = fixed_size {
        let total = len
            .checked_mul(sz)
            .ok_or_else(|| "Overflow skipping GGUF array.".to_string())?;
        let offset = i64::try_from(total)
            .map_err(|_| "GGUF array skip offset too large.".to_string())?;
        reader
            .seek(SeekFrom::Current(offset))
            .map_err(|e| format!("Failed to skip GGUF array: {e}"))?;
        return Ok(());
    }
    if elem_type == 8 {
        for _ in 0..len {
            let _ = read_string(reader)?;
        }
        return Ok(());
    }
    if elem_type == 9 {
        for _ in 0..len {
            let nested_type = read_u32(reader)?;
            let nested_len = read_u64(reader)?;
            if nested_len > MAX_ARRAY_LEN {
                return Err("Nested GGUF array exceeds safety limit.".into());
            }
            skip_array_elements(reader, nested_type, nested_len)?;
        }
        return Ok(());
    }
    Err(format!("Unknown GGUF array element type {elem_type}."))
}

fn read_u8<R: Read>(r: &mut R) -> Result<u8, String> {
    let mut buf = [0u8; 1];
    r.read_exact(&mut buf).map_err(|e| format!("Unexpected EOF in GGUF: {e}"))?;
    Ok(buf[0])
}

fn read_u16<R: Read>(r: &mut R) -> Result<u16, String> {
    let mut buf = [0u8; 2];
    r.read_exact(&mut buf).map_err(|e| format!("Unexpected EOF in GGUF: {e}"))?;
    Ok(u16::from_le_bytes(buf))
}

fn read_u32<R: Read>(r: &mut R) -> Result<u32, String> {
    let mut buf = [0u8; 4];
    r.read_exact(&mut buf).map_err(|e| format!("Unexpected EOF in GGUF: {e}"))?;
    Ok(u32::from_le_bytes(buf))
}

fn read_u64<R: Read>(r: &mut R) -> Result<u64, String> {
    let mut buf = [0u8; 8];
    r.read_exact(&mut buf).map_err(|e| format!("Unexpected EOF in GGUF: {e}"))?;
    Ok(u64::from_le_bytes(buf))
}

fn read_string<R: Read>(r: &mut R) -> Result<String, String> {
    let len = read_u64(r)?;
    if len > MAX_STRING_LEN {
        return Err(format!("GGUF string length ({len}) exceeds safety limit."));
    }
    let mut buf = vec![0u8; len as usize];
    r.read_exact(&mut buf).map_err(|e| format!("Unexpected EOF reading GGUF string: {e}"))?;
    Ok(String::from_utf8_lossy(&buf).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn write_gguf_str(buf: &mut Vec<u8>, s: &str) {
        buf.extend_from_slice(&(s.len() as u64).to_le_bytes());
        buf.extend_from_slice(s.as_bytes());
    }

    #[test]
    fn parses_synthetic_v3_gguf_and_computes_kv() {
        let mut data = Vec::new();
        data.extend_from_slice(b"GGUF");
        data.extend_from_slice(&3u32.to_le_bytes());
        data.extend_from_slice(&2u64.to_le_bytes()); // tensor_count
        data.extend_from_slice(&4u64.to_le_bytes()); // kv_count

        // 1. general.architecture = "llama"
        write_gguf_str(&mut data, "general.architecture");
        data.extend_from_slice(&8u32.to_le_bytes());
        write_gguf_str(&mut data, "llama");

        // 2. llama.block_count = 32
        write_gguf_str(&mut data, "llama.block_count");
        data.extend_from_slice(&4u32.to_le_bytes());
        data.extend_from_slice(&32u32.to_le_bytes());

        // 3. llama.attention.head_count_kv = 8
        write_gguf_str(&mut data, "llama.attention.head_count_kv");
        data.extend_from_slice(&4u32.to_le_bytes());
        data.extend_from_slice(&8u32.to_le_bytes());

        // 4. llama.attention.key_length = 128
        write_gguf_str(&mut data, "llama.attention.key_length");
        data.extend_from_slice(&4u32.to_le_bytes());
        data.extend_from_slice(&128u32.to_le_bytes());

        // Tensor 1: token_embd.weight (F16, 1024 elems -> 2048 bytes)
        write_gguf_str(&mut data, "token_embd.weight");
        data.extend_from_slice(&1u32.to_le_bytes());
        data.extend_from_slice(&1024u64.to_le_bytes());
        data.extend_from_slice(&1u32.to_le_bytes()); // F16
        data.extend_from_slice(&0u64.to_le_bytes());

        // Tensor 2: blk.0.attn_q.weight (Q4_K, 2560 elems -> 1440 bytes)
        write_gguf_str(&mut data, "blk.0.attn_q.weight");
        data.extend_from_slice(&1u32.to_le_bytes());
        data.extend_from_slice(&2560u64.to_le_bytes());
        data.extend_from_slice(&12u32.to_le_bytes()); // Q4_K
        data.extend_from_slice(&2048u64.to_le_bytes());

        let mut cursor = Cursor::new(data);
        let summary = parse_reader(&mut cursor, 5000).unwrap();
        assert_eq!(summary.architecture, "llama");
        assert_eq!(summary.block_count, 32);
        assert_eq!(summary.head_count_kv, 8);
        assert_eq!(summary.key_length, 128);
        assert_eq!(summary.non_layer_bytes, 2048);
        assert_eq!(summary.total_tensor_bytes, 2048 + 1440);
        // Llama 8B F16 KV: 32 * 8 * 128 * 2 * 2 = 131072 bytes/token = 128 KiB/token
        assert_eq!(summary.kv_bytes_per_token(KvType::F16, KvType::F16), 131_072);
        // Q8_0 KV should be roughly half
        assert!(summary.kv_bytes_per_token(KvType::Q8_0, KvType::Q8_0) < 75_000);
    }

    #[test]
    fn rejects_malformed_or_oversized_gguf() {
        let mut bad_magic = Cursor::new(b"NOPE\x03\x00\x00\x00".to_vec());
        assert!(parse_reader(&mut bad_magic, 8).is_err());

        let mut huge_kv = Vec::new();
        huge_kv.extend_from_slice(b"GGUF");
        huge_kv.extend_from_slice(&3u32.to_le_bytes());
        huge_kv.extend_from_slice(&1u64.to_le_bytes());
        huge_kv.extend_from_slice(&999_999u64.to_le_bytes());
        let mut cursor = Cursor::new(huge_kv);
        assert!(parse_reader(&mut cursor, 24).is_err());
    }

    #[test]
    fn ple_detection_avoids_false_positives_and_detects_real_ple() {
        let mut data = Vec::new();
        data.extend_from_slice(b"GGUF");
        data.extend_from_slice(&3u32.to_le_bytes());
        data.extend_from_slice(&1u64.to_le_bytes()); // tensor_count
        data.extend_from_slice(&0u64.to_le_bytes()); // kv_count
        write_gguf_str(&mut data, "blk.0.sample_proj.weight");
        data.extend_from_slice(&1u32.to_le_bytes());
        data.extend_from_slice(&256u64.to_le_bytes());
        data.extend_from_slice(&1u32.to_le_bytes());
        data.extend_from_slice(&0u64.to_le_bytes());

        let mut cursor = Cursor::new(data);
        let summary = parse_reader(&mut cursor, 1024).unwrap();
        assert!(!summary.has_ple, "substring 'ple' in 'sample' must not trigger has_ple");

        let mut ple_data = Vec::new();
        ple_data.extend_from_slice(b"GGUF");
        ple_data.extend_from_slice(&3u32.to_le_bytes());
        ple_data.extend_from_slice(&1u64.to_le_bytes());
        ple_data.extend_from_slice(&0u64.to_le_bytes());
        write_gguf_str(&mut ple_data, "per_layer_token_embd.weight");
        ple_data.extend_from_slice(&1u32.to_le_bytes());
        ple_data.extend_from_slice(&512u64.to_le_bytes());
        ple_data.extend_from_slice(&1u32.to_le_bytes());
        ple_data.extend_from_slice(&0u64.to_le_bytes());

        let mut ple_cursor = Cursor::new(ple_data);
        let ple_summary = parse_reader(&mut ple_cursor, 2048).unwrap();
        assert!(ple_summary.has_ple);
        assert_eq!(ple_summary.ple_tensor_bytes, 1024);
    }

    #[test]
    fn sliding_window_kv_estimate_is_conservative_for_hybrid_models() {
        let mut s = GgufSummary::fallback_from_bytes(4_000_000_000);
        s.sliding_window = None;
        let full = s.estimate_kv_bytes(4096, 1, KvType::F16, KvType::F16);
        s.sliding_window = Some(1024);
        let hybrid = s.estimate_kv_bytes(4096, 1, KvType::F16, KvType::F16);
        assert!(hybrid < full, "hybrid SWA should be smaller than full context");
        assert!(
            hybrid > full / 2,
            "hybrid SWA should not underestimate as if every layer were capped at 1024"
        );
    }
}
