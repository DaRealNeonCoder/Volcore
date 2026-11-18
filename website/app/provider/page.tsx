import { redirect } from "next/navigation";

// The hosting overview is the machines list.
export default function ProviderPage() {
  redirect("/provider/devices");
}
