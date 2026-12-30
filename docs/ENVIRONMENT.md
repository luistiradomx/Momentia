# Variables de entorno

La API consume `PORT`, `DATABASE_URL`, `APP_ORIGIN`, `APP_ALLOWED_ORIGINS`, `GALLERY_TOKEN_ENCRYPTION_KEY` y `NODE_ENV`. La web usa el proxy de Vite durante desarrollo. Las cargas se deshabilitan si no se configura R2; las variables de cuenta, bucket y credenciales de R2 deben configurarse juntas. No pongas credenciales reales en este archivo ni en Git. Usa un gestor de secretos en producción.

| Variable | Necesaria | Secreto | Propósito |
| --- | --- | --- | --- |
| `NODE_ENV` | Sí | No | `development`, `test` o `production`. |
| `PORT` | Sí | No | Puerto HTTP de Express. |
| `POSTGRES_HOST_PORT` | No | No | Puerto local expuesto por Compose en `127.0.0.1`; predeterminado `5433`. PostgreSQL sigue escuchando en `5432` dentro del contenedor. |
| `API_TRUST_PROXY_HOPS` | No | No | Número de proxies confiables delante de Express para obtener la IP cliente de forma correcta; predeterminado `0`. Configura solo la cantidad real de saltos, nunca un booleano de confianza global. |
| `APP_ORIGIN` | Sí | No | Origen público de la app; validar para CORS y enlaces de invitación. |
| `APP_ALLOWED_ORIGINS` | No | No | Orígenes HTTP/HTTPS exactos adicionales aceptados por la API, separados por comas. Útil en desarrollo para permitir `localhost` y la IP LAN a la vez. `APP_ORIGIN` sigue siendo el origen usado para crear invitaciones y enlaces de recuperación. |
| `GALLERY_TOKEN_ENCRYPTION_KEY` | Sí para crear/recuperar QR | Sí | Clave de 32 bytes, escrita como 64 caracteres hexadecimales. Cifra el token activo del QR para que el organizador pueda volver a mostrar y compartir el mismo enlace; conserva el valor entre reinicios y no lo guardes en Git. |
| `DATABASE_URL` | Sí | Sí en producción | Conexión PostgreSQL usada por la aplicación. En `.env.example` solo apunta al PostgreSQL local de Compose, que está limitado a loopback y usa autenticación `trust`; esa configuración no es apta para producción. |
| `RESEND_API_KEY` | Para recuperación por correo | Sí | Clave de Resend. Solo en `.env` local o en el gestor de secretos; nunca en Git. |
| `RESEND_FROM_EMAIL` | Para recuperación por correo | No | Remitente verificado en Resend, por ejemplo `Momentia <no-reply@tu-dominio>`; se configura junto con `RESEND_API_KEY`. |
| `R2_ACCOUNT_ID` | Para habilitar R2 | No | Identificador de cuenta Cloudflare. Si se omite `R2_ENDPOINT`, permite formar el endpoint S3 compatible. |
| `R2_BUCKET_NAME` | Para habilitar R2 | No | Nombre del bucket privado de fotos. |
| `R2_ACCESS_KEY_ID` | Para habilitar R2 | Sí | Identificador de credencial de servicio R2 con permisos mínimos sobre el bucket. |
| `R2_SECRET_ACCESS_KEY` | Para habilitar R2 | Sí | Secreto de la credencial R2. |
| `R2_ENDPOINT` | No | No | Endpoint S3 compatible HTTPS. Si se omite, se deriva de `R2_ACCOUNT_ID`; no debe incluir credenciales. |
| `R2_REGION` | No | No | Región compatible con S3; valor predeterminado `auto`. |
| `MAX_PHOTO_SIZE_BYTES` | No | No | Límite por archivo; predeterminado 20 MiB, máximo de configuración 100 MiB. |
| `UPLOAD_URL_TTL_SECONDS` | No | No | Duración de URL de carga; predeterminado 300 segundos, máximo 900. |
| `READ_URL_TTL_SECONDS` | No | No | Duración de URL firmada para mostrar una foto; predeterminado 300 segundos, máximo 900. |

El límite del producto de 30 fotos por invitado y evento es una regla de negocio fija, validada en backend y base de datos; no debe poder elevarse cambiando una variable del entorno. Se aceptan JPEG, PNG y WebP y se inspecciona la firma del archivo al confirmarlo. Las URLs de carga y lectura duran 5 minutos por defecto; la reserva se libera tras 15 minutos si no se completa. No se necesita clave pública R2: el bucket permanece privado y entrega acceso con URLs firmadas.

Genera la clave una sola vez y guárdala en `.env` local o en el gestor de secretos: `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Si la cambias o la pierdes, la API ya no podrá recuperar enlaces QR cifrados; los tokens activos seguirán validados por su hash, pero tendrás que guardar la clave usada para mostrarlos de nuevo.

Los QR de evento y páginas familiares activos creados antes de esta mejora solo tienen el hash guardado y no se pueden descifrar. Para conservarlos, pega una vez la URL original en el panel del organizador; la API verificará que corresponda al enlace activo y guardará el token cifrado. Esto conserva el mismo QR. Si no tienes esa URL, habrá que renovarlo una vez.

## CORS del bucket R2

Para que la carga directa desde el navegador funcione, configura el bucket privado para aceptar solicitudes `PUT` desde `APP_ORIGIN` y cualquier origen local que uses, con la cabecera `Content-Type`. Si el origen de un túnel temporal no está en CORS de R2, la app reintenta la carga por una ruta del mismo origen y el servidor la envía a R2. No habilites orígenes comodín. La API no necesita que el bucket sea público.

## Desarrollo local

`.env.example` contiene solo configuración local sin contraseña ni credenciales de Resend/R2. `.env` está ignorado por Git. En Compose la base local escucha solo en `127.0.0.1:5433` por defecto, configurable con `POSTGRES_HOST_PORT`, y usa autenticación `trust` para evitar guardar una contraseña de desarrollo; esta opción solo es apropiada para el contenedor local aislado. La recuperación de contraseña queda deshabilitada hasta configurar ambos valores de Resend y verificar el dominio remitente. Producción debe usar autenticación y transporte seguro con URLs y credenciales inyectadas por el gestor de secretos. No copiar secretos de producción a desarrollo ni incluir credenciales en scripts, fixtures o capturas.

### Compartir una instancia local temporalmente

Para probar desde otra red sin dominio propio, deja la API y Vite ejecutándose y abre un túnel temporal hacia `http://localhost:5173`, por ejemplo con Cloudflare Quick Tunnel (`cloudflared tunnel --url http://localhost:5173`). El túnel publica la web; Vite reenvía `/api` a la API local en el puerto `3001`. El URL aleatorio funciona solo mientras el túnel y la computadora sigan activos y puede cambiar al reiniciarlo.

Después de copiar el origen HTTPS del túnel, ponlo en `APP_ORIGIN` en el `.env` local. Añade en `APP_ALLOWED_ORIGINS` los orígenes locales que también uses, por ejemplo `http://localhost:5173,http://192.168.1.100:5173` (sustituye por tu IP LAN). Reinicia API y Vite para que tomen los cambios. Para subir fotos desde el enlace público, agrega ese origen HTTPS exacto a CORS de R2 con los métodos de carga necesarios; el URL de Quick Tunnel cambia, así que esta configuración también puede necesitar actualizarse.

El enlace del túnel es accesible desde internet mientras esté activo; compártelo solo con quienes deban probar la app. Para uso permanente, despliega la web y API en un hosting y usa un origen HTTPS estable.
