import Docker from 'dockerode';
import { EventEmitter } from 'events';
import { config } from '../config';

const DOCKER_IMAGE = 'dorowu/ubuntu-desktop-lxde-vnc:latest';

// ── Pull progress types ────────────────────────────────────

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

// ── DockerService ──────────────────────────────────────────

export class DockerService extends EventEmitter {
  private client: Docker;
  private imagePulled = false;
  private imagePullPromise: Promise<void> | null = null;

  // Progress tracking
  private pullState: PullStatus['state'] = 'idle';
  private pullMessage = '';
  private pullLayers = new Map<string, LayerProgress>();
  private pullError = '';

  constructor() {
    super();
    this.client = new Docker();
  }

  /**
   * Public method to ensure image is available (used for background pre-fetch).
   */
  async ensureImage(): Promise<void> {
    return this.pullImage();
  }

  /**
   * Get current pull status (for SSE endpoint).
   */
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

  /**
   * Pull the sandbox image. Uses a cached promise so multiple calls
   * while a pull is in progress don't start duplicate pulls.
   */
  private async pullImage(): Promise<void> {
    // Already pulled successfully
    if (this.imagePulled) {
      this.emit('progress', this.getPullStatus());
      return;
    }

    // Pull already in progress — wait for it
    if (this.imagePullPromise) {
      console.log('⏳ Image pull already in progress, waiting...');
      return this.imagePullPromise;
    }

    // Check if image already exists locally
    this.pullState = 'checking';
    this.pullMessage = 'Checking for local image...';
    this.emit('progress', this.getPullStatus());

    try {
      const images = await this.client.listImages({
        filters: JSON.stringify({ reference: [DOCKER_IMAGE] }),
      });
      if (images.length > 0) {
        console.log(`✅ Image ${DOCKER_IMAGE} already available locally`);
        this.imagePulled = true;
        this.pullState = 'done';
        this.pullMessage = 'Image ready';
        this.emit('progress', this.getPullStatus());
        return;
      }
    } catch {
      // Ignore — will just try to pull
    }

    // Start pulling
    console.log(`📦 Pulling Docker image ${DOCKER_IMAGE}...`);
    this.pullState = 'pulling';
    this.pullMessage = 'Starting pull...';
    this.pullLayers.clear();
    this.emit('progress', this.getPullStatus());

    this.imagePullPromise = new Promise<void>((resolve, reject) => {
      this.client.pull(DOCKER_IMAGE, (err: Error | null, stream: NodeJS.ReadableStream) => {
        if (err) {
          console.error('❌ Failed to start image pull:', err.message);
          this.pullState = 'error';
          this.pullError = err.message;
          this.imagePullPromise = null;
          this.emit('progress', this.getPullStatus());
          reject(err);
          return;
        }

        this.client.modem.followProgress(
          stream,
          (followErr: Error | null) => {
            if (followErr) {
              console.error('❌ Image pull failed:', followErr.message);
              this.pullState = 'error';
              this.pullError = followErr.message;
              this.imagePullPromise = null;
              this.emit('progress', this.getPullStatus());
              reject(followErr);
            } else {
              console.log(`✅ Image ${DOCKER_IMAGE} pulled successfully`);
              this.imagePulled = true;
              this.pullState = 'done';
              this.pullMessage = 'Image ready';
              this.emit('progress', this.getPullStatus());
              resolve();
            }
          },
          (event: Record<string, unknown>) => {
            // onProgress callback — fires for each status update
            this.handleProgressEvent(event);
          },
        );
      });
    });

    return this.imagePullPromise;
  }

  /**
   * Handle a single docker pull progress event.
   */
  private handleProgressEvent(event: Record<string, unknown>): void {
    const id = String(event.id || '');
    const status = String(event.status || '');
    const detail = event.progressDetail as { current?: number; total?: number } | null;
    const progress = String(event.progress || '');

    // Track per-layer progress
    if (id) {
      const current = detail?.current || 0;
      const total = detail?.total || 0;
      this.pullLayers.set(id, { id, status, current, total, progress });
    }

    // Update the human-readable message with the most recent interesting status
    if (status.startsWith('Pulling') || status.startsWith('Downloading') || status === 'Extracting') {
      this.pullMessage = progress || status;
    } else if (status.includes('Downloaded newer image') || status.includes('Pull complete') && !id) {
      this.pullMessage = 'Finalizing...';
    }

    this.emit('progress', this.getPullStatus());
  }

  /**
   * Calculate overall download percentage from all layers.
   */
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

  /**
   * Create and start a new sandbox container for the given user.
   */
  async createInstance(userId: number, port: number): Promise<{ containerId: string; port: number }> {
    console.log(`🔨 Creating sandbox instance for user ${userId} on port ${port}...`);

    this.pullState = 'pulling';
    this.pullMessage = 'Preparing image...';
    this.emit('progress', this.getPullStatus());

    // Ensure the image is available (cached after first pull)
    await this.pullImage();

    this.pullState = 'creating';
    this.pullMessage = 'Creating container...';
    this.emit('progress', this.getPullStatus());

    console.log(`🐳 Creating container from ${DOCKER_IMAGE}...`);
    const container = await this.client.createContainer({
      Image: DOCKER_IMAGE,
      Tty: true,
      Env: [
        `RESOLUTION=1280x720`,
        `VNC_PASSWORD=${config.vncPassword}`,
      ],
      ExposedPorts: {
        '6080/tcp': {},
      },
      HostConfig: {
        Memory: 1073741824, // 1 GB
        NanoCpus: 1000000000, // 1 CPU
        PortBindings: {
          '6080/tcp': [{ HostPort: String(port) }],
        },
        AutoRemove: false,
      },
    });

    const containerId = container.id.substring(0, 12);
    console.log(`✅ Container created: ${containerId}`);

    this.pullMessage = 'Starting container...';
    this.emit('progress', this.getPullStatus());

    try {
      await container.start();
      console.log(`🚀 Container started: ${containerId} (port ${port})`);
    } catch (startError) {
      console.error(`❌ Failed to start container ${containerId}, removing...`);
      try {
        await container.remove({ force: true });
      } catch {
        // Ignore cleanup errors
      }
      throw startError;
    }

    return {
      containerId: container.id,
      port,
    };
  }

  /**
   * Stop and remove a container by ID.
   */
  async destroyInstance(containerId: string): Promise<void> {
    const shortId = containerId.substring(0, 12);
    console.log(`🗑️ Destroying container ${shortId}...`);
    const container = this.client.getContainer(containerId);

    try {
      await container.stop({ t: 10 });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      if (!message.includes('No such container') && !message.includes('is not running')) {
        console.warn(`Warning stopping container ${shortId}: ${message}`);
      }
    }

    try {
      await container.remove({ force: true });
      console.log(`✅ Container ${shortId} removed`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      if (!message.includes('No such container')) {
        console.warn(`Warning removing container ${shortId}: ${message}`);
      }
    }
  }

  /**
   * Check whether a container is currently running.
   */
  async isContainerRunning(containerId: string): Promise<boolean> {
    try {
      const container = this.client.getContainer(containerId);
      const data = await container.inspect();
      return data.State?.Status === 'running';
    } catch {
      return false;
    }
  }

  /**
   * Get CPU and memory stats for a running container.
   */
  async getContainerStats(containerId: string): Promise<{
    cpuPercent: number;
    memoryUsage: number;
    memoryLimit: number;
  }> {
    const container = this.client.getContainer(containerId);
    const stats = await container.stats({ stream: false });

    const cpuDelta = stats.cpu_stats.cpu_usage.total_usage - stats.precpu_stats.cpu_usage.total_usage;
    const systemDelta = stats.cpu_stats.system_cpu_usage - stats.precpu_stats.system_cpu_usage;
    const numCpus = stats.cpu_stats.online_cpus || 1;
    const cpuPercent = systemDelta > 0 ? (cpuDelta / systemDelta) * numCpus * 100 : 0;

    const memoryUsage = stats.memory_stats.usage || 0;
    const memoryLimit = stats.memory_stats.limit || 0;

    return {
      cpuPercent: Math.round(cpuPercent * 100) / 100,
      memoryUsage,
      memoryLimit,
    };
  }
}

// Singleton instance
export const dockerService = new DockerService();
