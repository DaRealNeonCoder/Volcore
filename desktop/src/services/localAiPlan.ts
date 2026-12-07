export type PlacementMode = "auto" | "gpuRam" | "cpuOnly" | "ssdWeights";
export type KvPlacement = "followLayers" | "ram";
export type KvType = "f32" | "f16" | "bf16" | "q8_0" | "q5_0" | "q5_1" | "q4_0" | "q4_1" | "iq4_nl";
export type FlashAttnMode = "auto" | "on" | "off";
export type LoadMode = "auto" | "mmap" | "none";
export type LazyMode = "auto" | "on" | "off";
export type PressurePolicy = "autoPause" | "warnOnly";

export interface SsdProfile {
  loadMode: LoadMode;
  lazyMode: LazyMode;
  noRepack: boolean;
  allowOversizeMmap: boolean;
  cpuMoe: boolean;
  nCpuMoe: number | null;
  moeCacheMib: number | null;
  volumeFloorMib: number | null;
  readProbeAcknowledgedKey: string | null;
}

export interface PromptCacheProfile {
  enabled: boolean;
  cacheDir: string | null;
  retainedCapMib: number;
  sessionWriteBudgetMib: number;
  dailyWriteBudgetMib: number;
  ttlHours: number;
}

export interface InferenceProfile {
  version: number;
  placement: PlacementMode;
  deviceId: string | null;
  gpuLayers: number | null;
  gpuReserveMib: number | null;
  ramReserveMib: number | null;
  ctxSize: number;
  slots: number;
  kvPlacement: KvPlacement;
  cacheTypeK: KvType;
  cacheTypeV: KvType;
  batchSize: number;
  ubatchSize: number;
  threads: number | null;
  threadsBatch: number | null;
  flashAttn: FlashAttnMode;
  cacheRamMib: number | null;
  modelDir: string | null;
  pressurePolicy: PressurePolicy;
  ssd: SsdProfile;
  promptCache: PromptCacheProfile;
}

export interface DriveHealth {
  available: boolean;
  statusLabel: string;
  temperatureC: number | null;
  wearPercent: number | null;
  readErrors: number | null;
  writeErrors: number | null;
  mediaErrors: number | null;
  criticalWarning: boolean;
}

export interface VolumeInfo {
  path: string;
  mountPoint: string;
  totalBytes: number;
  freeBytesAvailable: number;
  recommendedFloorBytes: number;
  health: DriveHealth;
}

export interface HostResources {
  ramTotalMib: number;
  ramAvailableMib: number;
  commitTotalMib: number | null;
  commitLimitMib: number | null;
  cpuThreads: number;
  modelVolume: VolumeInfo;
  cacheVolume: VolumeInfo | null;
  sharePhysicalDevice: boolean | null;
  sampledAtMs: number;
}

export interface RuntimeCapabilities {
  versionLine: string;
  buildNumber: number | null;
  hasFit: boolean;
  hasFitTarget: boolean;
  hasNoKvOffload: boolean;
  hasCacheTypeK: boolean;
  hasCacheTypeV: boolean;
  hasFlashAttn: boolean;
  hasLoadMode: boolean;
  hasLazyMode: boolean;
  hasNoRepack: boolean;
  hasCacheRam: boolean;
  hasCpuMoe: boolean;
  hasNCpuMoe: boolean;
  hasMoeCacheMib: boolean;
  hasSlotSavePath: boolean;
  hasDeviceNone: boolean;
  fitParamsBin: string | null;
}

export interface PlanWarning {
  severity: "info" | "warning";
  code: string;
  message: string;
}

export interface TierEstimates {
  gpuWeightsMib: number;
  gpuKvMib: number;
  gpuComputeMib: number;
  gpuTotalMib: number;
  gpuBudgetMib: number;
  gpuReserveMib: number;
  isSharedMemoryGpu: boolean;
  ramWeightsMib: number;
  ramKvMib: number;
  ramComputeMib: number;
  ramTotalMib: number;
  ramBudgetMib: number;
  ramReserveMib: number;
  fileBytes: number;
  peakStagingBytes: number;
  volumeFreeBytes: number;
  volumeFloorBytes: number;
  estimatedSsdReadBytesPerToken: number;
  usedFitParamsProbe: boolean;
}

export interface InferencePlan {
  feasible: boolean;
  effectivePlacement: PlacementMode;
  effectiveDeviceId: string | null;
  effectiveDeviceName: string | null;
  effectiveGpuLayers: number;
  totalLayers: number;
  useFit: boolean;
  fitTargetMib: number | null;
  effectiveCtxSize: number;
  effectiveSlots: number;
  effectiveBatchSize: number;
  effectiveUbatchSize: number;
  effectiveKvPlacement: KvPlacement;
  effectiveCacheTypeK: KvType;
  effectiveCacheTypeV: KvType;
  effectiveCacheRamMib: number;
  effectiveLoadMode: LoadMode;
  effectiveLazyMode: LazyMode;
  estimates: TierEstimates;
  warnings: PlanWarning[];
  blockers: string[];
  alternatives: string[];
  launchArgs: string[];
  acknowledgementKey: string | null;
  acknowledgementPrompt: string | null;
}

export interface MeasuredAllocation {
  offloadedLayers: number | null;
  totalLayers: number | null;
  gpuModelMib: number | null;
  hostModelMib: number | null;
  kvBufferMib: number | null;
  computeBufferMib: number | null;
  childWorkingSetMib: number | null;
  childVirtualMib: number | null;
}

export interface ReadProbeResult {
  bytesRead: number;
  elapsedMs: number;
  readMibPerSec: number;
  cancelled: boolean;
}

export interface CacheStatus {
  available: boolean;
  unavailableReason: string | null;
  enabled: boolean;
  cacheDir: string;
  retainedBytes: number;
  retainedCapBytes: number;
  sessionWrittenBytes: number;
  sessionBudgetBytes: number;
  dailyWrittenBytes: number;
  dailyBudgetBytes: number;
  entryCount: number;
}

export const defaultInferenceProfile: InferenceProfile = {
  version: 1,
  placement: "auto",
  deviceId: null,
  gpuLayers: null,
  gpuReserveMib: null,
  ramReserveMib: null,
  ctxSize: 4096,
  slots: 1,
  kvPlacement: "followLayers",
  cacheTypeK: "f16",
  cacheTypeV: "f16",
  batchSize: 1024,
  ubatchSize: 256,
  threads: null,
  threadsBatch: null,
  flashAttn: "auto",
  cacheRamMib: null,
  modelDir: null,
  pressurePolicy: "autoPause",
  ssd: {
    loadMode: "auto",
    lazyMode: "auto",
    noRepack: false,
    allowOversizeMmap: false,
    cpuMoe: false,
    nCpuMoe: null,
    moeCacheMib: null,
    volumeFloorMib: null,
    readProbeAcknowledgedKey: null,
  },
  promptCache: {
    enabled: false,
    cacheDir: null,
    retainedCapMib: 2048,
    sessionWriteBudgetMib: 2048,
    dailyWriteBudgetMib: 5120,
    ttlHours: 24,
  },
};

export const placementLabels: Record<PlacementMode, string> = {
  auto: "Auto (VRAM + RAM)",
  gpuRam: "GPU + RAM",
  cpuOnly: "CPU only",
  ssdWeights: "SSD-backed weights",
};

export function formatMib(mib: number): string {
  if (mib >= 1024) return `${(mib / 1024).toFixed(2)} GiB`;
  return `${Math.round(mib)} MiB`;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${bytes} B`;
}
