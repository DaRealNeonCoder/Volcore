// The native Local AI calls that a schedule makes. The Local AI page makes the same calls by hand.
import { invoke } from "@tauri-apps/api/core";
import catalog from "../local-ai-models.json";
import { bestFitDevice, type AutomationRule, type LocalAiStatus } from "./automation";
import { volcoreSiteUrl } from "./config";
import { saladStatus } from "./salad";

interface LocalAiDevice {
  id: string;
  name: string;
  freeMib: number;
  totalMib: number;
}

/** Polls until check() is true. Resolves false when the time runs out first. */
async function waitFor(check: () => Promise<boolean>, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await check()) return true;
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

export async function localAiStatus(): Promise<LocalAiStatus> {
  return invoke<LocalAiStatus>("local_ai_status");
}

/** Starts local AI for a schedule rule, on the GPU with the most free memory that holds the model. */
export async function startScheduledLocalAi(rule: AutomationRule): Promise<void> {
  // The host refuses local AI while Salad runs or its backup is on. Both can still be clearing right after sharing stopped, so wait for them.
  await waitFor(async () => {
    const salad = await saladStatus();
    return !salad.saladRunning && !salad.backupOn;
  }, 30_000);
  const variant = catalog.find((entry) => entry.name === rule.model)?.variants.find((entry) => entry.quant === rule.quant);
  if (!variant) throw new Error("This schedule's model is no longer in the list. Edit the schedule to choose another.");
  const { devices } = await invoke<{ devices: LocalAiDevice[] }>("local_ai_inventory");
  const device = bestFitDevice(devices, variant.bytes);
  if (!device) throw new Error(`No GPU has enough free memory for ${rule.model} ${rule.quant}.`);
  await invoke("local_ai_start", {
    site: volcoreSiteUrl,
    device: device.id,
    source: { kind: "standard", model: rule.model, quant: rule.quant },
  });
}

/** Stops local AI and waits until it has let go of the GPU, so marketplace sharing can start after it. */
export async function stopLocalAiAndWait(): Promise<void> {
  await invoke("local_ai_stop");
  await waitFor(async () => !(await localAiStatus()).active, 15_000);
}
