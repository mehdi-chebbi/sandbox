import { Router, Request, Response } from 'express';
import { eq, and, desc, max, sql } from 'drizzle-orm';
import { db } from '../db';
import { instances, users } from '../db/schema';
import { config } from '../config';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { dockerService } from '../services/docker';

const router = Router();

// ── GET /pull-progress — SSE stream for Docker image pull ──
// NOTE: This route does NOT use the router-level requireAuth middleware
// because SSE connections need different header handling. We check auth manually.

router.get('/pull-progress', (req: Request, res: Response): void => {
  // Auth check (manual — SSE needs special headers)
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  // Set SSE headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // Disable nginx buffering
  res.flushHeaders();

  // Send current status immediately
  const status = dockerService.getPullStatus();
  res.write(`data: ${JSON.stringify(status)}\n\n`);

  // If already done/error, close after sending
  if (status.state === 'done' || status.state === 'error') {
    res.end();
    return;
  }

  // Listen for progress updates
  const onProgress = (update: unknown) => {
    try {
      res.write(`data: ${JSON.stringify(update)}\n\n`);
    } catch {
      // Client probably disconnected
      dockerService.removeListener('progress', onProgress);
    }
  };

  dockerService.on('progress', onProgress);

  // Clean up on client disconnect
  req.on('close', () => {
    dockerService.removeListener('progress', onProgress);
  });
});

// ── All routes below require auth ───────────────────────────

router.use(requireAuth);

// ── POST / — Create a new sandbox instance ───────────────────

router.post('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const authReq = req as AuthenticatedRequest;
    const { userId } = authReq.user;

    // Check if user already has a running instance
    const existingInstances = await db.select()
      .from(instances)
      .where(and(
        eq(instances.userId, userId),
        eq(instances.status, 'running'),
      ))
      .limit(1);

    if (existingInstances.length > 0) {
      res.status(400).json({ error: 'You already have a running instance' });
      return;
    }

    // Find next available port
    const portResult = await db.select({ maxPort: max(instances.port) })
      .from(instances)
      .where(eq(instances.status, 'running'));

    const maxPort = portResult[0]?.maxPort;
    const port = maxPort ? maxPort + 1 : config.vncBasePort;

    // Create Docker container
    const { containerId } = await dockerService.createInstance(userId, port);

    // Insert DB record
    const [newInstance] = await db.insert(instances).values({
      userId,
      containerId,
      port,
      status: 'running',
    }).returning();

    res.status(201).json({
      instance: {
        id: newInstance.id,
        containerId: newInstance.containerId,
        port: newInstance.port,
        status: newInstance.status,
        createdAt: newInstance.createdAt,
      },
    });
  } catch (error) {
    console.error('Create instance error:', error);

    // Clean up any partial DB records if Docker failed
    const authReq = req as AuthenticatedRequest;
    try {
      await db.delete(instances)
        .where(and(
          eq(instances.userId, authReq.user.userId),
          eq(instances.status, 'running'),
        ));
    } catch {
      // Ignore cleanup errors
    }

    const message = error instanceof Error ? error.message : 'Failed to create instance';
    res.status(500).json({ error: message });
  }
});

// ── GET /mine — Get the current user's most recent instance ──

router.get('/mine', async (req: Request, res: Response): Promise<void> => {
  try {
    const authReq = req as AuthenticatedRequest;
    const { userId } = authReq.user;

    const [instance] = await db.select()
      .from(instances)
      .where(eq(instances.userId, userId))
      .orderBy(desc(instances.createdAt))
      .limit(1);

    if (!instance) {
      res.status(200).json({ instance: null });
      return;
    }

    // If DB says running, verify with Docker
    if (instance.status === 'running' && instance.containerId) {
      const isRunning = await dockerService.isContainerRunning(instance.containerId);
      if (!isRunning) {
        await db.update(instances)
          .set({ status: 'destroyed', destroyedAt: new Date() })
          .where(eq(instances.id, instance.id));

        res.status(200).json({
          instance: {
            id: instance.id,
            containerId: instance.containerId,
            port: instance.port,
            status: 'destroyed',
            createdAt: instance.createdAt,
          },
        });
        return;
      }
    }

    res.status(200).json({
      instance: {
        id: instance.id,
        containerId: instance.containerId,
        port: instance.port,
        status: instance.status,
        createdAt: instance.createdAt,
      },
    });
  } catch (error) {
    console.error('Get instance error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── DELETE /:id — Destroy an instance ────────────────────────

router.delete('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const authReq = req as AuthenticatedRequest;
    const rawId = req.params.id;
    const instanceId = parseInt(Array.isArray(rawId) ? rawId[0] : rawId, 10);

    if (isNaN(instanceId)) {
      res.status(400).json({ error: 'Invalid instance ID' });
      return;
    }

    const [instance] = await db.select().from(instances).where(eq(instances.id, instanceId)).limit(1);

    if (!instance) {
      res.status(404).json({ error: 'Instance not found' });
      return;
    }

    if (instance.userId !== authReq.user.userId) {
      res.status(403).json({ error: 'You do not own this instance' });
      return;
    }

    if (instance.status === 'destroyed') {
      res.status(400).json({ error: 'Instance is already destroyed' });
      return;
    }

    if (instance.containerId) {
      await dockerService.destroyInstance(instance.containerId);
    }

    await db.update(instances)
      .set({ status: 'destroyed', destroyedAt: new Date() })
      .where(eq(instances.id, instanceId));

    res.status(200).json({ message: 'Instance destroyed' });
  } catch (error) {
    console.error('Destroy instance error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
