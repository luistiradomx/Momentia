import { FormEvent, useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { PhotoGallery } from "./PhotoGallery";
import { PublicWeddingInvitation, WeddingInvitationManager } from "./WeddingInvitations";

type Organizer = { id: string; email: string; displayName: string };
type EventPrivacy = "INVITE_ONLY" | "GALLERY_LINK";
type MomentEvent = {
  id: string;
  name: string;
  eventDate: string;
  privacy: EventPrivacy;
  coverPhotoId: string | null;
  galleryLinkActive: boolean;
};
type EventInput = { name: string; eventDate: string; privacy: EventPrivacy };
type Guest = {
  id: string;
  displayName: string;
  email: string | null;
  revokedAt: string | null;
  guestAccount: { id: string; email: string; displayName: string } | null;
  inviteLinks: Array<{ id: string; expiresAt: string | null }>;
};
type GuestAccess = {
  guest: { id: string; displayName: string };
  event: { id: string; name: string; eventDate: string; privacy: EventPrivacy };
};
type GuestMembership = {
  guestId: string;
  displayName: string;
  event: { id: string; name: string; eventDate: string; privacy: EventPrivacy };
};
type GuestAccountState = {
  account: { id: string; email: string; displayName: string };
  memberships: GuestMembership[];
  activeGuestId: string | null;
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
    INVALID_INVITE: "Este enlace no es válido o fue revocado.",
    INVITE_EMAIL_MISMATCH: "Esta invitación está asignada a otro correo. Usa el correo que recibió la invitación.",
    INVITE_ALREADY_CLAIMED: "Esta invitación ya está vinculada a otra cuenta. Pide al organizador que la revoque y cree otra.",
    GUEST_NAME_REQUIRED: "Escribe tu nombre para crear la cuenta.",
    GUEST_ACCOUNT_EXISTS: "Ya existe una cuenta con ese correo. Usa la contraseña de esa cuenta.",
    GUEST_EVENT_NOT_FOUND: "Ya no tienes acceso a ese evento.",
    GUEST_AUTH_REQUIRED: "Tu sesión de invitado terminó. Inicia sesión con tu cuenta de invitado.",
    GUEST_EMAIL_ALREADY_INVITED: "Ya existe una invitación para ese correo en este evento.",
    GUEST_NOT_FOUND: "No se encontró a esa persona invitada.",
    PHOTO_QUOTA_EXCEEDED: "Ya alcanzaste el máximo de 30 fotos para este evento.",
    PHOTO_TOO_LARGE: "Una de las fotos supera el tamaño máximo permitido.",
    PHOTO_STORAGE_NOT_CONFIGURED: "Las cargas de fotos todavía no están habilitadas en este entorno.",
    PHOTO_STORAGE_UNAVAILABLE: "No se pudo conectar con el almacenamiento. Inténtalo de nuevo.",
    PHOTO_OBJECT_INVALID: "El archivo no coincide con el formato o tamaño indicado.",
    PHOTO_UPLOAD_NOT_FOUND: "No se encontró el archivo cargado. Puedes volver a intentarlo.",
    PHOTO_NOT_FOUND: "La foto ya no está disponible o pertenece a otro evento.",
    GALLERY_LINK_DISABLED: "Activa la privacidad “Galería con enlace” antes de compartir el álbum.",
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
  const [guestAccess, setGuestAccess] = useState<GuestAccess | null>(null);
  const [guestAccount, setGuestAccount] = useState<GuestAccountState | null>(null);
  const [guestInviteToken, setGuestInviteToken] = useState<string | null>(null);
  const [guestAuthMode, setGuestAuthMode] = useState(false);
  const [guestEventId, setGuestEventId] = useState<string | null>(null);
  const [guests, setGuests] = useState<Guest[]>([]);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [publicGalleryToken, setPublicGalleryToken] = useState<string | null>(null);
  const [galleryEventId, setGalleryEventId] = useState<string | null>(null);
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
        const galleryMatch = window.location.pathname.match(/^\/gallery\/([A-Za-z0-9_-]{43})$/);
        if (galleryMatch) {
          setPublicGalleryToken(galleryMatch[1]!);
          if (active) setReady(true);
          return;
        }
        const weddingInvitationMatch = window.location.pathname.match(/^\/wedding\/([A-Za-z0-9_-]{43})$/);
        if (weddingInvitationMatch) {
          setWeddingInvitationToken(weddingInvitationMatch[1]!);
          if (active) setReady(true);
          return;
        }
        const inviteMatch = window.location.pathname.match(/^\/invite\/([A-Za-z0-9_-]{43})$/);
        if (inviteMatch) {
          setGuestInviteToken(inviteMatch[1]!);
          setGuestAuthMode(true);
          return;
        }
        try {
          const guestResult = await apiRequest<GuestAccess>("/api/guest/me");
          if (!active) return;
          setGuestAccess(guestResult);
          return;
        } catch (caught) {
          if (!(caught instanceof Error) || caught.message !== "GUEST_AUTH_REQUIRED") throw caught;
        }
        try {
          const accountResult = await apiRequest<GuestAccountState>("/api/guest/account/me");
          if (!active) return;
          setGuestAccount(accountResult);
          const selected = accountResult.memberships.find((membership) => membership.guestId === accountResult.activeGuestId);
          if (selected) setGuestAccess({ guest: { id: selected.guestId, displayName: selected.displayName }, event: selected.event });
          setGuestAuthMode(true);
          return;
        } catch (caught) {
          if (!(caught instanceof Error) || caught.message !== "GUEST_AUTH_REQUIRED") throw caught;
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

  async function toggleGuestManager(eventId: string) {
    if (guestEventId === eventId) {
      setGuestEventId(null);
      setGuests([]);
      setInviteUrl(null);
      return;
    }
    setGuestEventId(eventId);
    setWeddingEventId(null);
    setGalleryEventId(null);
    setGuests([]);
    setInviteUrl(null);
    setError(null);
    try {
      const result = await apiRequest<{ guests: Guest[] }>(`/api/events/${encodeURIComponent(eventId)}/invites`);
      setGuests(result.guests);
    } catch (caught) {
      setError(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    }
  }

  function toggleWeddingManager(eventId: string) {
    const isOpen = weddingEventId === eventId;
    setWeddingEventId(isOpen ? null : eventId);
    setGuestEventId(null);
    setGuests([]);
    setInviteUrl(null);
    setGalleryEventId(null);
  }

  function toggleEventGallery(eventId: string) {
    setGalleryEventId(galleryEventId === eventId ? null : eventId);
    setGuestEventId(null);
    setWeddingEventId(null);
    setGuests([]);
    setInviteUrl(null);
  }

  async function loadGuests(eventId: string) {
    const result = await apiRequest<{ guests: Guest[] }>(`/api/events/${encodeURIComponent(eventId)}/invites`);
    setGuests(result.guests);
  }

  async function createInvite(eventId: string, input: { displayName: string; email?: string }) {
    setError(null);
    const result = await apiRequest<{ invite: { url: string } }>(`/api/events/${encodeURIComponent(eventId)}/invites`, {
      method: "POST",
      body: JSON.stringify(input),
    });
    setInviteUrl(result.invite.url);
    await loadGuests(eventId);
  }

  async function rotateInvite(eventId: string, guestId: string) {
    if (!window.confirm("El enlace anterior dejará de funcionar. ¿Quieres crear uno nuevo?")) return;
    const result = await apiRequest<{ invite: { url: string } }>(`/api/events/${encodeURIComponent(eventId)}/invites/${encodeURIComponent(guestId)}/rotate`, { method: "POST" });
    setInviteUrl(result.invite.url);
    await loadGuests(eventId);
  }

  async function revokeInvite(eventId: string, guest: Guest) {
    if (!window.confirm(`¿Revocar el enlace de ${guest.displayName}?`)) return;
    await apiRequest<void>(`/api/events/${encodeURIComponent(eventId)}/invites/${encodeURIComponent(guest.id)}/revoke`, { method: "POST" });
    setInviteUrl(null);
    await loadGuests(eventId);
  }

  async function guestLogout() {
    try {
      await apiRequest<void>("/api/guest/logout", { method: "POST" });
      setGuestAccess(null);
      setGuestAccount(null);
      setGuestAuthMode(true);
      setGuestInviteToken(null);
    } catch (caught) {
      setError(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    }
  }

  function setGuestAccountResult(result: GuestAccountState) {
    setGuestAccount(result);
    setGuestAuthMode(true);
    setGuestInviteToken(null);
    const selected = result.memberships.find((membership) => membership.guestId === result.activeGuestId);
    setGuestAccess(selected ? { guest: { id: selected.guestId, displayName: selected.displayName }, event: selected.event } : null);
    if (window.location.pathname.startsWith("/invite/")) window.history.replaceState(null, "", "/");
  }

  async function selectGuestEvent(guestId: string) {
    setError(null);
    try {
      const access = await apiRequest<GuestAccess>("/api/guest/account/select-event", {
        method: "POST",
        body: JSON.stringify({ guestId }),
      });
      setGuestAccess(access);
      setGuestAccount((current) => current ? { ...current, activeGuestId: guestId } : current);
    } catch (caught) {
      setError(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    }
  }

  if (!ready) {
    return <main className="flex min-h-screen items-center justify-center px-5 text-sm text-stone-600">Cargando Momentia…</main>;
  }

  if (publicGalleryToken) {
    return (
      <main className="min-h-screen px-4 py-8 sm:px-8 sm:py-12">
        <section className="mx-auto max-w-5xl rounded-3xl border border-stone-200 bg-white p-5 shadow-sm sm:p-8">
          <p className="text-sm font-semibold tracking-[0.2em] text-rose-700 uppercase">Momentia</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-stone-900">Álbum compartido</h1>
          <p className="mt-2 text-sm text-stone-600">Las fotos de este evento se comparten mediante un enlace privado.</p>
          <PhotoGallery endpoint={`/api/gallery/${encodeURIComponent(publicGalleryToken)}/photos`} title="Fotos del evento" />
        </section>
      </main>
    );
  }

  if (weddingInvitationToken) return <PublicWeddingInvitation token={weddingInvitationToken} />;

  if (guestAccess) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4 py-10 sm:px-8">
        <section className="w-full max-w-xl rounded-3xl border border-stone-200 bg-white p-7 shadow-sm sm:p-10">
          <p className="text-sm font-semibold tracking-[0.2em] text-rose-700 uppercase">Invitación privada</p>
          <h1 className="mt-5 text-3xl font-semibold tracking-tight text-stone-900 sm:text-4xl">{guestAccess.event.name}</h1>
          <p className="mt-3 text-stone-600">Hola, {guestAccess.guest.displayName}. Tu invitación está activa para este evento.</p>
          {guestAccount && <div className="mt-5 flex flex-wrap gap-2">
            <button className="rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-50" type="button" onClick={() => setGuestAccess(null)}>Mis eventos</button>
            <span className="self-center text-xs text-stone-500">Cuenta: {guestAccount.account.email}</span>
          </div>}
          <GuestPhotoUploader />
          <PhotoGallery endpoint="/api/guest/photos" title="Fotos del evento" />
          {error && <p className="mt-4 text-sm text-rose-800" role="alert">{error}</p>}
          <button className="mt-6 rounded-xl border border-stone-300 px-4 py-3 text-sm font-medium text-stone-700 hover:bg-stone-50" type="button" onClick={() => void guestLogout()}>Cerrar sesión</button>
        </section>
      </main>
    );
  }

  if (guestAccount) {
    return <GuestAccountHome account={guestAccount} error={error} onSelect={selectGuestEvent} onLogout={() => void guestLogout()} />;
  }

  if (guestInviteToken || guestAuthMode) {
    return (
      <GuestAccountForm
        inviteToken={guestInviteToken}
        onSuccess={setGuestAccountResult}
        onOrganizerLogin={() => {
          setGuestInviteToken(null);
          setGuestAuthMode(false);
          setError(null);
          if (window.location.pathname.startsWith("/invite/")) window.history.replaceState(null, "", "/");
        }}
      />
    );
  }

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
          <button className="mt-4 w-full text-center text-sm font-semibold text-rose-700 underline-offset-4 hover:underline" type="button" onClick={() => { setError(null); setNotice(null); setGuestAuthMode(true); }}>
            ¿Tienes una invitación? Inicia sesión como invitado
          </button>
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
            <p className="mt-3 max-w-xl text-sm leading-6 text-stone-600 sm:text-base">Organiza tus álbumes, invitados y recuerdos desde un solo lugar.</p>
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
              <p className="mt-1 text-sm text-stone-600">Añade los datos principales. Podrás configurar invitados y portada después.</p>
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
                <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-stone-600">Crea el primero para reunir las fotos y compartir un álbum privado con tus invitados.</p>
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
                            {item.privacy === "INVITE_ONLY" ? "Solo invitados" : "Galería con enlace"}
                          </span>
                        </div>
                        <div className="mt-6 border-t border-stone-100 pt-5">
                          <p className="mb-3 text-xs font-semibold tracking-wide text-stone-500 uppercase">Administrar evento</p>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
                            <button className="min-h-12 rounded-xl border border-stone-300 px-4 py-3 text-sm font-medium text-stone-700 transition hover:border-stone-400 hover:bg-stone-50" type="button" onClick={() => setEditingId(item.id)}>Editar evento</button>
                            <button className="min-h-12 rounded-xl border border-stone-300 px-4 py-3 text-sm font-medium text-stone-700 transition hover:border-stone-400 hover:bg-stone-50" type="button" onClick={() => toggleEventGallery(item.id)}>
                              {galleryEventId === item.id ? "Cerrar álbum" : "Ver álbum"}
                            </button>
                            <button className="min-h-12 rounded-xl border border-stone-300 px-4 py-3 text-sm font-medium text-stone-700 transition hover:border-stone-400 hover:bg-stone-50" type="button" onClick={() => void toggleGuestManager(item.id)}>
                              {guestEventId === item.id ? "Cerrar invitados" : "Invitados y QR"}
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
                    {guestEventId === item.id && (
                      <div className="mt-6 border-t border-stone-200 pt-5">
                        <GuestManager
                          guests={guests}
                          inviteUrl={inviteUrl}
                          onCreate={(input) => createInvite(item.id, input)}
                          onRotate={(guestId) => rotateInvite(item.id, guestId)}
                          onRevoke={(guest) => revokeInvite(item.id, guest)}
                        />
                      </div>
                    )}
                    {weddingEventId === item.id && <WeddingInvitationManager eventId={item.id} eventName={item.name} key={`wedding-${item.id}`} />}
                    {galleryEventId === item.id && (
                      <div className="mt-6 border-t border-stone-200 pt-5">
                        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <h4 className="font-semibold text-stone-900">Administrar álbum</h4>
                            <p className="mt-1 text-xs text-stone-600">Selecciona la portada, oculta contenido o elimina fotos. La descarga requiere tu sesión.</p>
                          </div>
                          <button className="rounded-xl bg-rose-700 px-4 py-3 text-sm font-semibold text-white hover:bg-rose-800" type="button" onClick={() => downloadAlbum(item.id)}>Descargar álbum ZIP</button>
                        </div>
                        <PhotoGallery
                          key={item.id}
                          endpoint={`/api/events/${encodeURIComponent(item.id)}/photos`}
                          title="Fotos del evento"
                          manager={{
                            coverPhotoId: item.coverPhotoId,
                            onSetCover: (photoId) => setCoverPhoto(item.id, photoId),
                            onSetHidden: (photoId, hidden) => setPhotoHidden(item.id, photoId, hidden),
                            onDelete: (photoId) => deletePhoto(item.id, photoId),
                          }}
                        />
                      </div>
                    )}
                    {item.privacy === "GALLERY_LINK" && (
                      <div className="mt-6 border-t border-stone-200 pt-5">
                        <GalleryLinkManager
                          active={item.galleryLinkActive}
                          url={galleryLink?.eventId === item.id ? galleryLink.url : null}
                          onCreate={() => createGalleryLink(item.id)}
                          onRevoke={() => revokeGalleryLink(item.id)}
                        />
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

function GuestPhotoUploader() {
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);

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
      const reservation = await apiRequest<{ uploads: typeof uploads }>("/api/guest/photos/uploads", {
        method: "POST",
        body: JSON.stringify({
          photos: batch.map((file) => ({ originalName: file.name, contentType: file.type, sizeBytes: file.size })),
        }),
      });
      uploads = reservation.uploads;
      for (const [index, upload] of uploads.entries()) {
        const result = await fetch(upload.uploadUrl, { method: "PUT", headers: upload.headers, body: batch[index] });
        if (!result.ok) throw new Error("PHOTO_STORAGE_UNAVAILABLE");
        await apiRequest(`/api/guest/photos/${encodeURIComponent(upload.id)}/complete`, { method: "POST" });
        completed.add(upload.id);
        setStatus(`Foto ${index + 1} de ${uploads.length} guardada.`);
      }
      setFiles([]);
      setStatus(`Listo: ${uploads.length} ${uploads.length === 1 ? "foto guardada" : "fotos guardadas"}.`);
    } catch (caught) {
      await Promise.all(uploads.filter((upload) => !completed.has(upload.id)).map((upload) =>
        apiRequest<void>(`/api/guest/photos/${encodeURIComponent(upload.id)}/cancel`, { method: "POST" }).catch(() => undefined),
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

  return (
    <section className="mt-6 rounded-2xl bg-stone-50 p-4 sm:p-5" aria-labelledby="guest-upload-title">
      <h2 id="guest-upload-title" className="font-semibold text-stone-900">Comparte tus fotos</h2>
      <p className="mt-1 text-sm leading-5 text-stone-600">Puedes compartir hasta 30 fotos para este evento. En móvil, toma una foto y se cargará automáticamente; también puedes elegir hasta 10 fotos de tu galería.</p>
      <button
        className="mt-4 w-full rounded-xl bg-rose-700 px-4 py-3 text-sm font-semibold text-white hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
        type="button"
        onClick={() => cameraInput.current?.click()}
        disabled={busy}
      >
        {busy ? "Subiendo…" : "Tomar foto"}
      </button>
      <input
        className="sr-only"
        type="file"
        ref={cameraInput}
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        aria-label="Tomar una foto con la cámara trasera"
        disabled={busy}
        onChange={(event) => {
          const captured = event.currentTarget.files?.[0];
          if (captured) void uploadFiles([captured]);
        }}
      />
      <form className="mt-4 space-y-3" onSubmit={uploadSelected}>
        <label className="block text-sm font-medium text-stone-700">
          Elige fotos de tu galería
          <input
            className="mt-1.5 block w-full rounded-xl border border-stone-300 bg-white px-3 py-3 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-rose-50 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-rose-800"
            type="file"
            ref={fileInput}
            accept="image/jpeg,image/png,image/webp"
            multiple
            disabled={busy}
            onChange={(event) => {
              const selected = Array.from(event.currentTarget.files ?? []);
              setFiles(selected.slice(0, 10));
              setStatus(null);
              setError(selected.length > 10 ? "La tanda se limitó a las primeras 10 fotos." : null);
            }}
          />
        </label>
        {files.length > 0 && <p className="text-xs text-stone-600">{files.length} {files.length === 1 ? "foto seleccionada" : "fotos seleccionadas"}</p>}
        {error && <p className="text-sm text-rose-800" role="alert">{error}</p>}
        {status && <p className="text-sm text-emerald-800" role="status" aria-live="polite">{status}</p>}
        <button className="w-full rounded-xl bg-rose-700 px-4 py-3 text-sm font-semibold text-white hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto" type="submit" disabled={busy || files.length === 0}>
          {busy ? "Subiendo…" : "Subir fotos"}
        </button>
      </form>
    </section>
  );
}

function GuestAccountForm({
  inviteToken,
  onSuccess,
  onOrganizerLogin,
}: {
  inviteToken: string | null;
  onSuccess: (result: GuestAccountState) => void;
  onOrganizerLogin: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? "");
    try {
      const result = inviteToken
        ? await apiRequest<GuestAccountState>("/api/guest/account/accept-invite", {
          method: "POST",
          body: JSON.stringify({
            token: inviteToken,
            email,
            password,
            displayName: String(form.get("displayName") ?? "").trim(),
          }),
        })
        : await apiRequest<GuestAccountState>("/api/guest/account/login", {
          method: "POST",
          body: JSON.stringify({ email, password }),
        });
      onSuccess(result);
    } catch (caught) {
      const code = caught instanceof Error ? caught.message : "REQUEST_FAILED";
      setError(errorMessage(code));
      if (code === "GUEST_ACCOUNT_EXISTS") setNotice("Vuelve a enviar el formulario con la contraseña que ya usas; así se agregará el evento a tu cuenta.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-b from-rose-50/70 via-stone-50 to-stone-100 px-4 py-8 sm:px-8">
      <section className="w-full max-w-md rounded-[2rem] border border-white bg-white p-6 shadow-[0_24px_70px_-36px_rgba(91,35,48,0.3)] sm:p-9">
        <p className="text-xs font-semibold tracking-[0.24em] text-rose-700 uppercase">Momentia · Invitados</p>
        <h1 className="mt-5 text-3xl font-semibold tracking-tight text-stone-950">
          {inviteToken ? "Únete al álbum" : "Qué bueno verte"}
        </h1>
        <p className="mt-3 text-sm leading-6 text-stone-600">
          {inviteToken
            ? "Acepta esta invitación y crea tu cuenta. Después podrás volver a todos tus eventos con el mismo correo y contraseña."
            : "Entra a tu cuenta para volver a los eventos a los que te invitaron."}
        </p>
        <form className="mt-7 space-y-4" onSubmit={submit}>
          {inviteToken && <label className="block text-sm font-medium text-stone-700">
            Tu nombre <span className="font-normal text-stone-500">(solo si es tu primera vez)</span>
            <input className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-3 text-base outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100" name="displayName" autoComplete="name" maxLength={80} />
          </label>}
          <label className="block text-sm font-medium text-stone-700">
            Correo electrónico
            <input className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-3 text-base outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100" type="email" name="email" autoComplete="email" maxLength={254} required />
          </label>
          <label className="block text-sm font-medium text-stone-700">
            Contraseña
            <input className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-3 text-base outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100" type="password" name="password" autoComplete="current-password" minLength={inviteToken ? 12 : 1} maxLength={128} required />
            {inviteToken && <span className="mt-1 block text-xs font-normal text-stone-500">Si ya tienes cuenta, usa esa contraseña. Para una cuenta nueva, crea una de 12 caracteres o más.</span>}
          </label>
          {error && <p className="rounded-xl bg-rose-50 px-3.5 py-3 text-sm text-rose-800" role="alert">{error}</p>}
          {notice && <p className="rounded-xl bg-amber-50 px-3.5 py-3 text-sm text-amber-900" role="status">{notice}</p>}
          <button className="w-full rounded-xl bg-rose-700 px-4 py-3.5 text-sm font-semibold text-white transition hover:bg-rose-800 focus:outline-none focus:ring-2 focus:ring-rose-500 focus:ring-offset-2 disabled:opacity-60" type="submit" disabled={busy}>
            {busy ? "Un momento…" : inviteToken ? "Aceptar invitación" : "Iniciar sesión"}
          </button>
        </form>
        <button className="mt-5 w-full text-center text-sm font-semibold text-rose-700 underline-offset-4 hover:underline" type="button" onClick={onOrganizerLogin}>
          Soy organizador
        </button>
      </section>
    </main>
  );
}

function GuestAccountHome({
  account,
  error,
  onSelect,
  onLogout,
}: {
  account: GuestAccountState;
  error: string | null;
  onSelect: (guestId: string) => void;
  onLogout: () => void;
}) {
  return (
    <main className="min-h-screen bg-gradient-to-b from-rose-50/70 via-stone-50 to-stone-100 px-4 py-7 sm:px-8 sm:py-10">
      <div className="mx-auto max-w-3xl">
        <header className="flex items-center justify-between gap-4">
          <a className="text-xs font-semibold tracking-[0.22em] text-rose-700 uppercase" href="/">Momentia</a>
          <button className="rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-50" type="button" onClick={onLogout}>Cerrar sesión</button>
        </header>
        <section className="mt-12">
          <p className="text-sm font-semibold text-rose-700">Tu cuenta de invitado</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-stone-950 sm:text-4xl">Tus eventos</h1>
          <p className="mt-3 text-sm text-stone-600">Hola, {account.account.displayName}. Con esta cuenta puedes volver a tus álbumes sin pedir otro enlace.</p>
          {error && <p className="mt-5 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">{error}</p>}
          {account.memberships.length === 0 ? (
            <div className="mt-6 rounded-3xl border border-dashed border-stone-300 bg-white/70 px-5 py-10 text-center">
              <p className="font-semibold text-stone-900">Todavía no tienes eventos</p>
              <p className="mt-2 text-sm text-stone-600">Cuando aceptes una invitación, aparecerá aquí.</p>
            </div>
          ) : (
            <ul className="mt-6 grid gap-4 sm:grid-cols-2">
              {account.memberships.map((membership) => (
                <li key={membership.guestId}>
                  <button className="group flex min-h-44 w-full flex-col justify-between rounded-3xl border border-white bg-white p-5 text-left shadow-[0_16px_45px_-34px_rgba(91,35,48,0.45)] transition hover:-translate-y-0.5 hover:border-rose-200 hover:shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-600" type="button" onClick={() => onSelect(membership.guestId)}>
                    <span className="flex size-10 items-center justify-center rounded-2xl bg-rose-100 text-lg text-rose-700" aria-hidden="true">✦</span>
                    <span className="mt-6 block">
                      <span className="block text-lg font-semibold tracking-tight text-stone-900">{membership.event.name}</span>
                      <span className="mt-1 block text-sm text-stone-500">{formatDate(membership.event.eventDate)}</span>
                    </span>
                    <span className="mt-4 text-sm font-semibold text-rose-700">Abrir álbum <span aria-hidden="true">→</span></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}

function GalleryLinkManager({
  active,
  url,
  onCreate,
  onRevoke,
}: {
  active: boolean;
  url: string | null;
  onCreate: () => Promise<void>;
  onRevoke: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function create() {
    if (active && !window.confirm("El enlace anterior dejará de funcionar. ¿Quieres generar otro?")) return;
    setBusy(true);
    setMessage(null);
    try {
      await onCreate();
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
      setMessage("Enlace revocado.");
    } catch (caught) {
      setMessage(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Enlace copiado.");
    } catch {
      setMessage("No se pudo copiar automáticamente; puedes seleccionar el enlace.");
    }
  }

  return (
    <section aria-label="Enlace de galería">
      <h3 className="font-semibold text-stone-900">Enlace de solo lectura</h3>
      <p className="mt-1 text-sm leading-5 text-stone-600">Cualquier persona que tenga este enlace puede ver el álbum. Para subir fotos, cada persona necesita una invitación individual.</p>
      {active && !url && <p className="mt-2 text-sm text-amber-800">Hay un enlace activo que ya no se puede volver a mostrar. Genera uno nuevo para compartirlo.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-60" type="button" onClick={() => void create()} disabled={busy}>
          {busy ? "Procesando…" : active ? "Generar enlace nuevo" : "Crear enlace"}
        </button>
        {active && <button className="rounded-xl px-3.5 py-2.5 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60" type="button" onClick={() => void revoke()} disabled={busy}>Revocar enlace</button>}
      </div>
      {message && <p className="mt-3 text-sm text-stone-700" role="status">{message}</p>}
      {url && (
        <div className="mt-4 flex flex-col items-start gap-4 rounded-2xl bg-stone-50 p-4 sm:flex-row sm:items-center">
          <div className="rounded-xl bg-white p-3">
            <QRCodeSVG value={url} size={164} level="M" marginSize={2} title="Código QR del enlace de galería" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-stone-900">Enlace para compartir</p>
            <code className="mt-2 block break-all text-xs leading-5 text-stone-600">{url}</code>
            <button className="mt-3 rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-medium text-stone-700 hover:bg-white" type="button" onClick={() => void copy()}>Copiar enlace</button>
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
  const [privacy, setPrivacy] = useState<EventPrivacy>(initial?.privacy ?? "INVITE_ONLY");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ name, eventDate, privacy });
      if (!initial) {
        setName("");
        setEventDate(today());
        setPrivacy("INVITE_ONLY");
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
      </label>
      <label className="block text-sm font-medium text-stone-700">
        Privacidad de la galería
        <select className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3.5 py-3 text-base outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100" value={privacy} onChange={(event) => setPrivacy(event.target.value as EventPrivacy)}>
          <option value="INVITE_ONLY">Solo invitados</option>
          <option value="GALLERY_LINK">Acceso con enlace</option>
        </select>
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

function GuestManager({
  guests,
  inviteUrl,
  onCreate,
  onRotate,
  onRevoke,
}: {
  guests: Guest[];
  inviteUrl: string | null;
  onCreate: (input: { displayName: string; email?: string }) => Promise<void>;
  onRotate: (guestId: string) => Promise<void>;
  onRevoke: (guest: Guest) => Promise<void>;
}) {
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await onCreate({ displayName, ...(email.trim() ? { email: email.trim() } : {}) });
      setDisplayName("");
      setEmail("");
      setMessage("Invitación creada. El enlace completo solo se muestra esta vez.");
    } catch (caught) {
      setMessage(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    } finally {
      setBusy(false);
    }
  }

  async function copyInvite() {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setMessage("Enlace copiado.");
    } catch {
      setMessage("No se pudo copiar automáticamente. Puedes seleccionar el enlace.");
    }
  }

  async function rotateGuestInvite(guestId: string) {
    setMessage(null);
    try {
      await onRotate(guestId);
      setMessage("Enlace rotado. El QR nuevo reemplaza al anterior.");
    } catch (caught) {
      setMessage(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    }
  }

  async function revokeGuestInvite(guest: Guest) {
    setMessage(null);
    try {
      await onRevoke(guest);
      setMessage("Invitación revocada.");
    } catch (caught) {
      setMessage(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    }
  }

  return (
    <section aria-label="Invitaciones del evento">
      <h3 className="text-base font-semibold text-stone-900">Invitados</h3>
      <p className="mt-1 text-sm leading-5 text-stone-600">Cada persona recibe un enlace y QR propios. Al abrirlo crea o vincula una cuenta y luego puede volver sin pedir otro enlace. Si asignas un correo, deberá usar ese mismo para aceptar.</p>
      <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={submit}>
        <label className="text-sm font-medium text-stone-700">
          Nombre de la persona
          <input className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-base outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100" value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={80} required />
        </label>
        <label className="text-sm font-medium text-stone-700">
          Correo (opcional)
          <input className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-base outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100" type="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} />
        </label>
        <button className="rounded-xl bg-rose-700 px-4 py-3 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-60 sm:col-span-2" type="submit" disabled={busy}>
          {busy ? "Creando…" : "Crear invitación individual"}
        </button>
      </form>
      {message && <p className="mt-3 text-sm text-stone-700" role="status">{message}</p>}

      {inviteUrl && (
        <div className="mt-4 flex flex-col items-start gap-4 rounded-2xl bg-stone-50 p-4 sm:flex-row sm:items-center">
          <div className="rounded-xl bg-white p-3">
            <QRCodeSVG value={inviteUrl} size={164} level="M" marginSize={2} title="Código QR de invitación individual" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-stone-900">Enlace privado</p>
            <code className="mt-2 block break-all text-xs leading-5 text-stone-600">{inviteUrl}</code>
            <button className="mt-3 rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-medium text-stone-700 hover:bg-white" type="button" onClick={() => void copyInvite()}>Copiar enlace</button>
          </div>
        </div>
      )}

      <ul className="mt-5 divide-y divide-stone-200">
        {guests.map((guest) => {
          const active = !guest.revokedAt && guest.inviteLinks.length > 0;
          const linked = guest.guestAccount !== null;
          return (
            <li key={guest.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-stone-900">{guest.displayName}</p>
                {guest.email && <p className="truncate text-xs text-stone-500">{guest.email}</p>}
                <p className={`mt-1 text-xs ${linked ? "text-emerald-700" : active ? "text-amber-700" : "text-stone-500"}`}>{linked ? "Cuenta vinculada" : active ? "Invitación pendiente" : "Sin invitación activa"}</p>
              </div>
              <div className="flex shrink-0 gap-2">
                {(!linked || !active) && <button className="rounded-xl border border-stone-300 px-3 py-2 text-xs font-medium text-stone-700 hover:bg-white" type="button" onClick={() => void rotateGuestInvite(guest.id)}>{linked ? "Reactivar acceso" : active ? "Rotar enlace" : "Crear enlace"}</button>}
                {active && <button className="rounded-xl px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50" type="button" onClick={() => void revokeGuestInvite(guest)}>Revocar</button>}
              </div>
            </li>
          );
        })}
      </ul>
      {guests.length === 0 && <p className="mt-4 text-sm text-stone-500">Aún no hay invitaciones para este evento.</p>}
    </section>
  );
}

function formatDate(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  return new Intl.DateTimeFormat("es-MX", { dateStyle: "long", timeZone: "UTC" }).format(date);
}
