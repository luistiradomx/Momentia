# Reglas de desarrollo de Momentia

## Alcance y arquitectura

- La aplicación usa Node.js, Express y TypeScript para una API modular; React y Tailwind CSS para la interfaz; PostgreSQL y Prisma para persistencia; Cloudflare R2 para objetos fotográficos.
- Mantén el backend como monolito modular mientras el producto y su carga no justifiquen separar servicios. Separa módulos por dominio: autenticación, eventos, invitaciones, cargas, galería y administración.
- Trata `docs/ARCHITECTURE.md` como la propuesta inicial. Si una decisión cambia, actualiza esa documentación junto con el cambio.
- No implementes funcionalidades que no estén en la tarea asignada. El roadmap define el orden, no autoriza a completar todas las fases de una vez.

## Seguridad y privacidad

- Nunca guardes credenciales, tokens reales, URLs firmadas, datos personales reales ni archivos fotográficos de usuarios en Git. Usa nombres y valores ficticios en ejemplos.
- No expongas secretos R2 ni credenciales de PostgreSQL al cliente. Los objetos R2 deben ser privados; entrega acceso temporal mediante URL firmada emitida por el backend después de autorizar al usuario.
- Guarda hashes para validar tokens de sesión. Los QR activos de evento y las invitaciones familiares también pueden guardarse cifrados con AES-256-GCM para que el organizador vuelva a compartirlos; exige `GALLERY_TOKEN_ENCRYPTION_KEY`, mantenla fuera de Git y conserva el hash como verificación. Aplica revocación y compara credenciales en tiempo constante cuando corresponda.
- Verifica en cada operación que el organizador es dueño del evento o que el invitado tiene una membresía activa para ese evento, vinculada a una cuenta autenticada. El enlace de invitación solo crea esa membresía inicial. No confíes en identificadores enviados por el navegador.
- Una cuenta de invitado puede vincular varios eventos; al aceptar otro enlace exige la autenticación de esa cuenta y nunca permitas que una sesión seleccione membresías ajenas.
- Los enlaces de invitación familiar y los enlaces QR de fotos de Momentia son credenciales distintas. No devuelvas contactos familiares en rutas públicas ni expongas tokens en logs.
- En un RSVP familiar, permite confirmar entre 1 y el número de integrantes activos; si declinan, guarda 0. Valida el máximo y el plazo en el backend.
- Valida tipo real, tamaño y contenido de archivos en el servidor. No uses el nombre del archivo proporcionado por el usuario como clave de almacenamiento.
- Aplica el límite de 30 fotografías por invitado y evento en el backend, contando reservas pendientes y cargas finalizadas. La reserva debe ser atómica en PostgreSQL y resistir peticiones simultáneas; una comprobación previa seguida de una escritura no es suficiente.
- No registres tokens, contraseñas, URL firmadas ni datos sensibles en logs.

## Código y datos

- Usa TypeScript con tipos explícitos en los límites entre módulos y validación en tiempo de ejecución para entradas HTTP.
- Mantén reglas de negocio en servicios del backend; los componentes React no son una frontera de seguridad.
- Define relaciones, restricciones, índices y estados en Prisma; usa migraciones revisables. Para invariantes que Prisma no pueda expresar, crea migraciones SQL explícitas y documentadas.
- Guarda en PostgreSQL metadatos y claves de objeto, no los bytes de las fotografías.
- Usa UTC para marcas de tiempo. Conserva la fecha del evento como fecha de calendario y define la zona horaria usada al introducirla y mostrarla.
- No agregues dependencias sin explicar su propósito. Usa el gestor de paquetes y versiones fijados por los archivos del proyecto.

## Interfaz

- Diseña primero para móvil: carga con selección múltiple y estados claros, controles táctiles, galería adaptable y errores que expliquen cómo continuar.
- Mantén accesibilidad de teclado, etiquetas para formularios, contraste suficiente y estados de carga/error perceptibles.
- No muestres al visitante controles de organización ni contenido de eventos para el que carece de autorización.

## Validación de cambios

- Añade pruebas para el comportamiento nuevo en el mismo cambio: unitarias para reglas, integración para API y PostgreSQL/R2 simulado, y E2E para flujos importantes.
- Ejecuta las pruebas, análisis estático y compilación definidos por el proyecto cuando estén disponibles. No marques una verificación como aprobada si no se ejecutó.
- Para cargas simultáneas, usa una prueba de integración que lance solicitudes en paralelo contra PostgreSQL y compruebe que nunca se aceptan más de 30 fotos por invitado.
- No uses credenciales de producción en pruebas; usa servicios locales o dobles de prueba.
