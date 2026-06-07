# OSS Sandbox - Worklog

---
Task ID: 1
Agent: main
Task: Clean up workspace and create directory structure

Work Log:
- Removed `/home/z/my-project/project` directory
- Created `/home/z/my-project/front/` with src/app, src/components, src/lib subdirs
- Created `/home/z/my-project/backend/` with src/db, src/middleware, src/routes, src/services subdirs

Stage Summary:
- Workspace cleaned and ready for OSS Sandbox project
- front/ and backend/ directory structures created

---
Task ID: 2
Agent: main
Task: Write Docker Compose, Dockerfiles, and config files

Work Log:
- Created `/home/z/my-project/docker-compose.yml` with postgres, backend, and front services
- Created `/home/z/my-project/backend/Dockerfile` (multi-stage: deps → builder → runner)
- Created `/home/z/my-project/front/Dockerfile` (multi-stage: deps → builder → runner with standalone output)
- Created `/home/z/my-project/backend/package.json` with express, drizzle-orm, dockerode, jsonwebtoken, bcryptjs, pg
- Created `/home/z/my-project/backend/tsconfig.json` (commonjs, ES2022 target)
- Created `/home/z/my-project/front/package.json` with next, react, tailwindcss, recharts, lucide-react
- Created `/home/z/my-project/front/tsconfig.json` (esnext/bundler)
- Created `/home/z/my-project/front/next.config.ts` (standalone output)
- Created `/home/z/my-project/front/postcss.config.mjs` (@tailwindcss/postcss)
- Created `/home/z/my-project/backend/.env.example`
- Created `.dockerignore` for both front and backend
- Created `/home/z/my-project/.gitignore`

Stage Summary:
- Full Docker Compose setup: PostgreSQL 16 + Express backend + Next.js frontend
- Backend mounts Docker socket for container management
- Frontend uses standalone Next.js output for Docker

---
Task ID: 3
Agent: backend-builder
Task: Build Express + TypeScript backend for OSS Sandbox

Work Log:
- Created config.ts with env var parsing and validation
- Created db/schema.ts with Drizzle ORM schema (users + instances tables) and runMigrations()
- Created db/index.ts with PostgreSQL pool + Drizzle instance
- Created middleware/auth.ts with requireAuth and requireAdmin JWT middleware
- Created services/docker.ts with DockerService class (create/destroy/inspect/stats containers)
- Created routes/auth.ts (POST /register, POST /login, GET /me)
- Created routes/instances.ts (POST /, GET /mine, DELETE /:id)
- Created routes/admin.ts (GET /users, GET /instances, GET /stats)
- Created index.ts entry point with Express app setup, CORS, JSON parsing, route mounting

Stage Summary:
- Complete backend API with auth (JWT + bcrypt), instance management (dockerode), and admin endpoints
- Auto-migration on startup (raw SQL CREATE TABLE IF NOT EXISTS)
- Docker containers: 1GB RAM, 1 CPU, LXDE desktop, VNC on port 6080+

---
Task ID: 4
Agent: frontend-builder
Task: Build Next.js frontend for OSS Sandbox

Work Log:
- Created lib/api.ts with typed API client for all endpoints
- Created lib/auth.ts with token management and JWT decoding
- Created app/globals.css with Tailwind v4 theme (primary: #3183d4, secondary: #fabb33)
- Created app/layout.tsx with metadata
- Created app/page.tsx with client-side auth redirect
- Created components/Navbar.tsx with responsive auth-aware navigation
- Created app/login/page.tsx with login form (show/hide password, error/loading states)
- Created app/signup/page.tsx with registration form (inline validation, confirm password)
- Created app/dashboard/page.tsx with launch instance hero, VNC iframe viewer, destroy with confirmation, 10s polling
- Created app/admin/page.tsx with 4 stat cards, users table, instances table, 15s polling, access control

Stage Summary:
- Complete frontend with 3 pages: login/signup, user dashboard, admin dashboard
- Branded UI with #3183d4 primary and #fabb33 secondary colors
- VNC viewer embedded as iframe with autoconnect
- Responsive design, loading states, error handling throughout

---
Task ID: 5
Agent: main
Task: Fix API response type mismatches and finalize

Work Log:
- Fixed api.ts: getMe(), createInstance(), getMyInstance(), getAdminUsers(), getAdminInstances() to properly unwrap backend response objects
- Verified all backend routes return correct response shapes
- Verified all frontend pages consume API data correctly
- Created root .gitignore

Stage Summary:
- All API calls properly typed and unwrapped
- Backend and frontend are fully consistent in their data contracts
- Project is ready for `docker compose up` testing

---
Task ID: 6
Agent: main
Task: Create k8s/ folder with ServiceAccount, Role, RoleBinding manifests

Work Log:
- Created k8s/namespace.yaml — oss-sandbox namespace
- Created k8s/serviceaccount.yaml — sandbox-controller SA with automountServiceAccountToken
- Created k8s/role.yaml — Role with permissions for pods, services, PVCs (core v1) and pods metrics (metrics.k8s.io)
- Created k8s/rolebinding.yaml — RoleBinding binding sandbox-controller SA to sandbox-controller Role
- Created k8s/kustomization.yaml — Kustomize overlay for easy `kubectl apply -k k8s/`

Stage Summary:
- Complete RBAC manifests for the sandbox controller backend
- Permissions: pods (get/list/watch/create/delete), services (get/list/create/delete), PVCs (get/list/create/delete), metrics (get/list)
- Namespace: oss-sandbox (matches K8S_NAMESPACE env var default can be set to this)
- Deployment: `kubectl apply -k k8s/` or `kubectl apply -f k8s/`

---
Task ID: 7
Agent: main
Task: Fix high-priority issues — port allocation, admin host field, K8s Deployment manifests

Work Log:
- Removed stale sequential port allocation in instances.ts (LoadBalancer gives each sandbox its own IP on port 6901)
- Removed unused `max` import from drizzle-orm in instances.ts
- Added `host` field to admin.ts GET /instances select and response
- Added `host` field to frontend AdminInstance type in api.ts
- Created k8s/backend-configmap.yaml — non-sensitive env vars (PORT, K8S_NAMESPACE, K8S_PVC_SIZE)
- Created k8s/backend-secret.yaml — sensitive env vars (DATABASE_URL, JWT_SECRET, VNC_PASSWORD)
- Created k8s/backend-deployment.yaml — backend Deployment with SA, health probes, resource limits
- Created k8s/backend-service.yaml — ClusterIP Service on port 3001
- Created k8s/frontend-deployment.yaml — frontend Deployment with NEXT_PUBLIC_API_URL env, health probes
- Created k8s/frontend-service.yaml — ClusterIP Service on port 3000
- Created k8s/ingress.yaml — Ingress routing / to frontend and /api to backend
- Updated k8s/kustomization.yaml to include all new resources

Stage Summary:
- Port allocation fixed: no more DB maxPort query, each LoadBalancer sandbox uses port 6901
- Admin dashboard now shows host field for instances
- Full K8s deployment manifests ready: ConfigMap, Secret, Backend/Frontend Deployments + Services, Ingress
- Deploy with: `kubectl apply -k k8s/`
- Image refs use `oss-sandbox/backend:latest` and `oss-sandbox/frontend:latest` — replace with your registry

---
Task ID: 8
Agent: main
Task: Fix all remaining code issues — namespace defaults, admin Host column, docker-compose cleanup, hostPath removal, port param cleanup, dead env vars, PostgreSQL K8s manifest

Work Log:
- Fixed config.ts: k8sNamespace default changed from 'default' to 'oss-sandbox'
- Removed sharedFolder and vncBasePort from config.ts (no longer used)
- Fixed .env.example: K8S_NAMESPACE=oss-sandbox, removed VNC_BASE_PORT and SHARED_FOLDER
- Added "Host (LB IP)" column to admin instances table in front/src/app/admin/page.tsx
- Cleaned up docker-compose.yml: removed Docker socket mount, Windows SHARED_FOLDER path, VNC_BASE_PORT: 6080, NEXT_PUBLIC_VNC_BASE_URL; added K8s env vars
- Removed hostPath shared folder from kubernetes.ts (breaks on multi-node K8s; use PVCs + init containers instead)
- Removed unused `port` parameter from createInstance() in orchestrator.ts abstract class and kubernetes.ts implementation
- Removed unused extractServicePort() helper from kubernetes.ts
- Removed unused config import and users import from instances.ts
- Removed dead NEXT_PUBLIC_VNC_BASE_URL env var from docker-compose.yml
- Created k8s/postgres-statefulset.yaml — PostgreSQL 16 StatefulSet with PVC, health probes
- Created k8s/postgres-service.yaml — ClusterIP Service on port 5432
- Added wait-for-postgres init container to backend Deployment
- Updated k8s/backend-secret.yaml with POSTGRES_PASSWORD and full FQDN DATABASE_URL
- Updated k8s/kustomization.yaml to include Postgres resources
- Cleaned k8s/backend-configmap.yaml (removed VNC_PASSWORD, SHARED_FOLDER)
- TypeScript compiles cleanly

Stage Summary:
- All namespace defaults now match k8s/ manifests (oss-sandbox)
- Admin dashboard shows Host (LB IP) for each instance
- Docker Compose is K8s-aware (no Docker socket, correct ports, K8s env vars)
- No more hostPath volumes — PVCs only (init containers for pre-populating)
- createInstance(userId) simplified — no port param, always 6901
- PostgreSQL StatefulSet + Service added to k8s/ manifests
- Backend Deployment waits for Postgres before starting
- Full K8s stack: Namespace → RBAC → Postgres → Backend → Frontend → Ingress
