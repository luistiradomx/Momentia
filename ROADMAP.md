# Roadmap de implementación

El repositorio comenzó como documentación de planificación. P0 está implementada; P1–P6 tienen implementaciones iniciales y documentación operativa, con verificación funcional pendiente. P3/P4/P5 dependen de un bucket R2 de prueba para validar cargas, galería y exportación; P6 requiere validación de despliegue, backups y retención. El trabajo sigue en `feat/photo-uploads`; `main` permanece intacta. El estado detallado está en [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md). Este roadmap organiza entregas incrementales para Node.js, Express, TypeScript, React, Tailwind CSS, PostgreSQL, Prisma y Cloudflare R2.

## Fase 0 — Base del proyecto

- Crear estructura de frontend y API, configuración TypeScript, scripts y validación de variables de entorno.
- Configurar Tailwind, PostgreSQL de desarrollo, Prisma y migraciones iniciales.
- Añadir lint, formato, compilación y una canalización de pruebas mínima.
- Resultado: ambos proyectos arrancan localmente, `/health` comprueba API y DB, y una migración limpia se aplica reproduciblemente.

## Fase 1 — Cuentas y eventos

- Registro, inicio/cierre de sesión de organizadores y protección de rutas.
- Crear/listar/editar/borrar eventos propios con nombre, fecha, privacidad y portada.
- Aislar cada consulta por propietario desde el backend.
- Resultado: pruebas API verifican múltiples eventos por organizador y niegan acceso cruzado.

## Fase 2 — Invitaciones individuales

- Crear, rotar y revocar invitaciones por invitado/evento.
- Generar enlaces individuales y representación QR; guardar hashes, nunca el token reutilizable en claro.
- Definir caducidad y tratamiento de enlaces en eventos con distintas opciones de privacidad.
- Resultado: un invitado puede validar su enlace y queda limitado al evento/permisos concedidos.

## Fase 3 — Carga de fotos y límite concurrente

- Integrar bucket R2 privado, URL prefirmada y confirmación/verificación del objeto.
- Implementar reservas de cuota atómicas en PostgreSQL, estados idempotentes y limpieza de reservas expiradas.
- Aplicar máximo fijo de 30 fotos por invitado y evento; configuración inicial: 20 MiB por archivo, JPEG/PNG/WebP e inspección de firma del contenido.
- Resultado: pruebas de integración con cargas paralelas demuestran que cuota reservada más aceptada jamás supera 30 y que fallos liberan cuota.

## Fase 4 — Galería privada y experiencia móvil

- Crear galería paginada con medios servidos por enlaces temporales tras autorización.
- Implementar estados de selección, subida, progreso y recuperación de error en React.
- Ajustar vistas a móvil y accesibilidad táctil/teclado.
- Resultado: flujo invitado probado en un viewport móvil y escenarios de acceso privado.

## Fase 5 — Administración y descarga de álbum

- Añadir portada, ocultar/restaurar y borrado de fotos; al borrar correctamente se libera una unidad de cuota.
- Transmitir un ZIP64 desde R2 con autorización del propietario y paginación de metadatos; el índice temporal privado se elimina al terminar, sin crear un archivo de álbum persistente ni un enlace reutilizable.
- Resultado: un propietario administra y descarga su evento; pruebas negativas bloquean a otros usuarios.

## Fase 6 — Endurecimiento y lanzamiento

- Aplicar límites de tasa, seguridad de respuestas y limpieza de sesiones; definir retención conservadora y permisos mínimos de R2.
- Completar monitoreo, límites compartidos para varias réplicas, respaldos y recuperación.
- Guía inicial de operación: [docs/OPERATIONS.md](docs/OPERATIONS.md).
- Ejecutar pruebas E2E completas, revisión de accesibilidad y prueba de carga enfocada en reserva simultánea.
- Resultado: criterios de [pruebas y aceptación](docs/TESTING.md) cubiertos, riesgos conocidos documentados y procedimiento de despliegue/operación listo. La fase tiene endurecimiento inicial, pero sigue pendiente la validación de producción.

## Decisiones necesarias antes de cerrar fases

Definir proveedor de email, tamaño/tipos máximos de foto, caducidad de QR/invitaciones y URLs firmadas, zona horaria y formato de fecha, si borrar una foto libera espacio del límite, política de privacidad exacta, formato de exportación y retención de archivos. No almacenar credenciales en el repositorio; las variables propuestas están en [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md).
