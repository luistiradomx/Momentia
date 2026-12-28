# Momentia

Plataforma web para crear álbumes fotográficos colaborativos de eventos.

## Estado

P1 incorpora cuentas de organizador, eventos y recuperación por Resend; P2, invitaciones individuales revocables, QR y sesión privada; P3, reservas de cuota concurrentes y captura desde cámara móvil; P4, galería privada paginada y enlaces de solo lectura; P5, moderación, portada, borrado y descarga ZIP64 autenticada; P6, rate limits compartidos en PostgreSQL y guía operativa. La suite `npm test` valida API y lógica de almacenamiento simulado; R2 real y las pruebas E2E en dispositivos requieren configuración externa.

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
