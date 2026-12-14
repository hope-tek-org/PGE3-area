# AREA

## Run

Needs Docker Compose 2.24+.

```sh
cp backend/.env.example backend/.env   # set JWT_SECRET and ENCRYPTION_KEY
docker compose up --build -d --wait
```

The port, database credentials and bind address can be changed: `cp .env.example .env`. The addresses below use the default port.

| URL | Content |
|---|---|
| http://localhost:3000/about.json | Node catalogue |
| http://localhost:3000/health | Status of each dependency |
| http://localhost:3000/docs | API, browsable |
| http://localhost:3000/openapi.json | OpenAPI description |

`docker compose down` stops it; add `-v` to erase the database.

See [ARCHITECTURE.md](ARCHITECTURE.md), the [backend](backend/README.md) and [HOWTOCONTRIBUTE.md](HOWTOCONTRIBUTE.md).
