import type { HardwareSnapshot, MetricsSnapshot, ResourceConfig } from "../types";

export const defaultResources: ResourceConfig = {
  cpuLimit: 35,
  ramLimitGb: 12,
  gpuEnabled: true,
  electricityRate: 0.16,
  pauseOnFullscreen: true,
  maxGpuTemp: 80,
  maxCpuTemp: 85,
};

export function clampResources(resources: ResourceConfig, hardware: HardwareSnapshot | null): ResourceConfig {
  const ramMax = hardware && hardware.ramTotalGb > 2 ? Math.max(2, Math.floor(hardware.ramTotalGb - 2)) : 512;
  return {
    cpuLimit: Math.min(90, Math.max(10, Math.round(resources.cpuLimit))),
    ramLimitGb: Math.min(ramMax, Math.max(2, Math.round(resources.ramLimitGb))),
    gpuEnabled: Boolean(resources.gpuEnabled),
    electricityRate: Number.isFinite(resources.electricityRate) && resources.electricityRate >= 0
      ? Math.round(resources.electricityRate * 1000) / 1000
      : defaultResources.electricityRate,
    pauseOnFullscreen: Boolean(resources.pauseOnFullscreen),
    maxGpuTemp: Math.min(90, Math.max(65, Math.round(resources.maxGpuTemp))),
    maxCpuTemp: Math.min(100, Math.max(70, Math.round(resources.maxCpuTemp))),
  };
}

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
}

export function estimateNet(earnings: number, watts: number, hours: number, rate: number): number {
  const electricityCost = (watts / 1000) * hours * rate;
  return Math.max(0, earnings - electricityCost);
}

export function temperatureLimitReason(metrics: MetricsSnapshot, resources: ResourceConfig): string | null {
  if (metrics.gpuTemp !== null && metrics.gpuTemp >= resources.maxGpuTemp) {
    return `GPU temperature reached ${Math.round(metrics.gpuTemp)}°C (limit ${resources.maxGpuTemp}°C).`;
  }
  if (metrics.cpuTemp !== null && metrics.cpuTemp >= resources.maxCpuTemp) {
    return `CPU temperature reached ${Math.round(metrics.cpuTemp)}°C (limit ${resources.maxCpuTemp}°C).`;
  }
  return null;
}

export function canResumeFromTemperature(metrics: MetricsSnapshot, resources: ResourceConfig): boolean {
  const gpuSafe = metrics.gpuTemp === null || metrics.gpuTemp <= resources.maxGpuTemp - 5;
  const cpuSafe = metrics.cpuTemp === null || metrics.cpuTemp <= resources.maxCpuTemp - 5;
  return gpuSafe && cpuSafe;
}
