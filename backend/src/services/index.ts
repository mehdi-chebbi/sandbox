import { ContainerOrchestrator } from './orchestrator';
import { KubernetesOrchestrator } from './kubernetes';

let instance: ContainerOrchestrator | null = null;

/**
 * Get the singleton orchestrator instance (always Kubernetes).
 */
export function getOrchestrator(): ContainerOrchestrator {
  if (instance) return instance;

  console.log('🔧 Using Kubernetes orchestrator');
  instance = new KubernetesOrchestrator();

  return instance;
}
