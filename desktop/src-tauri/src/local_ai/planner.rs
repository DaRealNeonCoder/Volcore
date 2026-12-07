//! Rust-owned capacity planner and deterministic launch-argument builder for local inference.

use super::{
    capabilities::{FitParamsEstimate, RuntimeCapabilities},
    gguf::{GgufSummary, KvType},
    models::Device,
    profile::{
        FlashAttnMode, InferenceProfile, KvPlacement, LazyMode, LoadMode, PlacementMode,
    },
    resources::{is_shared_memory_gpu, HostResources},
};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanWarning {
    pub severity: String, // "info" | "warning"
    pub code: String,
    pub message: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TierEstimates {
    pub gpu_weights_mib: u64,
    pub gpu_kv_mib: u64,
    pub gpu_compute_mib: u64,
    pub gpu_total_mib: u64,
    pub gpu_budget_mib: u64,
    pub gpu_reserve_mib: u64,
    pub is_shared_memory_gpu: bool,
    pub ram_weights_mib: u64,
    pub ram_kv_mib: u64,
    pub ram_compute_mib: u64,
    pub ram_total_mib: u64,
    pub ram_budget_mib: u64,
    pub ram_reserve_mib: u64,
    pub file_bytes: u64,
    pub peak_staging_bytes: u64,
    pub volume_free_bytes: u64,
    pub volume_floor_bytes: u64,
    pub estimated_ssd_read_bytes_per_token: u64,
    pub used_fit_params_probe: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InferencePlan {
    pub feasible: bool,
    pub effective_placement: PlacementMode,
    pub effective_device_id: Option<String>,
    pub effective_device_name: Option<String>,
    pub effective_gpu_layers: i32,
    pub total_layers: u32,
    pub use_fit: bool,
    pub fit_target_mib: Option<u64>,
    pub effective_ctx_size: u32,
    pub effective_slots: u32,
    pub effective_batch_size: u32,
    pub effective_ubatch_size: u32,
    pub effective_kv_placement: KvPlacement,
    pub effective_cache_type_k: KvType,
    pub effective_cache_type_v: KvType,
    pub effective_cache_ram_mib: i32,
    pub effective_load_mode: LoadMode,
    pub effective_lazy_mode: LazyMode,
    pub estimates: TierEstimates,
    pub warnings: Vec<PlanWarning>,
    pub blockers: Vec<String>,
    pub alternatives: Vec<String>,
    pub launch_args: Vec<String>,
    pub acknowledgement_key: Option<String>,
    pub acknowledgement_prompt: Option<String>,
}

pub struct PlanInput<'a> {
    pub summary: &'a GgufSummary,
    pub profile: &'a InferenceProfile,
    pub devices: &'a [Device],
    pub capabilities: &'a RuntimeCapabilities,
    pub resources: &'a HostResources,
    pub fit_probe: Option<&'a FitParamsEstimate>,
    pub is_downloaded: bool,
    pub partial_bytes: u64,
}

fn bytes_to_mib_ceil(bytes: u64) -> u64 {
    bytes.div_ceil(1024 * 1024)
}

fn recommended_gpu_reserve_mib(device: &Device) -> u64 {
    if device.total_mib <= 4608 {
        768
    } else {
        1024.min(device.total_mib / 4)
    }
}

fn recommended_ram_reserve_mib(ram_total_mib: u64) -> u64 {
    let twenty_pct = ram_total_mib / 5;
    let floor = if ram_total_mib <= 6144 { 1024 } else { 2048 };
    twenty_pct.max(floor).min(ram_total_mib / 2)
}

fn estimate_compute_mib(
    summary: &GgufSummary,
    ubatch: u32,
    ctx_size: u32,
    slots: u32,
    flash_attn: FlashAttnMode,
) -> u64 {
    let emb = u64::from(summary.embedding_length.unwrap_or(4096));
    let heads = u64::from(summary.head_count.unwrap_or(32).max(1));
    // Base runtime/backend graph buffer + activation/FFN scratch scaling with embedding width & microbatch.
    let base_mib = 96u64;
    let act_mib = (emb.saturating_mul(u64::from(ubatch)).saturating_mul(24)) / (1024 * 1024);
    // Attention scratch scales with context, microbatch, and head count (reduced when flash attention is enabled).
    let attn_raw_mib = (u64::from(ctx_size)
        .saturating_mul(u64::from(ubatch))
        .saturating_mul(heads)
        .saturating_mul(2))
        / (1024 * 1024 * 16);
    let attn_mib = match flash_attn {
        FlashAttnMode::Off => attn_raw_mib,
        FlashAttnMode::Auto | FlashAttnMode::On => attn_raw_mib / 3,
    };
    let slot_overhead = u64::from(slots.saturating_sub(1)) * 32;
    base_mib
        .saturating_add(act_mib)
        .saturating_add(attn_mib)
        .saturating_add(slot_overhead)
        .clamp(128, 2048)
}

pub fn build_plan(input: PlanInput<'_>) -> InferencePlan {
    let profile = input.profile.clone().sanitize();
    let summary = input.summary;
    let caps = input.capabilities;
    let res = input.resources;

    let mut warnings = Vec::new();
    let mut blockers = Vec::new();
    let mut alternatives = Vec::new();

    // 1. Select candidate GPU device (prefer discrete over shared-memory iGPU in Auto).
    let selected_device: Option<&Device> = match profile.device_id.as_deref() {
        Some(id) if !id.is_empty() => input.devices.iter().find(|d| d.id == id),
        _ => input
            .devices
            .iter()
            .filter(|d| !is_shared_memory_gpu(&d.name))
            .max_by_key(|d| d.free_mib)
            .or_else(|| input.devices.iter().max_by_key(|d| d.free_mib)),
    };

    if let Some(req_id) = profile.device_id.as_deref() {
        if !req_id.is_empty()
            && selected_device.is_none()
            && profile.placement != PlacementMode::CpuOnly
        {
            blockers.push(format!(
                "Selected GPU '{req_id}' is no longer available. Refresh devices or switch to Auto / CPU-only."
            ));
        }
    }

    // 2. Compute RAM and GPU reserves/budgets.
    let rec_ram_reserve = recommended_ram_reserve_mib(res.ram_total_mib);
    let ram_reserve_mib = profile.ram_reserve_mib.unwrap_or(rec_ram_reserve);
    if profile.ram_reserve_mib.is_some_and(|r| r < rec_ram_reserve) {
        warnings.push(PlanWarning {
            severity: "warning".into(),
            code: "low_ram_reserve".into(),
            message: format!(
                "RAM reserve ({ram_reserve_mib} MiB) is below the recommended {rec_ram_reserve} MiB; OS paging or app slowdowns may occur."
            ),
        });
    }
    let ram_budget_mib = res.ram_available_mib.saturating_sub(ram_reserve_mib);

    let (gpu_reserve_mib, gpu_budget_mib, shared_gpu) = match selected_device {
        Some(dev) => {
            let rec = recommended_gpu_reserve_mib(dev);
            let reserve = profile.gpu_reserve_mib.unwrap_or(rec);
            if profile.gpu_reserve_mib.is_some_and(|r| r < rec) {
                warnings.push(PlanWarning {
                    severity: "warning".into(),
                    code: "low_gpu_reserve".into(),
                    message: format!(
                        "GPU reserve ({reserve} MiB) is below the recommended {rec} MiB for {}.",
                        dev.name
                    ),
                });
            }
            (
                reserve,
                dev.free_mib.saturating_sub(reserve),
                is_shared_memory_gpu(&dev.name),
            )
        }
        None => (0, 0, false),
    };

    // 3. Determine effective placement mode.
    let mut effective_placement = profile.placement;
    if effective_placement == PlacementMode::Auto {
        if selected_device.is_some() && gpu_budget_mib >= 384 {
            effective_placement = PlacementMode::GpuRam;
        } else {
            effective_placement = PlacementMode::CpuOnly;
            warnings.push(PlanWarning {
                severity: "info".into(),
                code: "auto_cpu_fallback".into(),
                message: if selected_device.is_none() {
                    "No GPU detected; Auto selected CPU-only placement.".into()
                } else {
                    format!(
                        "Available GPU budget ({gpu_budget_mib} MiB) is too small; Auto selected CPU-only placement."
                    )
                },
            });
        }
    }

    if effective_placement == PlacementMode::GpuRam && selected_device.is_none() {
        blockers.push("GPU + RAM placement requires an available GPU. Switch to Auto or CPU-only.".into());
        alternatives.push("Switch placement to CPU-only".into());
    }

    // 4. KV & compute estimates.
    let kv_bytes = summary.estimate_kv_bytes(
        profile.ctx_size,
        profile.slots,
        profile.cache_type_k,
        profile.cache_type_v,
    );
    let kv_mib = bytes_to_mib_ceil(kv_bytes);
    let compute_mib = estimate_compute_mib(
        summary,
        profile.ubatch_size,
        profile.ctx_size,
        profile.slots,
        profile.flash_attn,
    );

    let total_layers = summary.block_count.max(1);
    let layer_mib = bytes_to_mib_ceil(summary.layer_bytes_avg).max(1);
    let non_layer_mib = bytes_to_mib_ceil(summary.non_layer_bytes);
    let total_weight_mib = bytes_to_mib_ceil(summary.total_tensor_bytes.max(summary.file_bytes));

    // 5. Layer split calculation.
    let mut effective_kv_placement = profile.kv_placement;
    let mut effective_gpu_layers: i32 = 0;
    let mut gpu_weights_mib = 0u64;
    let mut gpu_kv_mib = 0u64;
    let mut gpu_compute_mib = 0u64;
    let mut ram_weights_mib = total_weight_mib;
    let mut ram_kv_mib = kv_mib;
    let mut ram_compute_mib = 64u64;
    let mut use_fit = false;
    let mut fit_target_mib = None;
    let mut used_fit_params_probe = false;

    if effective_placement == PlacementMode::CpuOnly {
        effective_gpu_layers = 0;
        effective_kv_placement = KvPlacement::Ram;
        ram_compute_mib = compute_mib;
    } else if effective_placement == PlacementMode::GpuRam
        || effective_placement == PlacementMode::SsdWeights
    {
        if let Some(explicit_ngl) = profile.gpu_layers {
            let ngl = explicit_ngl.min(total_layers as i32);
            effective_gpu_layers = ngl;
            if ngl == 0 {
                effective_kv_placement = KvPlacement::Ram;
                ram_compute_mib = compute_mib;
            } else {
                let offloaded_layers_mib = u64::from(ngl as u32) * layer_mib;
                let include_output_on_gpu = ngl as u32 >= total_layers;
                gpu_weights_mib = offloaded_layers_mib
                    + if include_output_on_gpu {
                        non_layer_mib
                    } else {
                        non_layer_mib / 2
                    };
                gpu_weights_mib = gpu_weights_mib.min(total_weight_mib);
                ram_weights_mib = total_weight_mib.saturating_sub(gpu_weights_mib);

                match effective_kv_placement {
                    KvPlacement::FollowLayers => {
                        let frac_kv = (kv_mib * u64::from(ngl as u32)) / u64::from(total_layers);
                        gpu_kv_mib = frac_kv.max(kv_mib.min(64));
                        ram_kv_mib = kv_mib.saturating_sub(gpu_kv_mib);
                    }
                    KvPlacement::Ram => {
                        gpu_kv_mib = 0;
                        ram_kv_mib = kv_mib;
                    }
                }
                gpu_compute_mib = compute_mib;
                ram_compute_mib = 64;
            }
        } else {
            // Auto GPU layers: prefer llama-fit-params probe if available and matching, else analytical fit.
            let mut analytical_ngl = 0u32;
            let kv_on_gpu = if effective_kv_placement == KvPlacement::FollowLayers {
                kv_mib
            } else {
                0
            };
            let overhead_gpu = compute_mib + kv_on_gpu;
            if gpu_budget_mib > overhead_gpu + layer_mib {
                let avail_for_weights = gpu_budget_mib - overhead_gpu;
                if avail_for_weights >= total_weight_mib {
                    analytical_ngl = total_layers;
                } else {
                    let after_emb = avail_for_weights.saturating_sub(non_layer_mib / 2);
                    analytical_ngl = (after_emb / layer_mib).min(total_layers as u64) as u32;
                }
            }

            // If Auto with KV on GPU can't fit even 1 layer, try moving KV to RAM.
            if analytical_ngl == 0
                && effective_kv_placement == KvPlacement::FollowLayers
                && caps.has_no_kv_offload
                && gpu_budget_mib > compute_mib + layer_mib
            {
                effective_kv_placement = KvPlacement::Ram;
                let avail_for_weights = gpu_budget_mib - compute_mib;
                analytical_ngl = (avail_for_weights.saturating_sub(non_layer_mib / 2) / layer_mib)
                    .min(total_layers as u64) as u32;
                if analytical_ngl > 0 {
                    warnings.push(PlanWarning {
                        severity: "info".into(),
                        code: "kv_offloaded_to_ram".into(),
                        message: "Auto kept live KV cache in system RAM so more model layers fit on the GPU.".into(),
                    });
                }
            }

            effective_gpu_layers = analytical_ngl as i32;
            if let Some(probe) = input.fit_probe {
                used_fit_params_probe = true;
                gpu_weights_mib = probe.gpu_model_mib;
                gpu_kv_mib = probe.gpu_context_mib;
                gpu_compute_mib = probe.gpu_compute_mib;
                ram_weights_mib = probe.host_model_mib;
                ram_kv_mib = probe.host_context_mib;
                ram_compute_mib = probe.host_compute_mib.max(64);
                if let Some(ngl) = probe.fitted_ngl {
                    effective_gpu_layers = if ngl < 0 {
                        total_layers as i32
                    } else {
                        ngl.min(total_layers as i32)
                    };
                }
            } else if effective_gpu_layers > 0 {
                let ngl = effective_gpu_layers as u32;
                gpu_weights_mib = (u64::from(ngl) * layer_mib
                    + if ngl >= total_layers {
                        non_layer_mib
                    } else {
                        non_layer_mib / 2
                    })
                .min(total_weight_mib);
                ram_weights_mib = total_weight_mib.saturating_sub(gpu_weights_mib);
                if effective_kv_placement == KvPlacement::FollowLayers {
                    gpu_kv_mib = (kv_mib * u64::from(ngl)) / u64::from(total_layers);
                    ram_kv_mib = kv_mib.saturating_sub(gpu_kv_mib);
                } else {
                    gpu_kv_mib = 0;
                    ram_kv_mib = kv_mib;
                }
                gpu_compute_mib = compute_mib;
                ram_compute_mib = 64;
            } else {
                // 0 layers fit on GPU -> fallback to CPU-only if Auto
                if profile.placement == PlacementMode::Auto {
                    effective_placement = PlacementMode::CpuOnly;
                    effective_kv_placement = KvPlacement::Ram;
                    ram_weights_mib = total_weight_mib;
                    ram_kv_mib = kv_mib;
                    ram_compute_mib = compute_mib;
                    warnings.push(PlanWarning {
                        severity: "info".into(),
                        code: "auto_zero_gpu_layers".into(),
                        message: "No transformer layers fit within the GPU budget; falling back to CPU-only.".into(),
                    });
                }
            }

            if caps.has_fit
                && caps.has_fit_target
                && profile.placement == PlacementMode::Auto
                && effective_placement == PlacementMode::GpuRam
                && effective_gpu_layers == total_layers as i32
            {
                use_fit = true;
                fit_target_mib = Some(gpu_reserve_mib);
            }
        }
    }

    let gpu_total_mib = gpu_weights_mib + gpu_kv_mib + gpu_compute_mib;
    let ram_total_mib = ram_weights_mib + ram_kv_mib + ram_compute_mib;

    // 6. Validate memory budgets (GPU + RAM, without double counting shared-memory iGPUs).
    if effective_placement != PlacementMode::CpuOnly && selected_device.is_some() && gpu_total_mib > gpu_budget_mib {
        blockers.push(format!(
            "Estimated GPU memory ({gpu_total_mib} MiB) exceeds the GPU budget ({gpu_budget_mib} MiB)."
        ));
        alternatives.push("Lower GPU layers or switch placement to Auto / CPU-only".into());
    }

    let mut estimated_ssd_read_bytes_per_token = 0u64;
    let mut acknowledgement_key = None;
    let mut acknowledgement_prompt = None;

    let effective_physical_ram_used = if shared_gpu {
        gpu_total_mib + ram_total_mib
    } else {
        ram_total_mib
    };

    if effective_placement == PlacementMode::SsdWeights {
        let resident_cap = ram_budget_mib;
        let overflow_mib = effective_physical_ram_used.saturating_sub(resident_cap);
        if summary.has_ple && profile.ssd.lazy_mode != LazyMode::Off {
            // PLE fetches sparse per-layer embedding rows from disk.
            estimated_ssd_read_bytes_per_token = (summary.ple_tensor_bytes / u64::from(total_layers)).max(4 * 1024 * 1024);
        } else if summary.expert_count > 0 && profile.ssd.cpu_moe && overflow_mib > 0 {
            let active_frac_bytes = (summary.expert_tensor_bytes * u64::from(summary.expert_used_count.max(1)))
                / u64::from(summary.expert_count.max(1));
            estimated_ssd_read_bytes_per_token = active_frac_bytes;
        } else if overflow_mib > 0 {
            if !profile.ssd.allow_oversize_mmap {
                blockers.push(format!(
                    "Host working set ({effective_physical_ram_used} MiB) exceeds available RAM budget ({ram_budget_mib} MiB). Enable experimental oversize mmap in SSD options to attempt paging."
                ));
                alternatives.push("Enable experimental oversize mmap in SSD options".into());
                alternatives.push("Choose a smaller quantization (e.g. Q4_K_M)".into());
            } else {
                estimated_ssd_read_bytes_per_token = overflow_mib * 1024 * 1024;
                let key = format!("ssd-mmap-{}-{}", summary.file_bytes, res.model_volume.mount_point);
                acknowledgement_key = Some(key.clone());
                let est_gb = (estimated_ssd_read_bytes_per_token as f64) / 1e9;
                acknowledgement_prompt = Some(format!(
                    "Estimate: this model may read up to ~{est_gb:.1} GB from your SSD per generated token if weights miss RAM. Existing model weights remain read-only. Continue with SSD-backed weights?"
                ));
                if profile.ssd.read_probe_acknowledged_key.as_deref() != Some(key.as_str()) {
                    warnings.push(PlanWarning {
                        severity: "warning".into(),
                        code: "ssd_oversize_mmap".into(),
                        message: format!(
                            "Experimental SSD mmap: ~{est_gb:.1} GB/token estimated miss traffic when RAM ({ram_budget_mib} MiB) cannot hold all CPU weights."
                        ),
                    });
                }
            }
        }
    } else if effective_physical_ram_used > ram_budget_mib {
        blockers.push(format!(
            "Estimated RAM needed ({effective_physical_ram_used} MiB) exceeds available host RAM budget ({ram_budget_mib} MiB)."
        ));
        if profile.ctx_size > 2048 {
            alternatives.push("Reduce context size from 4096 to 2048".into());
        }
        if profile.cache_type_k == KvType::F16 {
            alternatives.push("Switch KV cache type to Q8_0".into());
        }
        alternatives.push("Choose a smaller model or quantization (e.g. Qwen3-4B Q4_K_M)".into());
        alternatives.push("Try experimental SSD-backed weights".into());
    }

    // 7. Volume free space & peak staging check.
    let peak_staging_bytes = if input.is_downloaded {
        0
    } else {
        summary.file_bytes.saturating_sub(input.partial_bytes)
    };
    let volume_floor_bytes = profile
        .ssd
        .volume_floor_mib
        .map(|m| m * 1024 * 1024)
        .unwrap_or(res.model_volume.recommended_floor_bytes);
    if !input.is_downloaded && res.model_volume.total_bytes > 0 {
        let after = res
            .model_volume
            .free_bytes_available
            .saturating_sub(peak_staging_bytes);
        if res.model_volume.free_bytes_available < peak_staging_bytes || after < volume_floor_bytes {
            let need_gib = (peak_staging_bytes + volume_floor_bytes) as f64 / (1024.0 * 1024.0 * 1024.0);
            let free_gib = res.model_volume.free_bytes_available as f64 / (1024.0 * 1024.0 * 1024.0);
            blockers.push(format!(
                "Insufficient space on {} ({free_gib:.1} GiB free; needs {need_gib:.1} GiB including volume headroom).",
                res.model_volume.mount_point
            ));
            alternatives.push("Select a different model directory on another volume".into());
        }
    }

    if res.model_volume.health.critical_warning {
        warnings.push(PlanWarning {
            severity: "warning".into(),
            code: "drive_health_warning".into(),
            message: format!(
                "Drive {} reported a health warning ({}). Avoid heavy writes.",
                res.model_volume.mount_point, res.model_volume.health.status_label
            ),
        });
    }

    // 8. Prompt cache RAM cap on constrained hosts.
    let effective_cache_ram_mib = profile.cache_ram_mib.unwrap_or_else(|| {
        if res.ram_total_mib <= 16384 {
            256
        } else {
            1024
        }
    });

    // 9. Effective load/lazy mode.
    let effective_load_mode = if effective_placement == PlacementMode::SsdWeights {
        LoadMode::Mmap
    } else {
        profile.ssd.load_mode
    };
    let effective_lazy_mode = if effective_placement == PlacementMode::SsdWeights && summary.has_ple {
        if profile.ssd.lazy_mode == LazyMode::Off {
            LazyMode::Off
        } else {
            LazyMode::On
        }
    } else {
        profile.ssd.lazy_mode
    };

    // 10. Build deterministic launch args (no arbitrary user flags!).
    let mut args = vec![
        "--ctx-size".to_string(),
        profile.ctx_size.to_string(),
        "--parallel".to_string(),
        profile.slots.to_string(),
        "--batch-size".to_string(),
        profile.batch_size.to_string(),
        "--ubatch-size".to_string(),
        profile.ubatch_size.to_string(),
    ];

    if effective_placement == PlacementMode::CpuOnly {
        args.extend([
            "--device".into(),
            "none".into(),
            "--n-gpu-layers".into(),
            "0".into(),
        ]);
        if caps.has_fit {
            args.extend(["--fit".into(), "off".into()]);
        }
    } else if let Some(dev) = selected_device {
        args.extend([
            "--device".into(),
            dev.id.clone(),
            "--split-mode".into(),
            "none".into(),
        ]);
        if use_fit && caps.has_fit {
            args.extend(["--fit".into(), "on".into()]);
            if let Some(target) = fit_target_mib {
                if caps.has_fit_target {
                    args.extend(["--fit-target".into(), target.to_string()]);
                }
            }
        } else {
            args.extend(["--n-gpu-layers".into(), effective_gpu_layers.to_string()]);
            if caps.has_fit {
                args.extend(["--fit".into(), "off".into()]);
            }
        }
    }

    if effective_kv_placement == KvPlacement::Ram && caps.has_no_kv_offload {
        args.push("--no-kv-offload".into());
    }
    if caps.has_cache_type_k {
        args.extend([
            "--cache-type-k".into(),
            profile.cache_type_k.as_llama_arg().into(),
        ]);
    }
    if caps.has_cache_type_v {
        args.extend([
            "--cache-type-v".into(),
            profile.cache_type_v.as_llama_arg().into(),
        ]);
    }
    if caps.has_flash_attn {
        let fa = match profile.flash_attn {
            FlashAttnMode::Auto => "auto",
            FlashAttnMode::On => "on",
            FlashAttnMode::Off => "off",
        };
        args.extend(["--flash-attn".into(), fa.into()]);
    }
    if let Some(t) = profile.threads {
        args.extend(["--threads".into(), t.to_string()]);
    }
    if let Some(tb) = profile.threads_batch {
        args.extend(["--threads-batch".into(), tb.to_string()]);
    }
    if caps.has_cache_ram {
        args.extend(["--cache-ram".into(), effective_cache_ram_mib.to_string()]);
    }
    if caps.has_load_mode && effective_load_mode != LoadMode::Auto {
        let lm = match effective_load_mode {
            LoadMode::Auto => "auto",
            LoadMode::Mmap => "mmap",
            LoadMode::None => "none",
        };
        args.extend(["--load-mode".into(), lm.into()]);
    }
    if caps.has_lazy_mode && effective_lazy_mode != LazyMode::Auto {
        let lzm = match effective_lazy_mode {
            LazyMode::Auto => "auto",
            LazyMode::On => "on",
            LazyMode::Off => "off",
        };
        args.extend(["--lazy-mode".into(), lzm.into()]);
    }
    if caps.has_no_repack && profile.ssd.no_repack {
        args.push("--no-repack".into());
    }
    if profile.ssd.cpu_moe && caps.has_cpu_moe {
        args.push("--cpu-moe".into());
    } else if let Some(nc) = profile.ssd.n_cpu_moe {
        if caps.has_n_cpu_moe {
            args.extend(["--n-cpu-moe".into(), nc.to_string()]);
        }
    }
    if let Some(mc) = profile.ssd.moe_cache_mib {
        if caps.has_moe_cache_mib {
            args.extend(["--moe-cache-mib".into(), mc.to_string()]);
        }
    }

    InferencePlan {
        feasible: blockers.is_empty(),
        effective_placement,
        effective_device_id: if effective_placement == PlacementMode::CpuOnly {
            None
        } else {
            selected_device.map(|d| d.id.clone())
        },
        effective_device_name: if effective_placement == PlacementMode::CpuOnly {
            None
        } else {
            selected_device.map(|d| d.name.clone())
        },
        effective_gpu_layers,
        total_layers,
        use_fit,
        fit_target_mib,
        effective_ctx_size: profile.ctx_size,
        effective_slots: profile.slots,
        effective_batch_size: profile.batch_size,
        effective_ubatch_size: profile.ubatch_size,
        effective_kv_placement,
        effective_cache_type_k: profile.cache_type_k,
        effective_cache_type_v: profile.cache_type_v,
        effective_cache_ram_mib,
        effective_load_mode,
        effective_lazy_mode,
        estimates: TierEstimates {
            gpu_weights_mib,
            gpu_kv_mib,
            gpu_compute_mib,
            gpu_total_mib,
            gpu_budget_mib,
            gpu_reserve_mib,
            is_shared_memory_gpu: shared_gpu,
            ram_weights_mib,
            ram_kv_mib,
            ram_compute_mib,
            ram_total_mib,
            ram_budget_mib,
            ram_reserve_mib,
            file_bytes: summary.file_bytes,
            peak_staging_bytes,
            volume_free_bytes: res.model_volume.free_bytes_available,
            volume_floor_bytes,
            estimated_ssd_read_bytes_per_token,
            used_fit_params_probe,
        },
        warnings,
        blockers,
        alternatives,
        launch_args: args,
        acknowledgement_key,
        acknowledgement_prompt,
    }
}

/// Builds a single bounded fallback profile for Auto-owned settings after an initial
/// GPU allocation / OOM failure during startup. Honors manual constraints (returns `None`
/// for non-Auto placements or explicit GPU layer overrides) and never enables SSD writes
/// or silently shrinks `ctx_size`.
pub fn build_oom_fallback_profile(
    profile: &InferenceProfile,
    failed_plan: &InferencePlan,
) -> Option<(InferenceProfile, String)> {
    if profile.placement != PlacementMode::Auto || profile.gpu_layers.is_some() {
        return None;
    }
    if failed_plan.effective_placement != PlacementMode::GpuRam {
        return None;
    }

    let mut next = profile.clone().sanitize();
    next.ubatch_size = (failed_plan.effective_ubatch_size / 2).max(128);
    next.kv_placement = KvPlacement::Ram;

    if failed_plan.effective_gpu_layers > 2 {
        let reduced_layers = failed_plan.effective_gpu_layers / 2;
        next.placement = PlacementMode::GpuRam;
        next.gpu_layers = Some(reduced_layers);
        let reason = format!(
            "reduced GPU layers from {} to {}, moved KV to RAM, and lowered ubatch to {}",
            failed_plan.effective_gpu_layers, reduced_layers, next.ubatch_size
        );
        Some((next, reason))
    } else {
        next.placement = PlacementMode::CpuOnly;
        next.gpu_layers = Some(0);
        let reason = "switched to CPU-only placement after GPU allocation failure".to_string();
        Some((next, reason))
    }
}

pub fn looks_like_allocation_failure(err: &str) -> bool {
    let lower = err.to_ascii_lowercase();
    lower.contains("out of memory")
        || lower.contains("outofdevicememory")
        || lower.contains("outofhostmemory")
        || lower.contains("failed to allocate")
        || lower.contains("oom")
        || lower.contains("ggml_vulkan")
        || lower.contains("cudaMalloc".to_ascii_lowercase().as_str())
        || lower.contains("alloc")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local_ai::resources::{DriveHealth, VolumeInfo};

    fn sample_resources(ram_avail_mib: u64, ram_total_mib: u64, free_disk_gib: u64) -> HostResources {
        let gib = 1024 * 1024 * 1024;
        HostResources {
            ram_total_mib,
            ram_available_mib: ram_avail_mib,
            commit_total_mib: None,
            commit_limit_mib: None,
            cpu_threads: 8,
            model_volume: VolumeInfo {
                path: "C:\\models".into(),
                mount_point: "C:\\".into(),
                total_bytes: 120 * gib,
                free_bytes_available: free_disk_gib * gib,
                recommended_floor_bytes: 12 * gib,
                health: DriveHealth::default(),
            },
            cache_volume: None,
            share_physical_device: None,
            sampled_at_ms: 0,
        }
    }

    fn all_caps() -> RuntimeCapabilities {
        RuntimeCapabilities {
            version_line: "b12655".into(),
            build_number: Some(12655),
            has_fit: true,
            has_fit_target: true,
            has_no_kv_offload: true,
            has_cache_type_k: true,
            has_cache_type_v: true,
            has_flash_attn: true,
            has_load_mode: true,
            has_lazy_mode: true,
            has_no_repack: true,
            has_cache_ram: true,
            has_cpu_moe: true,
            has_n_cpu_moe: true,
            has_moe_cache_mib: true,
            has_slot_save_path: true,
            has_device_none: true,
            fit_params_bin: None,
        }
    }

    #[test]
    fn plans_8b_q4_across_4gb_vram_and_16gb_ram() {
        let summary = GgufSummary::fallback_from_bytes(5_027_783_488); // ~4.68 GiB Qwen3-8B Q4
        let devices = vec![Device {
            id: "Vulkan0".into(),
            name: "NVIDIA GeForce RTX 3050".into(),
            free_mib: 3584,
            total_mib: 4096,
        }];
        let res = sample_resources(12_288, 16_384, 60);
        let profile = InferenceProfile::default();
        let caps = all_caps();
        let plan = build_plan(PlanInput {
            summary: &summary,
            profile: &profile,
            devices: &devices,
            capabilities: &caps,
            resources: &res,
            fit_probe: None,
            is_downloaded: true,
            partial_bytes: 0,
        });
        assert!(plan.feasible, "blockers: {:?}", plan.blockers);
        assert_eq!(plan.effective_placement, PlacementMode::GpuRam);
        assert!(plan.effective_gpu_layers > 0 && plan.effective_gpu_layers < summary.block_count as i32);
        assert!(plan.estimates.gpu_total_mib <= plan.estimates.gpu_budget_mib);
        assert!(plan.estimates.ram_total_mib <= plan.estimates.ram_budget_mib);
    }

    #[test]
    fn cpu_only_works_with_empty_gpu_list() {
        let summary = GgufSummary::fallback_from_bytes(1_117_320_736); // 1.5B Q4
        let res = sample_resources(6_000, 8_192, 50);
        let mut profile = InferenceProfile::default();
        profile.placement = PlacementMode::CpuOnly;
        let caps = all_caps();
        let plan = build_plan(PlanInput {
            summary: &summary,
            profile: &profile,
            devices: &[],
            capabilities: &caps,
            resources: &res,
            fit_probe: None,
            is_downloaded: true,
            partial_bytes: 0,
        });
        assert!(plan.feasible);
        assert_eq!(plan.effective_placement, PlacementMode::CpuOnly);
        assert_eq!(plan.effective_gpu_layers, 0);
        assert!(plan.launch_args.windows(2).any(|w| w == ["--device", "none"]));
    }

    #[test]
    fn rejects_insufficient_disk_space_before_download() {
        let summary = GgufSummary::fallback_from_bytes(16_564_259_744); // ~15.4 GiB
        let res = sample_resources(12_000, 16_000, 20); // 20 GiB free, 12 GiB floor -> only 8 GiB usable
        let profile = InferenceProfile::default();
        let caps = all_caps();
        let plan = build_plan(PlanInput {
            summary: &summary,
            profile: &profile,
            devices: &[],
            capabilities: &caps,
            resources: &res,
            fit_probe: None,
            is_downloaded: false,
            partial_bytes: 0,
        });
        assert!(!plan.feasible);
        assert!(plan.blockers.iter().any(|b| b.contains("Insufficient space")));
    }

    #[test]
    fn context_kv_microbatch_and_reserve_affect_projection() {
        let summary = GgufSummary::fallback_from_bytes(5_027_783_488);
        let devices = vec![Device {
            id: "Vulkan0".into(),
            name: "NVIDIA GeForce RTX 3050".into(),
            free_mib: 3584,
            total_mib: 4096,
        }];
        let res = sample_resources(12_288, 16_384, 60);
        let caps = all_caps();
        let base_profile = InferenceProfile::default();
        let base = build_plan(PlanInput {
            summary: &summary,
            profile: &base_profile,
            devices: &devices,
            capabilities: &caps,
            resources: &res,
            fit_probe: None,
            is_downloaded: true,
            partial_bytes: 0,
        });

        let mut big_ctx = base_profile.clone();
        big_ctx.ctx_size = 16_384;
        let p_ctx = build_plan(PlanInput {
            summary: &summary,
            profile: &big_ctx,
            devices: &devices,
            capabilities: &caps,
            resources: &res,
            fit_probe: None,
            is_downloaded: true,
            partial_bytes: 0,
        });
        assert!(
            p_ctx.estimates.gpu_kv_mib + p_ctx.estimates.ram_kv_mib
                > base.estimates.gpu_kv_mib + base.estimates.ram_kv_mib
        );

        let mut q8_kv = base_profile.clone();
        q8_kv.cache_type_k = KvType::Q8_0;
        q8_kv.cache_type_v = KvType::Q8_0;
        let p_q8 = build_plan(PlanInput {
            summary: &summary,
            profile: &q8_kv,
            devices: &devices,
            capabilities: &caps,
            resources: &res,
            fit_probe: None,
            is_downloaded: true,
            partial_bytes: 0,
        });
        assert!(
            p_q8.estimates.gpu_kv_mib + p_q8.estimates.ram_kv_mib
                < base.estimates.gpu_kv_mib + base.estimates.ram_kv_mib
        );

        let mut big_ubatch = base_profile.clone();
        big_ubatch.batch_size = 4096;
        big_ubatch.ubatch_size = 2048;
        let p_ub = build_plan(PlanInput {
            summary: &summary,
            profile: &big_ubatch,
            devices: &devices,
            capabilities: &caps,
            resources: &res,
            fit_probe: None,
            is_downloaded: true,
            partial_bytes: 0,
        });
        assert!(p_ub.estimates.gpu_compute_mib > base.estimates.gpu_compute_mib);

        let mut high_reserve = base_profile.clone();
        high_reserve.gpu_reserve_mib = Some(2048);
        let p_res = build_plan(PlanInput {
            summary: &summary,
            profile: &high_reserve,
            devices: &devices,
            capabilities: &caps,
            resources: &res,
            fit_probe: None,
            is_downloaded: true,
            partial_bytes: 0,
        });
        assert!(p_res.estimates.gpu_budget_mib < base.estimates.gpu_budget_mib);
        assert!(p_res.effective_gpu_layers < base.effective_gpu_layers);
    }

    #[test]
    fn oom_fallback_respects_auto_and_manual_constraints() {
        let summary = GgufSummary::fallback_from_bytes(5_027_783_488);
        let devices = vec![Device {
            id: "Vulkan0".into(),
            name: "NVIDIA GeForce RTX 3050".into(),
            free_mib: 3584,
            total_mib: 4096,
        }];
        let res = sample_resources(12_288, 16_384, 60);
        let caps = all_caps();
        let auto_prof = InferenceProfile::default();
        let auto_plan = build_plan(PlanInput {
            summary: &summary,
            profile: &auto_prof,
            devices: &devices,
            capabilities: &caps,
            resources: &res,
            fit_probe: None,
            is_downloaded: true,
            partial_bytes: 0,
        });
        let (fb, _reason) = build_oom_fallback_profile(&auto_prof, &auto_plan).unwrap();
        assert_eq!(fb.ctx_size, auto_prof.ctx_size);
        assert_eq!(fb.kv_placement, KvPlacement::Ram);
        assert!(fb.gpu_layers.unwrap() < auto_plan.effective_gpu_layers);
        assert!(!fb.prompt_cache.enabled);

        let mut manual_prof = auto_prof.clone();
        manual_prof.placement = PlacementMode::GpuRam;
        manual_prof.gpu_layers = Some(10);
        assert!(build_oom_fallback_profile(&manual_prof, &auto_plan).is_none());
    }

    #[test]
    fn oversize_ssd_mmap_requires_acknowledgement_and_sets_mmap_args() {
        let summary = GgufSummary::fallback_from_bytes(16_564_259_744); // ~15.4 GiB
        let res = sample_resources(8_192, 16_384, 80);
        let caps = all_caps();
        let mut prof = InferenceProfile::default();
        prof.placement = PlacementMode::SsdWeights;
        prof.ssd.allow_oversize_mmap = true;
        let plan = build_plan(PlanInput {
            summary: &summary,
            profile: &prof,
            devices: &[],
            capabilities: &caps,
            resources: &res,
            fit_probe: None,
            is_downloaded: true,
            partial_bytes: 0,
        });
        assert!(plan.feasible);
        assert!(plan.acknowledgement_key.is_some());
        assert!(plan.acknowledgement_prompt.is_some());
        assert!(plan.launch_args.windows(2).any(|w| w == ["--load-mode", "mmap"]));
    }

    #[test]
    fn shared_memory_gpu_counts_single_physical_ram_pool() {
        let summary = GgufSummary::fallback_from_bytes(5_027_783_488);
        let devices = vec![Device {
            id: "Vulkan0".into(),
            name: "AMD Radeon(TM) Graphics".into(),
            free_mib: 4096,
            total_mib: 4096,
        }];
        // Only 4 GiB available RAM -> 5 GiB model cannot fit even if iGPU claims 4 GiB "free".
        let res = sample_resources(4_096, 8_192, 60);
        let caps = all_caps();
        let prof = InferenceProfile::default();
        let plan = build_plan(PlanInput {
            summary: &summary,
            profile: &prof,
            devices: &devices,
            capabilities: &caps,
            resources: &res,
            fit_probe: None,
            is_downloaded: true,
            partial_bytes: 0,
        });
        assert!(plan.estimates.is_shared_memory_gpu);
        assert!(!plan.feasible);
    }
}
