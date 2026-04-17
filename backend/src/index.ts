import express from 'express';
import cors from 'cors';
import { config } from './config';
import { db, pool } from './db';
import { runMigrations } from './db/schema';
import authRouter from './routes/auth';
import instanceRouter from './routes/instances';
import adminRouter from './routes/admin';
import { dockerService } from './services/docker';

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

    // Pre-pull the sandbox image in the background (non-blocking)
    console.log('🔄 Pre-fetching sandbox image in background (may take a few minutes on first run)...');
    dockerService.ensureImage().catch((err: Error) => {
      console.warn('⚠️ Background image pre-fetch failed (will retry on first launch):', err.message);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

start();
