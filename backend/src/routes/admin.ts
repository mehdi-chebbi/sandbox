import { Router, Request, Response } from 'express';
import { eq, and, sql } from 'drizzle-orm';
import { db } from '../db';
import { users, instances } from '../db/schema';
import { requireAdmin, AuthenticatedRequest } from '../middleware/auth';
import { getOrchestrator } from '../services';

const router = Router();

// All admin routes require admin auth
router.use(requireAdmin);

// ── GET /users — List all users with active instance info ────

router.get('/users', async (req: Request, res: Response): Promise<void> => {
  const _req = req as AuthenticatedRequest;
  try {
    const allUsers = await db.select({
      id: users.id,
      email: users.email,
      role: users.role,
      createdAt: users.createdAt,
    }).from(users);

    // For each user, check if they have a running instance
    const usersWithStatus = await Promise.all(
      allUsers.map(async (user) => {
        const [runningInstance] = await db.select({ id: instances.id })
          .from(instances)
          .where(and(
            eq(instances.userId, user.id),
            eq(instances.status, 'running'),
          ))
          .limit(1);

        return {
          ...user,
          hasActiveInstance: runningInstance !== undefined,
        };
      }),
    );

    res.status(200).json({ users: usersWithStatus });
  } catch (error) {
    console.error('Admin list users error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /instances — List all instances with container stats ─────

router.get('/instances', async (req: Request, res: Response): Promise<void> => {
  const _req = req as AuthenticatedRequest;
  try {
    const allInstances = await db
      .select({
        id: instances.id,
        userEmail: users.email,
        userId: users.id,
        containerId: instances.containerId,
        host: instances.host,
        port: instances.port,
        status: instances.status,
        createdAt: instances.createdAt,
        destroyedAt: instances.destroyedAt,
      })
      .from(instances)
      .innerJoin(users, eq(instances.userId, users.id));

    const instancesWithStats = await Promise.all(
      allInstances.map(async (inst) => {
        let cpuPercent = 0;
        let memoryUsage = 0;

        if (inst.status === 'running' && inst.containerId) {
          try {
            const stats = await getOrchestrator().getContainerStats(inst.containerId);
            cpuPercent = stats.cpuPercent;
            memoryUsage = stats.memoryUsage;
          } catch {
            // Stats unavailable — leave defaults
          }
        }

        return {
          id: inst.id,
          userEmail: inst.userEmail,
          containerId: inst.containerId,
          host: inst.host,
          port: inst.port,
          status: inst.status,
          createdAt: inst.createdAt,
          destroyedAt: inst.destroyedAt,
          cpuPercent,
          memoryUsage,
        };
      }),
    );

    res.status(200).json({ instances: instancesWithStats });
  } catch (error) {
    console.error('Admin list instances error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /stats — Aggregate system statistics ─────────────────

router.get('/stats', async (req: Request, res: Response): Promise<void> => {
  const _req = req as AuthenticatedRequest;
  try {
    // Total users
    const [userCount] = await db.select({ count: sql<number>`count(*)::int` }).from(users);
    const totalUsers = userCount?.count ?? 0;

    // Active (running) instances
    const [activeResult] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(instances)
      .where(eq(instances.status, 'running'));
    const activeInstances = activeResult?.count ?? 0;

    // Total instances ever created
    const [totalResult] = await db.select({ count: sql<number>`count(*)::int` }).from(instances);
    const totalInstancesCreated = totalResult?.count ?? 0;

    // Aggregate CPU and memory for running containers
    const runningInstances = await db.select({ containerId: instances.containerId })
      .from(instances)
      .where(eq(instances.status, 'running'));

    let totalCpuPercent = 0;
    let totalMemoryUsage = 0;

    await Promise.all(
      runningInstances.map(async (inst) => {
        if (!inst.containerId) return;
        try {
          const stats = await getOrchestrator().getContainerStats(inst.containerId);
          totalCpuPercent += stats.cpuPercent;
          totalMemoryUsage += stats.memoryUsage;
        } catch {
          // Stats unavailable for this container
        }
      }),
    );

    res.status(200).json({
      totalUsers,
      activeInstances,
      totalInstancesCreated,
      totalCpuPercent: Math.round(totalCpuPercent * 100) / 100,
      totalMemoryUsage,
    });
  } catch (error) {
    console.error('Admin stats error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
