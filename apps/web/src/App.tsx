import { FormEvent, useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { PhotoGallery } from "./PhotoGallery";
import { PublicWeddingInvitation, WeddingInvitationManager } from "./WeddingInvitations";

type Organizer = { id: string; email: string; displayName: string };
type MomentEvent = {
  id: string;
  name: string;
  eventDate: string;
  coverPhotoId: string | null;
  galleryLinkActive: boolean;
  photoAccessOpen: boolean;
};
type EventInput = { name: string; eventDate: string };
type SharedEvent = {
  id: string;
  name: string;
  eventDate: string;
  access: { status: "open" | "locked"; opensOn?: string };
};

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(path, { ...init, headers });
  const payload = response.status === 204 ? undefined : await response.json().catch(() => undefined);
  if (!response.ok) throw new Error(payload?.error ?? "REQUEST_FAILED");
  return payload as T;
}

function errorMessage(code: string): string {
  const messages: Record<string, string> = {
    AUTH_REQUIRED: "Tu sesión terminó. Vuelve a iniciar sesión.",
    EMAIL_ALREADY_REGISTERED: "Ya existe una cuenta con ese correo.",
    INVALID_CREDENTIALS: "El correo o la contraseña no son correctos.",
    PASSWORD_RECOVERY_NOT_CONFIGURED: "La recuperación por correo no está configurada en este entorno.",
    PASSWORD_RESET_TOKEN_INVALID: "El enlace de recuperación venció o ya se utilizó. Solicita uno nuevo.",
    INVALID_INPUT: "Revisa los datos e inténtalo de nuevo.",
    TOO_MANY_ATTEMPTS: "Hubo demasiados intentos. Espera unos minutos y vuelve a probar.",
    TOO_MANY_REQUESTS: "Se alcanzó el límite temporal de solicitudes. Espera un momento y vuelve a probar.",
    EVENT_NOT_FOUND: "No se encontró ese evento.",
    ORIGIN_NOT_ALLOWED: "La solicitud no coincide con el origen permitido.",
    EVENT_ACCESS_NOT_FOUND: "Este QR venció o fue revocado. Pide al organizador el QR vigente.",
    EVENT_ACCESS_REQUIRED: "Vuelve a abrir el QR del evento para continuar.",
    EVENT_NOT_OPEN: "El álbum de este evento todavía está bloqueado.",
    GALLERY_LINK_NOT_FOUND: "Este evento no tiene un QR activo.",
    GALLERY_LINK_RECOVERY_REQUIRED: "Pega el enlace actual para volver a compartirlo sin cambiar el QR.",
    GALLERY_LINK_RECOVERY_NOT_CONFIGURED: "No se configuró la clave para guardar y recuperar QR activos.",
    GALLERY_LINK_RECOVERY_INVALID: "Ese enlace no coincide con el QR activo de este evento.",
    PHOTO_QUOTA_EXCEEDED: "Ya alcanzaste el máximo de 30 fotos desde este navegador para este evento.",
    PHOTO_TOO_LARGE: "Una de las fotos supera el tamaño máximo permitido.",
    PHOTO_STORAGE_NOT_CONFIGURED: "Las cargas de fotos todavía no están habilitadas en este entorno.",
    PHOTO_STORAGE_UNAVAILABLE: "No se pudo conectar con el almacenamiento. Inténtalo de nuevo.",
    PHOTO_OBJECT_INVALID: "El archivo no coincide con el formato o tamaño indicado.",
    PHOTO_UPLOAD_NOT_FOUND: "No se encontró el archivo cargado. Puedes volver a intentarlo.",
    PHOTO_NOT_FOUND: "La foto ya no está disponible o pertenece a otro evento.",
    GALLERY_NOT_FOUND: "Este enlace de galería no es válido o fue revocado.",
    INVALID_GALLERY_QUERY: "No se pudo cargar esta página del álbum.",
  };
  return messages[code] ?? "No se pudo completar la solicitud. Inténtalo de nuevo.";
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function App() {
  const [organizer, setOrganizer] = useState<Organizer | null>(null);
  const [events, setEvents] = useState<MomentEvent[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"login" | "register" | "forgot" | "reset">("register");
  const [passwordResetToken, setPasswordResetToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showNewEventForm, setShowNewEventForm] = useState(false);
  const [sharedEvent, setSharedEvent] = useState<SharedEvent | null>(null);
  const [legacyInviteLink, setLegacyInviteLink] = useState(false);
  const [galleryEventId, setGalleryEventId] = useState<string | null>(null);
  const [galleryRevision, setGalleryRevision] = useState(0);
  const [sharedGalleryRevision, setSharedGalleryRevision] = useState(0);
  const [galleryLink, setGalleryLink] = useState<{ eventId: string; url: string } | null>(null);
  const [weddingEventId, setWeddingEventId] = useState<string | null>(null);
  const [weddingInvitationToken, setWeddingInvitationToken] = useState<string | null>(null);

  async function loadEvents() {
    const result = await apiRequest<{ events: MomentEvent[] }>("/api/events");
    setEvents(result.events);
  }

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        if (window.location.pathname === "/reset-password") {
          const token = new URLSearchParams(window.location.search).get("token");
          setMode("reset");
          if (token && /^[A-Za-z0-9_-]{43}$/.test(token)) setPasswordResetToken(token);
          else setError(errorMessage("PASSWORD_RESET_TOKEN_INVALID"));
          if (active) setReady(true);
          return;
        }
        const eventShareMatch = window.location.pathname.match(/^\/(?:event|gallery)\/([A-Za-z0-9_-]{43})$/);
        if (eventShareMatch) {
          const access = await apiRequest<{ event: Omit<SharedEvent, "access">; access: SharedEvent["access"] }>(`/api/event-access/${encodeURIComponent(eventShareMatch[1]!)}`, { method: "POST" });
          if (active) setSharedEvent({ ...access.event, access: access.access });
          return;
        }
        const weddingInvitationMatch = window.location.pathname.match(/^\/wedding\/([A-Za-z0-9_-]{43})$/);
        if (weddingInvitationMatch) {
          setWeddingInvitationToken(weddingInvitationMatch[1]!);
          if (active) setReady(true);
          return;
        }
        if (/^\/invite\/[A-Za-z0-9_-]{43}$/.test(window.location.pathname)) {
          setLegacyInviteLink(true);
          if (active) setReady(true);
          return;
        }
        const result = await apiRequest<{ user: Organizer }>("/api/auth/me");
        if (!active) return;
        setOrganizer(result.user);
        const eventResult = await apiRequest<{ events: MomentEvent[] }>("/api/events");
        if (active) setEvents(eventResult.events);
      } catch (caught) {
        if (active && caught instanceof Error && caught.message !== "AUTH_REQUIRED") {
          setError(errorMessage(caught.message));
        }
      } finally {
        if (active) setReady(true);
      }
    })();
    return () => { active = false; };
  }, []);

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const form = new FormData(event.currentTarget);
    if (mode === "forgot") {
      try {
        await apiRequest<{ message: string }>("/api/auth/forgot-password", {
          method: "POST",
          body: JSON.stringify({ email: String(form.get("email") ?? "") }),
        });
        setNotice("Si existe una cuenta con ese correo, enviaremos instrucciones para cambiar la contraseña.");
      } catch (caught) {
        setError(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
      } finally {
        setBusy(false);
      }
      return;
    }

    if (mode === "reset") {
      try {
        if (!passwordResetToken) throw new Error("PASSWORD_RESET_TOKEN_INVALID");
        await apiRequest<void>("/api/auth/reset-password", {
          method: "POST",
          body: JSON.stringify({
            token: passwordResetToken,
            password: String(form.get("password") ?? ""),
          }),
        });
        setMode("login");
        setPasswordResetToken(null);
        setNotice("Contraseña actualizada. Inicia sesión con la nueva contraseña.");
        window.history.replaceState(null, "", "/");
      } catch (caught) {
        setError(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
      } finally {
        setBusy(false);
      }
      return;
    }

    const body: Record<string, string> = {
      email: String(form.get("email") ?? ""),
      password: String(form.get("password") ?? ""),
    };
    if (mode === "register") body.displayName = String(form.get("displayName") ?? "");

    try {
      const result = await apiRequest<{ user: Organizer }>(`/api/auth/${mode}`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      setOrganizer(result.user);
      await loadEvents();
    } catch (caught) {
      setError(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    try {
      await apiRequest<void>("/api/auth/logout", { method: "POST" });
      setOrganizer(null);
      setEvents([]);
      setNotice(null);
      setError(null);
      setMode("login");
    } catch (caught) {
      setError(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    } finally {
      setBusy(false);
    }
  }

  async function createEvent(input: EventInput) {
    setError(null);
    setNotice(null);
    try {
      await apiRequest<{ event: MomentEvent }>("/api/events", {
        method: "POST",
        body: JSON.stringify(input),
      });
      await loadEvents();
      setShowNewEventForm(false);
      setNotice("El evento quedó guardado.");
    } catch (caught) {
      setError(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
      throw caught;
    }
  }

  async function updateEvent(id: string, input: EventInput) {
    setError(null);
    setNotice(null);
    try {
      await apiRequest<{ event: MomentEvent }>(`/api/events/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      });
      await loadEvents();
      setGalleryLink(null);
      setEditingId(null);
      setNotice("Los cambios quedaron guardados.");
    } catch (caught) {
      setError(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
      throw caught;
    }
  }

  async function deleteEvent(event: MomentEvent) {
    if (!window.confirm(`¿Archivar “${event.name}”? Podrás volver a crear un evento con ese nombre.`)) return;
    setError(null);
    setNotice(null);
    try {
      await apiRequest<void>(`/api/events/${encodeURIComponent(event.id)}`, { method: "DELETE" });
      setEvents((current) => current.filter((item) => item.id !== event.id));
      setNotice("El evento fue archivado.");
    } catch (caught) {
      setError(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    }
  }

  async function createGalleryLink(eventId: string) {
    const result = await apiRequest<{ url: string }>(`/api/events/${encodeURIComponent(eventId)}/gallery-link`, {
      method: "POST",
    });
    setGalleryLink({ eventId, url: result.url });
    await loadEvents();
  }

  async function revokeGalleryLink(eventId: string) {
    if (!window.confirm("El enlace dejará de funcionar para todos. ¿Quieres revocarlo?")) return;
    await apiRequest<void>(`/api/events/${encodeURIComponent(eventId)}/gallery-link`, { method: "DELETE" });
    setGalleryLink(null);
    await loadEvents();
  }

  async function setCoverPhoto(eventId: string, photoId: string) {
    await apiRequest(`/api/events/${encodeURIComponent(eventId)}/photos/${encodeURIComponent(photoId)}/cover`, { method: "POST" });
    await loadEvents();
  }

  async function setPhotoHidden(eventId: string, photoId: string, hidden: boolean) {
    await apiRequest(`/api/events/${encodeURIComponent(eventId)}/photos/${encodeURIComponent(photoId)}`, {
      method: "PATCH",
      body: JSON.stringify({ hidden }),
    });
  }

  async function deletePhoto(eventId: string, photoId: string) {
    await apiRequest(`/api/events/${encodeURIComponent(eventId)}/photos/${encodeURIComponent(photoId)}`, { method: "DELETE" });
    await loadEvents();
  }

  function downloadAlbum(eventId: string) {
    window.location.assign(`/api/events/${encodeURIComponent(eventId)}/photos/export`);
  }

  function toggleWeddingManager(eventId: string) {
    const isOpen = weddingEventId === eventId;
    setWeddingEventId(isOpen ? null : eventId);
    setGalleryEventId(null);
  }

  function toggleEventGallery(eventId: string) {
    setGalleryEventId(galleryEventId === eventId ? null : eventId);
    setWeddingEventId(null);
  }

  if (!ready) {
    return <main className="flex min-h-screen items-center justify-center px-5 text-sm text-stone-600">Cargando Momentia…</main>;
  }

  if (weddingInvitationToken) return <PublicWeddingInvitation token={weddingInvitationToken} />;
  if (legacyInviteLink) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4 py-10">
        <section className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-7 shadow-sm">
          <p className="text-xs font-semibold tracking-[0.2em] text-rose-700 uppercase">Momentia</p>
          <h1 className="mt-4 text-2xl font-semibold text-stone-900">Este QR individual ya no se usa</h1>
          <p className="mt-2 text-sm leading-6 text-stone-600">Los invitados ya no necesitan una cuenta. Pide el QR vigente del evento para ver el álbum y compartir fotos.</p>
        </section>
      </main>
    );
  }

  const eventSharePath = /^\/(?:event|gallery)\/[A-Za-z0-9_-]{43}$/.test(window.location.pathname);
  if (sharedEvent) {
    if (sharedEvent.access.status === "locked") {
      return (
        <main className="flex min-h-screen items-center justify-center bg-[#faf9f7] px-4 py-10">
          <section className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-7 text-center shadow-sm sm:p-9">
            <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-rose-50 text-2xl text-rose-800" aria-hidden="true">⌑</span>
            <p className="mt-5 text-xs font-semibold tracking-[0.2em] text-rose-700 uppercase">Momentia · Álbum privado</p>
            <h1 className="mt-3 text-2xl font-semibold tracking-tight text-stone-900">El álbum todavía está cerrado</h1>
            <p className="mt-2 text-sm leading-6 text-stone-600">El acceso se habilita el día del evento. Guarda este QR y vuelve a abrirlo en esa fecha.</p>
            <div className="mt-5 rounded-2xl bg-stone-50 px-4 py-3">
              <p className="text-xs font-medium text-stone-500">{sharedEvent.name}</p>
              <p className="mt-1 font-semibold text-stone-900">{formatDate(sharedEvent.access.opensOn ?? sharedEvent.eventDate)}</p>
            </div>
          </section>
        </main>
      );
    }
    return (
      <main className="min-h-screen bg-[#faf9f7] px-4 py-6 sm:px-8 sm:py-10">
        <div className="mx-auto max-w-5xl">
          <header className="flex items-center justify-between gap-4 border-b border-stone-200 pb-4">
            <a className="text-xs font-semibold tracking-[0.2em] text-rose-700 uppercase" href="/">Momentia</a>
            <span className="rounded-full bg-white px-3 py-1.5 text-xs font-medium text-stone-600">Álbum por QR · sin cuenta</span>
          </header>
          <section className="mt-7 rounded-3xl border border-stone-200 bg-white p-5 shadow-sm sm:p-8">
            <p className="text-xs font-semibold tracking-[0.18em] text-rose-700 uppercase">Evento</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-stone-900 sm:text-4xl">{sharedEvent.name}</h1>
            <p className="mt-2 text-sm text-stone-600">{formatDate(sharedEvent.eventDate)} · Comparte aquí las fotos del evento.</p>
            <PhotoUploader eventId={sharedEvent.id} onUploaded={() => setSharedGalleryRevision((current) => current + 1)} />
            <PhotoGallery key={`${sharedEvent.id}-${sharedGalleryRevision}`} endpoint={`/api/events/${encodeURIComponent(sharedEvent.id)}/visitor/photos`} title="Todas las fotos" />
          </section>
        </div>
      </main>
    );
  }

  if (eventSharePath) return <main className="flex min-h-screen items-center justify-center px-5"><p className="max-w-sm text-center text-sm text-rose-800" role="alert">{error ?? errorMessage("EVENT_ACCESS_NOT_FOUND")}</p></main>;

  if (!organizer) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4 py-10 sm:px-8">
        <section className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-6 shadow-sm sm:p-9">
          <p className="text-sm font-semibold tracking-[0.2em] text-rose-700 uppercase">Momentia</p>
          <h1 className="mt-5 text-3xl font-semibold tracking-tight text-stone-900">
            {mode === "register" ? "Crea tu cuenta" : mode === "login" ? "Qué bueno verte" : mode === "forgot" ? "Recupera tu cuenta" : "Elige una contraseña nueva"}
          </h1>
          <p className="mt-3 text-sm leading-6 text-stone-600">
            {mode === "register" ? "Empieza a reunir las fotos de tus eventos." : mode === "login" ? "Inicia sesión para volver a tus eventos." : mode === "forgot" ? "Te enviaremos un enlace para crear una contraseña nueva." : "El enlace de recuperación solo funciona una vez y vence en una hora."}
          </p>
          <form className="mt-7 space-y-4" onSubmit={submitAuth}>
            {mode === "register" && (
              <label className="block text-sm font-medium text-stone-700">
                Nombre
                <input className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-3 text-base outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100" name="displayName" autoComplete="name" maxLength={80} required />
              </label>
            )}
            {mode !== "reset" && <label className="block text-sm font-medium text-stone-700">
              Correo electrónico
              <input className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-3 text-base outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100" type="email" name="email" autoComplete="email" maxLength={254} required />
            </label>}
            {(mode === "register" || mode === "login" || mode === "reset") && <label className="block text-sm font-medium text-stone-700">
              Contraseña {mode === "reset" ? "nueva" : ""}
              <input className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-3 text-base outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100" type="password" name="password" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={mode === "register" || mode === "reset" ? 12 : 1} maxLength={128} required />
              {(mode === "register" || mode === "reset") && <span className="mt-1 block text-xs font-normal text-stone-500">Usa al menos 12 caracteres.</span>}
            </label>}
            {error && <p className="rounded-xl bg-rose-50 px-3.5 py-3 text-sm text-rose-800" role="alert">{error}</p>}
            {notice && <p className="rounded-xl bg-emerald-50 px-3.5 py-3 text-sm text-emerald-800" role="status">{notice}</p>}
            <button className="w-full rounded-xl bg-rose-700 px-4 py-3.5 text-sm font-semibold text-white transition hover:bg-rose-800 focus:outline-none focus:ring-2 focus:ring-rose-500 focus:ring-offset-2 disabled:opacity-60" type="submit" disabled={busy || (mode === "reset" && !passwordResetToken)}>
              {busy ? "Un momento…" : mode === "register" ? "Crear cuenta" : mode === "login" ? "Iniciar sesión" : mode === "forgot" ? "Enviar instrucciones" : "Guardar contraseña nueva"}
            </button>
          </form>
          {mode === "login" && <button className="mt-4 w-full text-center text-sm font-semibold text-rose-700 underline-offset-4 hover:underline" type="button" onClick={() => { setError(null); setNotice(null); setMode("forgot"); }}>¿Olvidaste tu contraseña?</button>}
          <p className="mt-6 text-center text-sm text-stone-600">
            {mode === "register" ? "¿Ya tienes una cuenta?" : mode === "login" ? "¿Primera vez en Momentia?" : "¿Recordaste la contraseña?"}{" "}
            <button className="font-semibold text-rose-700 underline-offset-4 hover:underline" type="button" onClick={() => { setError(null); setNotice(null); setMode(mode === "register" ? "login" : mode === "login" ? "register" : "login"); }}>
              {mode === "register" ? "Inicia sesión" : mode === "login" ? "Regístrate" : "Inicia sesión"}
            </button>
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen px-4 py-7 sm:px-8 sm:py-10">
      <div className="mx-auto max-w-5xl">
        <header className="flex items-center justify-between gap-4">
          <a className="text-sm font-semibold tracking-[0.2em] text-rose-700 uppercase" href="/">Momentia</a>
          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-stone-600 sm:inline">Hola, {organizer.displayName}</span>
            <button className="rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-medium text-stone-700 hover:bg-white disabled:opacity-60" type="button" onClick={logout} disabled={busy}>Salir</button>
          </div>
        </header>

        <section className="mt-10 flex flex-col gap-5 sm:mt-14 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-rose-700">Tu espacio</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-stone-900 sm:text-4xl">Tus eventos</h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-stone-600 sm:text-base">Crea tu álbum, comparte un QR y reúne los recuerdos del evento.</p>
          </div>
          <button
            className="inline-flex min-h-12 items-center justify-center rounded-xl bg-rose-700 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-rose-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-700"
            type="button"
            aria-expanded={showNewEventForm}
            aria-controls={showNewEventForm ? "new-event-form" : undefined}
            onClick={() => setShowNewEventForm(!showNewEventForm)}
          >
            {showNewEventForm ? "Cancelar" : "+ Nuevo evento"}
          </button>
        </section>

        {showNewEventForm && (
          <section id="new-event-form" className="mt-7 rounded-3xl border border-stone-200 bg-white p-5 shadow-sm sm:p-7">
            <div className="mb-5">
              <h2 className="text-lg font-semibold text-stone-900">Crear evento</h2>
              <p className="mt-1 text-sm text-stone-600">Añade los datos principales. Después podrás compartir el QR y subir fotos.</p>
            </div>
            <EventForm key={`new-${events.length}`} onSubmit={createEvent} submitLabel="Crear evento" />
          </section>
        )}

        <section className="mt-9" aria-labelledby="event-list-title">
          <div className="flex items-end justify-between gap-4 border-b border-stone-200 pb-4">
            <div>
              <h2 id="event-list-title" className="text-xl font-semibold text-stone-900">Tus álbumes</h2>
              <p className="mt-1 text-sm text-stone-600">{events.length} {events.length === 1 ? "evento" : "eventos"}</p>
            </div>
          </div>
            {error && <p className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">{error}</p>}
            {notice && <p className="mt-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{notice}</p>}
            {events.length === 0 ? (
              <div className="mt-5 rounded-3xl border border-dashed border-stone-300 bg-white/70 px-5 py-12 text-center">
                <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-rose-50 text-xl text-rose-700" aria-hidden="true">✦</div>
                <p className="mt-4 font-semibold text-stone-900">Aún no tienes eventos</p>
                <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-stone-600">Crea el primero para reunir las fotos y compartir un QR privado con tus invitados.</p>
                {!showNewEventForm && <button className="mt-5 rounded-xl bg-rose-700 px-5 py-3 text-sm font-semibold text-white hover:bg-rose-800" type="button" onClick={() => setShowNewEventForm(true)}>Crear mi primer evento</button>}
              </div>
            ) : (
              <ul className="mt-5 space-y-5">
                {events.map((item) => (
                  <li key={item.id} className="overflow-hidden rounded-3xl border border-stone-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md sm:p-7">
                    {editingId === item.id ? (
                      <>
                        <h3 className="font-semibold text-stone-900">Editar evento</h3>
                        <EventForm
                          key={item.id}
                          initial={item}
                          onSubmit={(input) => updateEvent(item.id, input)}
                          onCancel={() => setEditingId(null)}
                          submitLabel="Guardar cambios"
                        />
                      </>
                    ) : (
                      <div>
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0">
                            <h3 className="break-words text-xl font-semibold leading-snug text-stone-900 sm:text-2xl">{item.name}</h3>
                            <p className="mt-2 text-sm text-stone-600">{formatDate(item.eventDate)}</p>
                          </div>
                          <span className="inline-flex w-fit shrink-0 rounded-full bg-stone-100 px-3 py-1.5 text-xs font-medium text-stone-700">
                            {item.galleryLinkActive ? "QR listo" : "QR pendiente"}
                          </span>
                        </div>
                        <div className="mt-6 border-t border-stone-100 pt-5">
                          <p className="mb-3 text-xs font-semibold tracking-wide text-stone-500 uppercase">Administrar evento</p>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
                            <button className="min-h-12 rounded-xl border border-stone-300 px-4 py-3 text-sm font-medium text-stone-700 transition hover:border-stone-400 hover:bg-stone-50" type="button" onClick={() => setEditingId(item.id)}>Editar evento</button>
                            <button className="min-h-12 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800 transition hover:bg-rose-100" type="button" onClick={() => toggleEventGallery(item.id)}>
                              {galleryEventId === item.id ? "Cerrar panel" : "Álbum y QR"}
                            </button>
                            <button className="min-h-12 rounded-xl border border-[#c8b6a9] bg-[#faf7f2] px-4 py-3 text-sm font-medium text-[#73363b] transition hover:bg-[#f4ebe1]" type="button" onClick={() => toggleWeddingManager(item.id)}>
                              {weddingEventId === item.id ? "Cerrar invitación" : "Invitación de boda"}
                            </button>
                          </div>
                          <div className="mt-3 flex justify-end">
                            <button className="rounded-lg px-3 py-2 text-sm font-medium text-rose-700 transition hover:bg-rose-50" type="button" onClick={() => void deleteEvent(item)}>Archivar evento</button>
                          </div>
                        </div>
                      </div>
                    )}
                    {weddingEventId === item.id && <WeddingInvitationManager eventId={item.id} eventName={item.name} key={`wedding-${item.id}`} />}
                    {galleryEventId === item.id && (
                      <div className="mt-6 border-t border-stone-200 pt-5">
                        <GalleryLinkManager
                          eventId={item.id}
                          eventName={item.name}
                          active={item.galleryLinkActive}
                          url={galleryLink?.eventId === item.id ? galleryLink.url : null}
                          onCreate={() => createGalleryLink(item.id)}
                          onRevoke={() => revokeGalleryLink(item.id)}
                        />
                        <div className="my-6 border-t border-stone-100" />
                        <PhotoUploader eventId={item.id} owner onUploaded={() => setGalleryRevision((current) => current + 1)} />
                        {item.photoAccessOpen ? <>
                          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                              <h4 className="font-semibold text-stone-900">Administrar álbum</h4>
                              <p className="mt-1 text-xs text-stone-600">Selecciona la portada, oculta contenido o elimina fotos. La descarga requiere tu sesión.</p>
                            </div>
                            <button className="rounded-xl bg-rose-700 px-4 py-3 text-sm font-semibold text-white hover:bg-rose-800" type="button" onClick={() => downloadAlbum(item.id)}>Descargar álbum ZIP</button>
                          </div>
                          <PhotoGallery
                            key={`${item.id}-${galleryRevision}`}
                            endpoint={`/api/events/${encodeURIComponent(item.id)}/photos`}
                            title="Fotos del evento"
                            manager={{
                              coverPhotoId: item.coverPhotoId,
                              onSetCover: (photoId) => setCoverPhoto(item.id, photoId),
                              onSetHidden: (photoId, hidden) => setPhotoHidden(item.id, photoId, hidden),
                              onDelete: (photoId) => deletePhoto(item.id, photoId),
                            }}
                          />
                        </> : <div className="mt-4 rounded-2xl border border-[#e8d8c5] bg-[#faf5ed] p-4 text-sm leading-6 text-stone-700" role="status">
                          El álbum está cerrado para todos hasta el {formatDate(item.eventDate)}. Puedes agregar tus fotos ahora; la galería, la moderación y la descarga se habilitarán cuando abra el evento.
                        </div>}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
      </div>
    </main>
  );
}

function PhotoUploader({ eventId, owner = false, onUploaded }: { eventId: string; owner?: boolean; onUploaded?: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const busyRef = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const endpoint = owner
    ? `/api/events/${encodeURIComponent(eventId)}/photos`
    : `/api/events/${encodeURIComponent(eventId)}/visitor/photos`;

  useEffect(() => {
    if (owner) return;
    let active = true;
    void apiRequest<{ remaining: number }>(`${endpoint}/quota`).then((result) => {
      if (active) setRemaining(result.remaining);
    }).catch((caught: unknown) => {
      if (active) setError(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    });
    return () => { active = false; };
  }, [endpoint, owner]);

  async function uploadFiles(selectedFiles: File[]) {
    const batch = selectedFiles.slice(0, 10);
    if (batch.length === 0 || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setStatus(null);
    setError(null);
    let uploads: Array<{ id: string; uploadUrl: string; headers: Record<string, string> }> = [];
    const completed = new Set<string>();
    try {
      const reservation = await apiRequest<{ uploads: typeof uploads }>(`${endpoint}/uploads`, {
        method: "POST",
        body: JSON.stringify({
          photos: batch.map((file) => ({ originalName: file.name, contentType: file.type, sizeBytes: file.size })),
        }),
      });
      uploads = reservation.uploads;
      for (const [index, upload] of uploads.entries()) {
        const result = await fetch(upload.uploadUrl, { method: "PUT", headers: upload.headers, body: batch[index] });
        if (!result.ok) throw new Error("PHOTO_STORAGE_UNAVAILABLE");
        await apiRequest(`${endpoint}/${encodeURIComponent(upload.id)}/complete`, { method: "POST" });
        completed.add(upload.id);
        setStatus(`Foto ${index + 1} de ${uploads.length} guardada.`);
      }
      setFiles([]);
      setStatus(`Listo: ${uploads.length} ${uploads.length === 1 ? "foto guardada" : "fotos guardadas"}.`);
      onUploaded?.();
      if (!owner) {
        const quota = await apiRequest<{ remaining: number }>(`${endpoint}/quota`);
        setRemaining(quota.remaining);
      }
    } catch (caught) {
      await Promise.all(uploads.filter((upload) => !completed.has(upload.id)).map((upload) =>
        apiRequest<void>(`${endpoint}/${encodeURIComponent(upload.id)}/cancel`, { method: "POST" }).catch(() => undefined),
      ));
      setError(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    } finally {
      if (fileInput.current) fileInput.current.value = "";
      if (cameraInput.current) cameraInput.current.value = "";
      busyRef.current = false;
      setBusy(false);
    }
  }

  function uploadSelected(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void uploadFiles(files);
  }

  const quotaReached = !owner && remaining === 0;
  return (
    <section className="mt-6 rounded-2xl bg-stone-50 p-4 sm:p-5" aria-labelledby={`upload-title-${eventId}`}>
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id={`upload-title-${eventId}`} className="font-semibold text-stone-900">{owner ? "Agrega tus fotos" : "Comparte tus fotos"}</h2>
          <p className="mt-1 max-w-2xl text-sm leading-5 text-stone-600">{owner
            ? "Como organizador puedes subir fotos directamente al álbum."
            : "No necesitas cuenta. Toma una foto o elige imágenes de tu galería; este navegador puede aportar hasta 30 fotos al evento."}</p>
        </div>
        {!owner && remaining !== null && <span className="mt-2 inline-flex w-fit rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-stone-700">{remaining} de 30 disponibles</span>}
      </div>
      <button className="mt-4 w-full rounded-xl bg-rose-700 px-4 py-3 text-sm font-semibold text-white hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto" type="button" onClick={() => cameraInput.current?.click()} disabled={busy || quotaReached}>
        {busy ? "Subiendo…" : "Tomar foto"}
      </button>
      <input className="sr-only" type="file" ref={cameraInput} accept="image/jpeg,image/png,image/webp" capture="environment" aria-label="Tomar una foto con la cámara trasera" disabled={busy || quotaReached} onChange={(event) => {
        const captured = event.currentTarget.files?.[0];
        if (captured) void uploadFiles([captured]);
      }} />
      <form className="mt-4 space-y-3" onSubmit={uploadSelected}>
        <label className="block text-sm font-medium text-stone-700">
          Elige fotos de tu galería
          <input className="mt-1.5 block w-full rounded-xl border border-stone-300 bg-white px-3 py-3 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-rose-50 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-rose-800" type="file" ref={fileInput} accept="image/jpeg,image/png,image/webp" multiple disabled={busy || quotaReached} onChange={(event) => {
            const selected = Array.from(event.currentTarget.files ?? []);
            setFiles(selected.slice(0, 10));
            setStatus(null);
            setError(selected.length > 10 ? "La tanda se limitó a las primeras 10 fotos." : null);
          }} />
        </label>
        {files.length > 0 && <p className="text-xs text-stone-600">{files.length} {files.length === 1 ? "foto seleccionada" : "fotos seleccionadas"}</p>}
        {error && <p className="text-sm text-rose-800" role="alert">{error}</p>}
        {status && <p className="text-sm text-emerald-800" role="status" aria-live="polite">{status}</p>}
        {quotaReached && <p className="text-sm text-stone-600">Este navegador ya llegó al límite de 30 fotos para el evento.</p>}
        <button className="w-full rounded-xl bg-rose-700 px-4 py-3 text-sm font-semibold text-white hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto" type="submit" disabled={busy || files.length === 0 || quotaReached}>{busy ? "Subiendo…" : "Subir fotos"}</button>
      </form>
    </section>
  );
}

function GalleryLinkManager({
  eventId,
  eventName,
  active,
  url,
  onCreate,
  onRevoke,
}: {
  eventId: string;
  eventName: string;
  active: boolean;
  url: string | null;
  onCreate: () => Promise<void>;
  onRevoke: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [restoredUrl, setRestoredUrl] = useState<string | null>(null);
  const [recoveryUrl, setRecoveryUrl] = useState("");
  const [needsRecovery, setNeedsRecovery] = useState(false);
  const currentUrl = url ?? restoredUrl;

  useEffect(() => {
    if (!active || currentUrl) return;
    let mounted = true;
    void apiRequest<{ url: string }>(`/api/events/${encodeURIComponent(eventId)}/gallery-link`).then((result) => {
      if (mounted) setRestoredUrl(result.url);
    }).catch((caught: unknown) => {
      if (!mounted) return;
      const code = caught instanceof Error ? caught.message : "REQUEST_FAILED";
      if (code === "GALLERY_LINK_RECOVERY_REQUIRED") {
        setNeedsRecovery(true);
        setMessage("Pega el enlace que ya compartiste para volver a mostrar este mismo QR; no lo cambia ni lo revoca.");
      } else {
        setMessage(errorMessage(code));
      }
    });
    return () => { mounted = false; };
  }, [active, currentUrl, eventId]);

  async function create() {
    if (active && !window.confirm("El enlace anterior dejará de funcionar. ¿Quieres generar otro?")) return;
    setBusy(true);
    setMessage(null);
    try {
      await onCreate();
      setNeedsRecovery(false);
      setRestoredUrl(null);
      setMessage("Enlace nuevo creado; el anterior quedó revocado.");
    } catch (caught) {
      setMessage(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    setBusy(true);
    setMessage(null);
    try {
      await onRevoke();
      setRestoredUrl(null);
      setMessage("Enlace revocado.");
    } catch (caught) {
      setMessage(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    } finally {
      setBusy(false);
    }
  }

  async function recover(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const result = await apiRequest<{ url: string }>(`/api/events/${encodeURIComponent(eventId)}/gallery-link`, {
        method: "PUT",
        body: JSON.stringify({ url: recoveryUrl }),
      });
      setRestoredUrl(result.url);
      setRecoveryUrl("");
      setNeedsRecovery(false);
      setMessage("QR activo recuperado. El enlace anterior sigue siendo el mismo.");
    } catch (caught) {
      setMessage(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!currentUrl) return;
    try {
      await navigator.clipboard.writeText(currentUrl);
      setMessage("Enlace copiado.");
    } catch {
      setMessage("No se pudo copiar automáticamente; puedes seleccionar el enlace.");
    }
  }

  return (
    <section aria-label="Enlace de galería">
      <h3 className="font-semibold text-stone-900">QR del evento</h3>
      <p className="mt-1 text-sm leading-5 text-stone-600">Puedes compartir el QR antes; el álbum se abrirá el día del evento. Desde entonces, quien tenga el QR puede ver el álbum y subir hasta 30 fotos desde su navegador, sin crear una cuenta. Renovarlo invalida el QR anterior.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-60" type="button" onClick={() => void create()} disabled={busy}>
          {busy ? "Procesando…" : active ? "Renovar QR" : "Crear QR"}
        </button>
        {active && <button className="rounded-xl px-3.5 py-2.5 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60" type="button" onClick={() => void revoke()} disabled={busy}>Revocar QR</button>}
      </div>
      {message && <p className="mt-3 text-sm text-stone-700" role="status">{message}</p>}
      {needsRecovery && <form className="mt-4 flex flex-col gap-2 sm:flex-row" onSubmit={(event) => void recover(event)}>
        <label className="sr-only" htmlFor={`recover-gallery-link-${eventId}`}>Enlace actual del QR</label>
        <input id={`recover-gallery-link-${eventId}`} className="min-w-0 flex-1 rounded-xl border border-stone-300 px-3 py-3 text-sm" type="url" required value={recoveryUrl} onChange={(event) => setRecoveryUrl(event.target.value)} placeholder={`Pega el enlace que compartiste para ${eventName}`} />
        <button className="rounded-xl border border-stone-300 px-4 py-3 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-60" type="submit" disabled={busy}>{busy ? "Guardando…" : "Recuperar QR actual"}</button>
      </form>}
      {currentUrl && (
        <div className="mt-4 flex flex-col items-start gap-4 rounded-2xl bg-stone-50 p-4 sm:flex-row sm:items-center">
          <div className="rounded-xl bg-white p-3">
            <QRCodeSVG value={currentUrl} size={164} level="M" marginSize={2} title="Código QR del enlace de galería" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-stone-900">QR listo para compartir</p>
            <code className="mt-2 block break-all text-xs leading-5 text-stone-600">{currentUrl}</code>
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-medium text-stone-700 hover:bg-white" type="button" onClick={() => void copy()}>Copiar enlace</button>
              <a className="rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-medium text-stone-700 hover:bg-white" href={currentUrl} target="_blank" rel="noreferrer">Probar QR</a>
              <a className="rounded-xl bg-[#176b4d] px-3.5 py-2.5 text-sm font-semibold text-white hover:bg-[#11543c]" href={`https://wa.me/?text=${encodeURIComponent(`Te comparto el QR del evento ${eventName}: ${currentUrl}`)}`} target="_blank" rel="noreferrer">Compartir por WhatsApp</a>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function EventForm({
  initial,
  onSubmit,
  onCancel,
  submitLabel,
}: {
  initial?: MomentEvent;
  onSubmit: (input: EventInput) => Promise<void>;
  onCancel?: () => void;
  submitLabel: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(initial?.name ?? "");
  const [eventDate, setEventDate] = useState(initial?.eventDate.slice(0, 10) ?? today());

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ name, eventDate });
      if (!initial) {
        setName("");
        setEventDate(today());
      }
    } catch {
      setError("No pudimos guardar el evento. Revisa los datos e inténtalo otra vez.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="mt-5 space-y-4" onSubmit={submit}>
      <label className="block text-sm font-medium text-stone-700">
        Nombre del evento
        <input className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-3 text-base outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100" value={name} onChange={(event) => setName(event.target.value)} minLength={1} maxLength={120} required />
      </label>
      <label className="block text-sm font-medium text-stone-700">
        Fecha
        <input className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-3 text-base outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100" type="date" value={eventDate} onChange={(event) => setEventDate(event.target.value)} required />
        <span className="mt-1 block text-xs font-normal text-stone-500">El álbum se abre el día del evento a las 00:00, hora de Ciudad de México.</span>
      </label>
      {error && <p className="text-sm text-rose-800" role="alert">{error}</p>}
      <div className="flex gap-2">
        <button className="flex-1 rounded-xl bg-rose-700 px-4 py-3.5 text-sm font-semibold text-white transition hover:bg-rose-800 focus:outline-none focus:ring-2 focus:ring-rose-500 focus:ring-offset-2 disabled:opacity-60" type="submit" disabled={busy}>
          {busy ? "Guardando…" : submitLabel}
        </button>
        {onCancel && <button className="rounded-xl border border-stone-300 px-4 py-3.5 text-sm font-medium text-stone-700 hover:bg-stone-50" type="button" onClick={onCancel}>Cancelar</button>}
      </div>
    </form>
  );
}

function formatDate(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  return new Intl.DateTimeFormat("es-MX", { dateStyle: "long", timeZone: "UTC" }).format(date);
}
