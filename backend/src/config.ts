import dotenv from 'dotenv';

dotenv.config();

export const config = {
  port: parseInt(process.env.PORT || '3001', 10),
  databaseUrl: process.env.DATABASE_URL || '',
  jwtSecret: process.env.JWT_SECRET || '',
  nodeEnv: process.env.NODE_ENV || 'development',
  vncBasePort: parseInt(process.env.VNC_BASE_PORT || '6080', 10),
  vncPassword: process.env.VNC_PASSWORD || 'sandbox',
  sharedFolder: process.env.SHARED_FOLDER || '',
};

// Validate required config at startup
if (!config.databaseUrl) {
  throw new Error('DATABASE_URL environment variable is required');
}

if (!config.jwtSecret) {
  throw new Error('JWT_SECRET environment variable is required');
}
