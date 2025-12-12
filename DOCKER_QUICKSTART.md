# Docker Quick Start Guide - Phase 1

## ✅ Prerequisites Completed
- Docker Desktop installed on Windows
- WSL 2 enabled
- MongoDB running locally on your machine

## 🚀 First Time Setup

### 1. Verify Docker is Running
```bash
docker --version
docker compose version
```

You should see something like:
```
Docker version 24.x.x
Docker Compose version v2.x.x
```

### 2. Build the Docker Images
This will take 10-15 minutes the first time (transpiling 12 packages):

```bash
docker compose build
```

**What this does:**
- Installs all npm dependencies
- Builds all 20+ packages in the monorepo
- Creates optimized production images
- Uses layer caching for faster future builds

### 3. Start All Services
```bash
docker compose up
```

**What starts:**
- **Redis** - Cache and queue on port 6379
- **App** - Next.js application on port 3000
- **Realtime** - Socket.io server on port 4001

**First time startup takes ~1 minute** (Next.js needs to initialize)

### 4. Access Your Application
Open your browser:
- **Main App**: http://localhost:3000
- **Health Check**: http://localhost:3000/api/health
- **Realtime Health**: http://localhost:4001/health

## 🎯 Common Commands

### Start services (detached mode)
```bash
docker compose up -d
```

### View logs
```bash
# All services
docker compose logs -f

# Specific service
docker compose logs -f app
docker compose logs -f realtime
docker compose logs -f redis
```

### Stop services
```bash
docker compose down
```

### Rebuild after code changes
```bash
docker compose build
docker compose up
```

### Check service status
```bash
docker compose ps
```

### Restart a specific service
```bash
docker compose restart app
docker compose restart realtime
```

## 🔍 Troubleshooting

### MongoDB Connection Issues

**Error:** "MongooseServerSelectionError: connect ECONNREFUSED"

**Solution for Windows/Mac:**
Make sure `.env.docker` has:
```
DB_CONN_STRING=mongodb://host.docker.internal:27017
```

**Solution for Linux:**
Uncomment this in `docker-compose.yml` under the `app` service:
```yaml
extra_hosts:
  - "host.docker.internal:host-gateway"
```

Or use:
```
DB_CONN_STRING=mongodb://172.17.0.1:27017
```

### Redis Connection Issues

**Error:** "Error connecting to Redis"

**Check Redis is running:**
```bash
docker compose logs redis
```

Should show: "Ready to accept connections"

### App Won't Start

**Check logs:**
```bash
docker compose logs app
```

**Common issues:**
- Missing environment variables in `.env.docker`
- MongoDB not accessible
- Port 3000 already in use

**Check what's using port 3000:**
```bash
# Windows
netstat -ano | findstr :3000

# Linux/Mac
lsof -i :3000
```

### Build Fails

**Error:** "npm ERR! code EINTEGRITY"

**Solution:**
```bash
docker compose down
docker compose build --no-cache
```

This rebuilds from scratch without using cached layers.

## 📊 Verify Everything Works

### 1. Check all services are healthy
```bash
docker compose ps
```

All should show "healthy" status after ~1 minute.

### 2. Test health endpoints
```bash
# App health check
curl http://localhost:3000/api/health

# Realtime health check
curl http://localhost:4001/health

# Should both return: {"status":"healthy",...}
```

### 3. Test MongoDB connection
Login to your app and try creating/viewing data.

### 4. Test WebSocket connection
Open browser DevTools → Network tab → WS
You should see a WebSocket connection to `localhost:4001`

## 🎉 Success Criteria

Phase 1 is complete when:
- [ ] `docker compose up` starts without errors
- [ ] App accessible at http://localhost:3000
- [ ] You can login with Google OAuth
- [ ] Data loads from MongoDB
- [ ] WebSocket connection works (check browser console)
- [ ] No errors in `docker compose logs`

## 🔄 Development Workflow

### Making code changes

1. **Edit your code** (in VSCode or your editor)

2. **Rebuild and restart:**
```bash
docker compose build app
docker compose restart app
```

3. **For realtime server changes:**
```bash
docker compose build realtime
docker compose restart realtime
```

### Quick iteration tip

For faster development, you can still use `npm run dev` locally and only use Docker for testing before deploying.

## 📝 Environment Variables

All configuration is in [.env.docker](.env.docker)

**Key Docker-specific settings:**
```bash
# Use Docker service names (internal communication)
REDIS_HOST=redis                    # NOT localhost
REALTIME_URL=http://realtime:4001  # NOT localhost:4001

# Use localhost for browser (external access)
NEXT_PUBLIC_REALTIME_WS_URL=http://localhost:4001
NEXT_PUBLIC_API_URL=http://localhost:3000

# MongoDB connection
DB_CONN_STRING=mongodb://host.docker.internal:27017
```

## 🚫 What NOT to Do

- ❌ Don't commit `.env.docker` with real secrets to git
- ❌ Don't use `localhost` for internal service communication
- ❌ Don't run `npm install` outside Docker (different node_modules)
- ❌ Don't delete containers without stopping them first

## ✅ What's Next?

After Phase 1 works locally:
- **Phase 2:** Add production hardening (resource limits, health checks)
- **Phase 3:** Set up CI/CD with GitHub Actions
- **Phase 4:** Deploy to staging server
- **Phase 5:** Documentation and team training

## 🆘 Need Help?

1. Check logs: `docker compose logs -f`
2. Verify .env.docker has all variables filled in
3. Make sure MongoDB is running locally
4. Restart Docker Desktop if services won't start
5. Try `docker compose down && docker compose up --build`

---

**You're ready to test!** Run `docker compose up` and see your app running in Docker. 🎉
