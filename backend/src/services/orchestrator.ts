import { EventEmitter } from 'events';

// ── Pull progress types (shared across implementations) ──────

export interface LayerProgress {
  id: string;
  status: string;
  current: number;
  total: number;
  progress: string;
}

export interface PullStatus {
  state: 'idle' | 'checking' | 'pulling' | 'creating' | 'done' | 'error';
  message: string;
  percentage: number;       // 0-100 overall
  layers: LayerProgress[];  // per-layer detail
  imagePulled: boolean;
}

// ── Container stats type ────────────────────────────────────

export interface ContainerStats {
  cpuPercent: number;
  memoryUsage: number;
  memoryLimit: number;
}

// ── Instance creation result ────────────────────────────────

export interface InstanceResult {
  containerId: string;  // K8s Pod name
  host: string;         // LoadBalancer external IP or hostname
  port: number;         // Exposed port for VNC access (always 6901)
}

// ── Orchestrator interface ──────────────────────────────────
// Orchestrator interface — implemented by KubernetesOrchestrator.

export abstract class ContainerOrchestrator extends EventEmitter {
  /** Ensure the sandbox image is available (background pre-fetch). */
  abstract ensureImage(): Promise<void>;

  /** Get current pull/image-readiness status (for SSE endpoint). */
  abstract getPullStatus(): PullStatus;

  /** Create and start a new sandbox instance for the given user. */
  abstract createInstance(userId: number): Promise<InstanceResult>;

  /** Stop and remove a sandbox instance by its ID. */
  abstract destroyInstance(containerId: string): Promise<void>;

  /** Check whether an instance is currently running. */
  abstract isContainerRunning(containerId: string): Promise<boolean>;

  /** Get CPU and memory stats for a running instance. */
  abstract getContainerStats(containerId: string): Promise<ContainerStats>;
}
