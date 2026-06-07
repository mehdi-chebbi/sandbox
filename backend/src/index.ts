import express from 'express';
import cors from 'cors';
import { config } from './config';
import { db, pool } from './db';
import { runMigrations } from './db/schema';
import authRouter from './routes/auth';
import instanceRouter from './routes/instances';
import adminRouter from './routes/admin';
import { getOrchestrator } from './services';

const app = express();

// ── Middleware ────────────────────────────────────────────────

app.use(cors());
app.use(express.json());

// ── Routes ───────────────────────────────────────────────────

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use('/api/auth', authRouter);
app.use('/api/instances', instanceRouter);
app.use('/api/admin', adminRouter);

// ── Global error handler ─────────────────────────────────────

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// ── Start server ─────────────────────────────────────────────

async function start(): Promise<void> {
  try {
    // Run database migrations
    await runMigrations(pool);

    app.listen(config.port, () => {
      console.log(`🚀 OSS Sandbox backend running on port ${config.port}`);
    });

    // Pre-pull/check the sandbox image in the background (non-blocking)
    const orchestrator = getOrchestrator();
    console.log('🔄 Pre-fetching/checking sandbox image in background...');
    orchestrator.ensureImage().catch((err: Error) => {
      console.warn('⚠️ Background image pre-fetch failed (will retry on first launch):', err.message);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

start();
