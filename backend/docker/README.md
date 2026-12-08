# Local infrastructure

Docker Compose runs PostgreSQL and Redis only. Application services run on the
host during development.

## Start

From the repository root:

```powershell
Copy-Item backend/docker/.env.example backend/docker/.env
npm run infra:up
```

Check status:

```powershell
docker compose --env-file backend/docker/.env -f backend/docker/docker-compose.yml ps
```

Both containers should report `healthy`.

## Stop

```powershell
npm run infra:down
```

## Reset (destructive)

Removes local database and Redis volumes:

```powershell
docker compose --env-file backend/docker/.env -f backend/docker/docker-compose.yml down -v
```

## Port conflicts

If `5432` or `6379` is already in use, change `POSTGRES_PORT` / `REDIS_PORT`
in `backend/docker/.env` and update `DATABASE_URL` / `REDIS_URL` in
`backend/.env` accordingly.
