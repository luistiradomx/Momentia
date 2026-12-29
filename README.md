# Momentia

Plataforma web para crear álbumes fotográficos colaborativos de eventos.

## Estado

Momentia usa cuentas para organizadores y un QR compartido por evento para participantes. Los invitados pueden ver y subir fotos sin registrarse; el organizador también puede subir, moderar y exportar fotos. La invitación de boda permanece como una página y QR independiente por familia, con RSVP.

- [Arquitectura y modelo de datos](docs/ARCHITECTURE.md)
- [Fases y entregas](ROADMAP.md)
- [Variables de entorno](docs/ENVIRONMENT.md)
- [Pruebas y aceptación](docs/TESTING.md)
- [Operación y endurecimiento](docs/OPERATIONS.md)
- [Plan de implementación](docs/IMPLEMENTATION_PLAN.md)
- [Reglas para agentes y colaboradores](AGENTS.md)

## Stack previsto

Node.js, Express, TypeScript, React, Tailwind CSS, PostgreSQL, Prisma y Cloudflare R2.

## Desarrollo local

Requiere Node.js 24+ y Docker Compose. Copia `.env.example` como `.env` (no agregues `.env` a Git), luego ejecuta:

```sh
npm install
npm run db:up
npm run prisma:migrate
npm run dev
```

La base de datos Compose es solo para desarrollo local, escucha en `127.0.0.1:5433` por defecto (`POSTGRES_HOST_PORT`) y usa autenticación `trust`; no reutilices esa configuración en producción. La web queda en `http://localhost:5173` y la API en `http://localhost:3001`.
