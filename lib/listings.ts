export type ResourceCategory = "GPU" | "CPU";

export type Listing = {
  id: string;
  name: string;
  category: ResourceCategory;
  chip: string;
  vram?: string;
  ram: string;
  storage: string;
  cores?: string;
  price: number;
  region: string;
  availability: "Available" | "Limited";
  workload: string[];
  accent: string;
  description: string;
};

export const listings: Listing[] = [
  {
    id: "atlas-a100",
    name: "Atlas A100",
    category: "GPU",
    chip: "NVIDIA A100",
    vram: "80 GB HBM2e",
    ram: "128 GB",
    storage: "1 TB NVMe",
    price: 1.89,
    region: "US East · Ashburn",
    availability: "Available",
    workload: ["Training", "Inference"],
    accent: "from-[#334aff] to-[#1c2dba]",
    description: "High-memory acceleration for demanding model training and inference workloads.",
  },
  {
    id: "orbit-h100",
    name: "Orbit H100",
    category: "GPU",
    chip: "NVIDIA H100 SXM",
    vram: "80 GB HBM3",
    ram: "256 GB",
    storage: "2 TB NVMe",
    price: 3.42,
    region: "US Central · Chicago",
    availability: "Limited",
    workload: ["Training", "Research"],
    accent: "from-[#5970ff] to-[#2539d8]",
    description: "Maximum throughput for large language models, research, and batch processing.",
  },
  {
    id: "vector-4090",
    name: "Vector 4090",
    category: "GPU",
    chip: "NVIDIA RTX 4090",
    vram: "24 GB GDDR6X",
    ram: "64 GB",
    storage: "1 TB NVMe",
    price: 0.64,
    region: "US West · Portland",
    availability: "Available",
    workload: ["Inference", "Rendering"],
    accent: "from-[#4059ff] to-[#19299e]",
    description: "A flexible, cost-effective choice for prototyping, inference, and visual workloads.",
  },
  {
    id: "forge-epyc",
    name: "Forge EPYC",
    category: "CPU",
    chip: "AMD EPYC 9354P",
    cores: "32 cores / 64 threads",
    ram: "128 GB",
    storage: "2 TB NVMe",
    price: 0.32,
    region: "US East · New York",
    availability: "Available",
    workload: ["Development", "Simulation"],
    accent: "from-[#4558ef] to-[#242c7b]",
    description: "Balanced general-purpose compute for services, simulation, and development environments.",
  },
  {
    id: "mesa-threadripper",
    name: "Mesa Threadripper",
    category: "CPU",
    chip: "AMD Threadripper PRO",
    cores: "64 cores / 128 threads",
    ram: "256 GB",
    storage: "4 TB NVMe",
    price: 0.58,
    region: "US Central · Dallas",
    availability: "Available",
    workload: ["Rendering", "Simulation"],
    accent: "from-[#6171ff] to-[#202dba]",
    description: "A high-core-count workstation for parallel rendering and compute-heavy jobs.",
  },
  {
    id: "northstar-l40s",
    name: "Northstar L40S",
    category: "GPU",
    chip: "NVIDIA L40S",
    vram: "48 GB GDDR6",
    ram: "96 GB",
    storage: "1 TB NVMe",
    price: 1.12,
    region: "US West · Seattle",
    availability: "Available",
    workload: ["Inference", "Rendering"],
    accent: "from-[#3b4ef1] to-[#202775]",
    description: "Versatile data center GPU for production inference and graphics-heavy applications.",
  },
];
