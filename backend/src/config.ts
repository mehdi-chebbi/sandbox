import dotenv from 'dotenv';

dotenv.config();

export const config = {
  port: parseInt(process.env.PORT || '3001', 10),
  databaseUrl: process.env.DATABASE_URL || '',
  jwtSecret: process.env.JWT_SECRET || '',
  nodeEnv: process.env.NODE_ENV || 'development',
  vncPassword: process.env.VNC_PASSWORD || 'sandbox',

  // Kubernetes config
  k8sNamespace: process.env.K8S_NAMESPACE || 'oss-sandbox',
  k8sPvcSize: process.env.K8S_PVC_SIZE || '5Gi',
  k8sStorageClass: process.env.K8S_STORAGE_CLASS || '',  // Empty = cluster default
};

// Validate required config at startup
if (!config.databaseUrl) {
  throw new Error('DATABASE_URL environment variable is required');
}

if (!config.jwtSecret) {
  throw new Error('JWT_SECRET environment variable is required');
}
