# Roadmap de Momentia

Momentia ya cuenta con cuentas de organizador, eventos, subida móvil, galería, moderación, exportación y páginas de invitación de boda. Este refactor cambia el acceso al álbum: un QR compartido por evento, sin cuentas para quienes suben fotos. El trabajo está en curso en la rama de implementación; `main` se mantiene fuera de estos cambios.

## Fase 0 — Base local

- Node.js, workspaces, React, Express, PostgreSQL, Prisma y configuración sin secretos en Git.
- Scripts para migraciones, desarrollo local y verificación de salud.

## Fase 1 — Organizador y eventos

- Registro, inicio/cierre de sesión y recuperación de contraseña del organizador.
- Crear, editar y archivar eventos con nombre y fecha.
- Aislar los datos por propietario en la API.

## Fase 2 — Fotos y QR compartido

- Un QR revocable por evento que permite ver y subir fotos sin iniciar sesión.
- Sesión anónima por navegador y evento, sin recopilar nombre ni correo.
- Máximo de 30 fotos por sesión; PostgreSQL reserva espacios atómicamente para cargas simultáneas.
- Renovar el QR revoca el token anterior y las sesiones anónimas ligadas a él.
- Cámara móvil, selección por lotes, carga directa a R2 y galería común.

## Fase 3 — Panel del organizador

- El organizador puede subir fotos sin consumir la cuota de participantes.
- Panel con acciones claras para abrir álbum, compartir/renovar QR, moderar fotos, elegir portada y descargar ZIP.
- Paneles y controles adaptables a móvil.

## Fase 4 — Invitación de boda

- Mantener el diseño editorial de invitación, con página y QR por familia.
- Administrar nombres, contacto familiar, RSVP y edición de grupos.
- Mantener separado el QR familiar de invitación y el QR general de fotos.

## Fase 5 — Cierre de operación

- Aplicar migraciones y comprobar los flujos con PostgreSQL y R2 reales.
- Revisar acceso QR, cuota, rotación/revocación, galería, carga del organizador y exportación en móvil.
- Completar accesibilidad, límites de tasa, backups, restauración y monitoreo para producción.

## Criterio de privacidad de la cuota

La cuota se aplica por sesión anónima de navegador, no por identidad humana. Otro navegador o borrar cookies puede iniciar otra sesión. Evitar ese bypass exigiría identificar o rastrear a participantes y no forma parte de la experiencia solicitada. Dentro de una sesión, el backend garantiza el máximo incluso bajo concurrencia.

Consulta [el plan de implementación](docs/IMPLEMENTATION_PLAN.md), [la arquitectura](docs/ARCHITECTURE.md), [las variables de entorno](docs/ENVIRONMENT.md) y [los criterios de aceptación](docs/TESTING.md).
