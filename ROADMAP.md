# Roadmap de implementación

La implementación inicial P1–P7 está en `feat/photo-uploads`. La cuenta global de invitado y la sección de invitaciones de boda ya tienen modelos y UI inicial; API/web compilan. Falta aplicar las migraciones en la base local y verificar RSVP, rotación de QR y vista móvil. Las verificaciones de R2 real, el resto del recorrido E2E móvil, accesibilidad y operación del despliegue siguen pendientes. `main` permanece intacta. El estado detallado está en [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md).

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
- Permitir que la invitación cree o vincule una cuenta de invitado global reutilizable entre eventos.
- Dar acceso posterior a los eventos vinculados con email/contraseña, sin requerir otro enlace.
- Generar enlaces individuales y representación QR; guardar hashes, nunca el token reutilizable en claro.
- Definir caducidad y tratamiento de enlaces en eventos con distintas opciones de privacidad.
- Resultado: un invitado puede validar su enlace, vincular la membresía y después volver a los álbumes desde su cuenta; cada acceso queda limitado al evento/permisos concedidos.

## Fase 3 — Carga de fotos y límite concurrente

- Integrar bucket R2 privado, URL prefirmada y confirmación/verificación del objeto.
- Implementar reservas de cuota atómicas en PostgreSQL, estados idempotentes y limpieza de reservas expiradas.
- Aplicar máximo fijo de 30 fotos por invitado y evento; configuración inicial: 20 MiB por archivo, JPEG/PNG/WebP e inspección de firma del contenido.
- Resultado: pruebas de integración con cargas paralelas demuestran que cuota reservada más aceptada jamás supera 30 y que fallos liberan cuota.

## Fase 4 — Galería privada y experiencia móvil

- Crear galería paginada con medios servidos por enlaces temporales tras autorización.
- Presentar las fotos en una cuadrícula móvil de tres columnas y visor inmersivo con navegación táctil.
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

## Fase 7 — Invitaciones de boda

- Configurar una invitación editorial por evento con nombres, horarios, ubicaciones y RSVP.
- Organizar invitadas e invitados por familia y guardar el contacto principal.
- Crear una página familiar personalizada con QR y una confirmación conjunta limitada a las personas invitadas.
- Mantener QRs individuales distintos para subir fotos a Momentia y preparar enlaces de compartir sin enviarlos automáticamente.
- Resultado: las familias ven su invitación y confirman; cada persona abre su propio acceso a Momentia.

## Decisiones necesarias antes de cerrar fases

Definir proveedor de email, tamaño/tipos máximos de foto, caducidad de QR/invitaciones y URLs firmadas, zona horaria y formato de fecha, si borrar una foto libera espacio del límite, política de privacidad exacta, formato de exportación y retención de archivos. No almacenar credenciales en el repositorio; las variables propuestas están en [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md).
