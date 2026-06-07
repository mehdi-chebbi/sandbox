import * as k8s from '@kubernetes/client-node';
import { ContainerOrchestrator, InstanceResult, ContainerStats, PullStatus, LayerProgress } from './orchestrator';
import { config } from '../config';

const SANDBOX_IMAGE = 'mehdino123/sandbox5';
const LABEL_KEY = 'app';
const LABEL_VALUE = 'oss-sandbox';

// ── KubernetesOrchestrator ──────────────────────────────────

export class KubernetesOrchestrator extends ContainerOrchestrator {
  private k8sApi: k8s.CoreV1Api;
  private kc: k8s.KubeConfig;

  // Progress tracking (for SSE compatibility)
  private pullState: PullStatus['state'] = 'idle';
  private pullMessage = '';
  private pullLayers = new Map<string, LayerProgress>();
  private pullError = '';
  private imagePulled = false;
  private imageCheckPromise: Promise<void> | null = null;

  constructor() {
    super();
    this.kc = new k8s.KubeConfig();
    this.kc.loadFromDefault();
    this.k8sApi = this.kc.makeApiClient(k8s.CoreV1Api);
  }

  // ── Resource naming ────────────────────────────────────────

  private podName(userId: number): string {
    return `sandbox-user-${userId}`;
  }

  private serviceName(userId: number): string {
    return `sandbox-svc-${userId}`;
  }

  private pvcName(userId: number): string {
    return `sandbox-pvc-${userId}`;
  }

  // ── ensureImage ────────────────────────────────────────────

  async ensureImage(): Promise<void> {
    if (this.imagePulled) {
      this.emit('progress', this.getPullStatus());
      return;
    }

    if (this.imageCheckPromise) {
      return this.imageCheckPromise;
    }

    this.pullState = 'checking';
    this.pullMessage = 'Checking Kubernetes cluster readiness...';
    this.emit('progress', this.getPullStatus());

    this.imageCheckPromise = (async () => {
      try {
        await this.k8sApi.listNamespacedPod({ namespace: config.k8sNamespace });

        console.log(`✅ Kubernetes cluster reachable, namespace "${config.k8sNamespace}" accessible`);
        this.imagePulled = true;
        this.pullState = 'done';
        this.pullMessage = 'Cluster ready — images will be pulled on Pod creation';
        this.emit('progress', this.getPullStatus());
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error('❌ Kubernetes cluster check failed:', message);
        this.pullState = 'error';
        this.pullError = `Kubernetes cluster unreachable: ${message}`;
        this.imageCheckPromise = null;
        this.emit('progress', this.getPullStatus());
        throw err;
      }
    })();

    return this.imageCheckPromise;
  }

  // ── getPullStatus ──────────────────────────────────────────

  getPullStatus(): PullStatus {
    const { percentage, message } = this.calcOverallProgress();

    return {
      state: this.pullState,
      message: this.pullState === 'error' ? this.pullError : (message || this.pullMessage),
      percentage,
      layers: Array.from(this.pullLayers.values()),
      imagePulled: this.imagePulled,
    };
  }

  // ── createInstance ─────────────────────────────────────────

  async createInstance(userId: number): Promise<InstanceResult> {
    console.log(`🔨 Creating K8s sandbox instance for user ${userId}...`);

    this.pullState = 'pulling';
    this.pullMessage = 'Ensuring cluster is ready...';
    this.emit('progress', this.getPullStatus());

    await this.ensureImage();

    this.pullState = 'creating';
    this.pullMessage = 'Creating Kubernetes resources...';
    this.emit('progress', this.getPullStatus());

    const podName = this.podName(userId);
    const svcName = this.serviceName(userId);
    const pvcName = this.pvcName(userId);
    const namespace = config.k8sNamespace;

    // ── Check if Pod already exists ───────────────────────────
    try {
      const existingPod = await this.k8sApi.readNamespacedPod({ name: podName, namespace });
      if (existingPod.status?.phase === 'Running') {
        console.log(`⚠️ Pod ${podName} already exists and is running`);
        try {
          const existingSvc = await this.k8sApi.readNamespacedService({ name: svcName, namespace });
          const existingHost = this.extractLoadBalancerIP(existingSvc);
          return { containerId: podName, host: existingHost || '', port: 6901 };
        } catch {
          return { containerId: podName, host: '', port: 6901 };
        }
      } else {
        console.log(`🗑️ Pod ${podName} exists but not running, removing...`);
        await this.cleanupResources(podName, svcName, pvcName, namespace);
      }
    } catch {
      // Pod doesn't exist — proceed to create
    }

    // ── Create PVC ────────────────────────────────────────────
    const pvc: k8s.V1PersistentVolumeClaim = {
      apiVersion: 'v1',
      kind: 'PersistentVolumeClaim',
      metadata: {
        name: pvcName,
        labels: {
          [LABEL_KEY]: LABEL_VALUE,
          'oss-sandbox-user': String(userId),
        },
      },
      spec: {
        accessModes: ['ReadWriteOnce'],
        resources: {
          requests: {
            storage: config.k8sPvcSize,
          },
        },
        ...(config.k8sStorageClass ? { storageClassName: config.k8sStorageClass } : {}),
      },
    };

    console.log(`💾 Creating PVC ${pvcName} (${config.k8sPvcSize})...`);

    try {
      await this.k8sApi.createNamespacedPersistentVolumeClaim({ namespace, body: pvc });
      console.log(`✅ PVC ${pvcName} created`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // If PVC already exists (from a previous instance), that's fine
      if (message.includes('AlreadyExists') || message.includes('already exists')) {
        console.log(`ℹ️ PVC ${pvcName} already exists, reusing`);
      } else {
        console.warn(`⚠️ Failed to create PVC ${pvcName}: ${message}. Continuing without persistent storage.`);
      }
    }

    // ── Create Pod ────────────────────────────────────────────
    const pod: k8s.V1Pod = {
      apiVersion: 'v1',
      kind: 'Pod',
      metadata: {
        name: podName,
        labels: {
          [LABEL_KEY]: LABEL_VALUE,
          'oss-sandbox-user': String(userId),
        },
      },
      spec: {
        containers: [
          {
            name: 'sandbox',
            image: SANDBOX_IMAGE,
            imagePullPolicy: 'IfNotPresent',
            env: [
              { name: 'VNC_PW', value: config.vncPassword },
              { name: 'KASM_SVC_NO_AUTH', value: '1' },
              {
                name: 'VNCOPTIONS',
                value: '-PreferBandwidth -DynamicQualityMin=4 -DynamicQualityMax=7 -DLP_ClipDelay=0 -sslOnly 0 -disableBasicAuth -SecurityTypes None',
              },
            ],
            ports: [
              { containerPort: 6901, protocol: 'TCP' },
            ],
            resources: {
              requests: {
                cpu: '2',
                memory: '2Gi',
              },
              limits: {
                cpu: '2',
                memory: '2Gi',
              },
            },
            securityContext: {
              privileged: true,
            },
            volumeMounts: [
              // Home directory — persisted via PVC
              { name: 'home', mountPath: '/home/kasm-user' },
            ],
          },
        ],
        volumes: [
          // PVC for user home directory
          {
            name: 'home',
            persistentVolumeClaim: { claimName: pvcName },
          },
        ],
      },
    };

    console.log(`📦 Creating Pod ${podName} from image ${SANDBOX_IMAGE}...`);

    try {
      await this.k8sApi.createNamespacedPod({ namespace, body: pod });
      console.log(`✅ Pod ${podName} created`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`❌ Failed to create Pod ${podName}:`, message);
      // Cleanup PVC since Pod failed
      await this.deletePVC(pvcName, namespace).catch(() => {});
      throw new Error(`Failed to create Pod: ${message}`);
    }

    // ── Create Service (LoadBalancer) ──────────────────────────
    const service: k8s.V1Service = {
      apiVersion: 'v1',
      kind: 'Service',
      metadata: {
        name: svcName,
        labels: {
          [LABEL_KEY]: LABEL_VALUE,
          'oss-sandbox-user': String(userId),
        },
      },
      spec: {
        type: 'LoadBalancer',
        selector: {
          'oss-sandbox-user': String(userId),
        },
        ports: [
          {
            protocol: 'TCP',
            port: 6901,
            targetPort: 6901,
          },
        ],
      },
    };

    try {
      await this.k8sApi.createNamespacedService({ namespace, body: service });
      console.log(`✅ Service ${svcName} created (type: LoadBalancer)`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`⚠️ Failed to create Service ${svcName}: ${message}. Attempting to find existing...`);
      try {
        await this.k8sApi.readNamespacedService({ name: svcName, namespace });
      } catch {
        console.error(`❌ Could not find or create Service for ${podName}`);
      }
    }

    // ── Wait for Pod to be Running ────────────────────────────
    this.pullMessage = 'Waiting for Pod to start...';
    this.emit('progress', this.getPullStatus());

    try {
      await this.waitForPodReady(podName, namespace);
      console.log(`🚀 Pod ${podName} is running`);
    } catch (err) {
      console.error(`❌ Pod ${podName} failed to become ready, cleaning up...`);
      await this.cleanupResources(podName, svcName, pvcName, namespace).catch(() => {});
      throw err;
    }

    // ── Wait for LoadBalancer external IP ─────────────────────
    this.pullMessage = 'Waiting for LoadBalancer IP...';
    this.emit('progress', this.getPullStatus());

    let externalHost = '';
    try {
      externalHost = await this.waitForLoadBalancerIP(svcName, namespace);
      console.log(`🌐 LoadBalancer IP for ${svcName}: ${externalHost}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`⚠️ Timed out waiting for LoadBalancer IP: ${message}. Pod is running but may not be externally accessible yet.`);
    }

    return {
      containerId: podName,
      host: externalHost,
      port: 6901,
    };
  }

  // ── destroyInstance ────────────────────────────────────────

  async destroyInstance(containerId: string): Promise<void> {
    console.log(`🗑️ Destroying K8s instance ${containerId}...`);

    const userId = this.extractUserIdFromPodName(containerId);
    const svcName = userId !== null ? this.serviceName(userId) : `sandbox-svc-${containerId}`;
    const pvcName = userId !== null ? this.pvcName(userId) : `sandbox-pvc-${containerId}`;
    const namespace = config.k8sNamespace;

    await this.cleanupResources(containerId, svcName, pvcName, namespace);
    console.log(`✅ K8s instance ${containerId} destroyed (PVC deleted — user data wiped)`);
  }

  // ── isContainerRunning ─────────────────────────────────────

  async isContainerRunning(containerId: string): Promise<boolean> {
    try {
      const pod = await this.k8sApi.readNamespacedPod({ name: containerId, namespace: config.k8sNamespace });
      return pod.status?.phase === 'Running';
    } catch {
      return false;
    }
  }

  // ── getContainerStats ──────────────────────────────────────

  async getContainerStats(containerId: string): Promise<ContainerStats> {
    try {
      const metrics = new k8s.Metrics(this.kc);
      const podMetricsList = await metrics.getPodMetrics(config.k8sNamespace);

      const podMetric = podMetricsList.items?.find(
        (item: { metadata?: { name?: string } }) => item.metadata?.name === containerId
      );

      if (!podMetric) {
        return { cpuPercent: 0, memoryUsage: 0, memoryLimit: 0 };
      }

      const container = podMetric.containers?.[0];
      if (!container?.usage) {
        return { cpuPercent: 0, memoryUsage: 0, memoryLimit: 0 };
      }

      const cpuUsageNanos = this.parseCpu(container.usage.cpu || '0');
      const memoryUsage = this.parseMemory(container.usage.memory || '0');

      const pod = await this.k8sApi.readNamespacedPod({ name: containerId, namespace: config.k8sNamespace });
      const containerSpec = pod.spec?.containers?.[0];
      const cpuLimit = this.parseCpu(containerSpec?.resources?.limits?.cpu || '2');
      const memoryLimit = this.parseMemory(containerSpec?.resources?.limits?.memory || '2Gi');

      const cpuPercent = cpuLimit > 0 ? (cpuUsageNanos / cpuLimit) * 100 : 0;

      return {
        cpuPercent: Math.round(cpuPercent * 100) / 100,
        memoryUsage,
        memoryLimit,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`⚠️ Could not get stats for Pod ${containerId}: ${message}`);
      return { cpuPercent: 0, memoryUsage: 0, memoryLimit: 0 };
    }
  }

  // ── Private helpers ────────────────────────────────────────

  private async waitForPodReady(podName: string, namespace: string, timeoutMs = 180_000): Promise<void> {
    const pollInterval = 3000;
    const start = Date.now();

    this.pullState = 'pulling';
    this.pullMessage = 'Pulling sandbox image...';
    this.pullLayers.set('sandbox-image', {
      id: 'sandbox-image',
      status: 'Pulling',
      current: 0,
      total: 100,
      progress: '0%',
    });
    this.emit('progress', this.getPullStatus());

    while (Date.now() - start < timeoutMs) {
      try {
        const pod = await this.k8sApi.readNamespacedPod({ name: podName, namespace });
        const phase = pod.status?.phase;
        const conditions = pod.status?.conditions;
        const containerStatuses = pod.status?.containerStatuses;

        if (phase === 'Failed') {
          throw new Error(`Pod ${podName} failed`);
        }

        if (containerStatuses && containerStatuses.length > 0) {
          const waiting = containerStatuses[0].state?.waiting;
          if (waiting?.reason === 'ImagePullBackOff' || waiting?.reason === 'ErrImagePull') {
            throw new Error(`Image pull failed for Pod ${podName}: ${waiting.message}`);
          }
          if (waiting?.reason === 'ContainerCreating') {
            this.pullState = 'creating';
            this.pullMessage = 'Creating container...';
            this.pullLayers.set('sandbox-image', {
              id: 'sandbox-image',
              status: 'ContainerCreating',
              current: 60,
              total: 100,
              progress: '60%',
            });
            this.emit('progress', this.getPullStatus());
          }
        }

        if (phase === 'Running') {
          const ready = conditions?.find((c: { type?: string; status?: string }) => c.type === 'Ready');
          if (ready?.status === 'True' || !ready) {
            this.pullState = 'done';
            this.pullMessage = 'Sandbox ready';
            this.pullLayers.set('sandbox-image', {
              id: 'sandbox-image',
              status: 'Ready',
              current: 100,
              total: 100,
              progress: '100%',
            });
            this.emit('progress', this.getPullStatus());

            await new Promise(resolve => setTimeout(resolve, 5000));
            return;
          }
        }

        if (this.pullState === 'pulling') {
          const elapsed = Date.now() - start;
          const estimated = Math.min(50, Math.round((elapsed / 60000) * 50));
          this.pullLayers.set('sandbox-image', {
            id: 'sandbox-image',
            status: 'Pulling image',
            current: estimated,
            total: 100,
            progress: `${estimated}%`,
          });
          this.emit('progress', this.getPullStatus());
        }
      } catch (err) {
        if (err instanceof Error && (err.message.includes('failed') || err.message.includes('ImagePull'))) {
          throw err;
        }
      }

      await new Promise(resolve => setTimeout(resolve, pollInterval));
    }

    throw new Error(`Pod ${podName} did not become ready within ${timeoutMs / 1000}s`);
  }

  private async waitForLoadBalancerIP(svcName: string, namespace: string, timeoutMs = 120_000): Promise<string> {
    const pollInterval = 3000;
    const start = Date.now();

    while (Date.now() - start < timeoutMs) {
      try {
        const svc = await this.k8sApi.readNamespacedService({ name: svcName, namespace });
        const ip = this.extractLoadBalancerIP(svc);
        if (ip) {
          return ip;
        }
      } catch {
        // Service might not be fully created yet
      }

      await new Promise(resolve => setTimeout(resolve, pollInterval));
    }

    throw new Error(`LoadBalancer Service ${svcName} did not get an external IP within ${timeoutMs / 1000}s`);
  }

  /**
   * Delete all resources for a sandbox instance: Service → Pod → PVC
   */
  private async cleanupResources(podName: string, svcName: string, pvcName: string, namespace: string): Promise<void> {
    // 1. Delete Service
    await this.deleteService(svcName, namespace);

    // 2. Delete Pod
    await this.deletePod(podName, namespace);

    // 3. Delete PVC (wipes user data)
    await this.deletePVC(pvcName, namespace);
  }

  private async deleteService(svcName: string, namespace: string): Promise<void> {
    try {
      await this.k8sApi.deleteNamespacedService({ name: svcName, namespace });
      console.log(`✅ Service ${svcName} deleted`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!message.includes('not found')) {
        console.warn(`⚠️ Warning deleting Service ${svcName}: ${message}`);
      }
    }
  }

  private async deletePod(podName: string, namespace: string): Promise<void> {
    try {
      await this.k8sApi.deleteNamespacedPod({ name: podName, namespace, gracePeriodSeconds: 10 });
      console.log(`✅ Pod ${podName} deleted`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!message.includes('not found')) {
        console.warn(`⚠️ Warning deleting Pod ${podName}: ${message}`);
      }
    }
  }

  private async deletePVC(pvcName: string, namespace: string): Promise<void> {
    try {
      await this.k8sApi.deleteNamespacedPersistentVolumeClaim({ name: pvcName, namespace });
      console.log(`✅ PVC ${pvcName} deleted (user data wiped)`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!message.includes('not found')) {
        console.warn(`⚠️ Warning deleting PVC ${pvcName}: ${message}`);
      }
    }
  }

  private extractLoadBalancerIP(service: k8s.V1Service | undefined): string {
    const ingress = service?.status?.loadBalancer?.ingress;
    if (ingress && ingress.length > 0) {
      return ingress[0].hostname || ingress[0].ip || '';
    }
    return '';
  }

  private extractUserIdFromPodName(podName: string): number | null {
    const match = podName.match(/^sandbox-user-(\d+)$/);
    return match ? parseInt(match[1], 10) : null;
  }

  private parseCpu(cpu: string): number {
    if (cpu.endsWith('m')) {
      return parseInt(cpu, 10) * 1_000_000;
    }
    return parseFloat(cpu) * 1_000_000_000;
  }

  private parseMemory(mem: string): number {
    const match = mem.match(/^(\d+(?:\.\d+)?)(Ki|Mi|Gi|Ti|Pi|Ei|k|M|G|T|P|E)?$/);
    if (!match) return parseInt(mem, 10) || 0;

    const value = parseFloat(match[1]);
    const unit = match[2] || '';

    const multipliers: Record<string, number> = {
      'Ki': 1024,
      'Mi': 1024 ** 2,
      'Gi': 1024 ** 3,
      'Ti': 1024 ** 4,
      'Pi': 1024 ** 5,
      'Ei': 1024 ** 6,
      'k': 1000,
      'M': 1000 ** 2,
      'G': 1000 ** 3,
      'T': 1000 ** 4,
      'P': 1000 ** 5,
      'E': 1000 ** 6,
    };

    return Math.round(value * (multipliers[unit] || 1));
  }

  private calcOverallProgress(): { percentage: number; message: string } {
    let totalCurrent = 0;
    let totalMax = 0;
    let lastProgress = '';

    for (const layer of this.pullLayers.values()) {
      if (layer.total > 0) {
        totalCurrent += layer.current;
        totalMax += layer.total;
      }
      if (layer.progress) {
        lastProgress = layer.progress;
      }
    }

    const percentage = totalMax > 0 ? Math.round((totalCurrent / totalMax) * 100) : 0;
    const message = lastProgress || this.pullMessage;

    return { percentage, message };
  }
}
