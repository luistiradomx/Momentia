import { FormEvent, useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";

type WeddingSettings = {
  coupleNames: string;
  welcomeMessage: string;
  ceremonyVenue: string;
  ceremonyAddress: string;
  ceremonyTime: string;
  ceremonyMapsUrl: string | null;
  receptionVenue: string;
  receptionAddress: string;
  receptionTime: string;
  receptionMapsUrl: string | null;
  attire: string | null;
  rsvpDeadline: string | null;
  footerNote: string | null;
  heroImageUrl: string | null;
};
type WeddingSettingsDraft = Omit<WeddingSettings, "rsvpDeadline"> & { rsvpDeadline: string };
type FamilyGroup = {
  id: string;
  familyName: string;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  rsvpStatus: "PENDING" | "ATTENDING" | "DECLINED";
  attendingCount: number | null;
  rsvpNote: string | null;
  respondedAt: string | null;
  revokedAt: string | null;
  guests: Array<{
    id: string;
    displayName: string;
    email: string | null;
    revokedAt: string | null;
    guestAccount: { id: string } | null;
    inviteLinks: Array<{ id: string }>;
  }>;
};
type NewGroupResult = {
  group: Pick<FamilyGroup, "id" | "familyName" | "contactName" | "contactEmail" | "contactPhone"> & { guests: Array<{ id: string; displayName: string; email: string | null }> };
  invitationUrl: string;
  photoInvitations: Array<{ guestId: string; displayName: string; url: string }>;
};
type PublicInvitation = {
  familyName: string;
  guests: string[];
  rsvpStatus: "PENDING" | "ATTENDING" | "DECLINED";
  attendingCount: number | null;
  respondedAt: string | null;
  event: { name: string; eventDate: string };
  settings: WeddingSettings;
};

const emptySettings = (eventName: string): WeddingSettingsDraft => ({
  coupleNames: eventName,
  welcomeMessage: "Nos encantará compartir este día contigo.",
  ceremonyVenue: "",
  ceremonyAddress: "",
  ceremonyTime: "14:00",
  ceremonyMapsUrl: null,
  receptionVenue: "",
  receptionAddress: "",
  receptionTime: "15:30",
  receptionMapsUrl: null,
  attire: "",
  rsvpDeadline: "",
  footerNote: "",
  heroImageUrl: "",
});

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(path, { ...init, headers });
  const payload = response.status === 204 ? undefined : await response.json().catch(() => undefined);
  if (!response.ok) throw new Error(payload?.error ?? "REQUEST_FAILED");
  return payload as T;
}

function messageFor(code: string): string {
  const messages: Record<string, string> = {
    INVALID_INPUT: "Revisa los campos marcados e inténtalo otra vez.",
    EVENT_NOT_FOUND: "No encontramos este evento.",
    GUEST_EMAIL_ALREADY_INVITED: "Ese correo ya está invitado a este evento.",
    INVITATION_GROUP_NOT_FOUND: "No encontramos esa familia.",
    GUEST_NOT_FOUND: "No encontramos a esa persona.",
    TOO_MANY_ATTEMPTS: "Hubo muchos intentos. Espera un momento y vuelve a probar.",
    RSVP_CLOSED: "El periodo para confirmar asistencia ya terminó.",
    RSVP_COUNT_INVALID: "El número de asistentes no coincide con los invitados de esta familia.",
    WEDDING_INVITATION_NOT_FOUND: "Esta invitación ya no está disponible.",
    WEDDING_SETTINGS_REQUIRED: "Guarda primero los datos de la invitación de boda.",
  };
  return messages[code] ?? "No se pudo completar la solicitud. Inténtalo de nuevo.";
}

function downloadQr(id: string, name: string) {
  const svg = document.getElementById(id);
  if (!(svg instanceof SVGElement)) return;
  const source = new XMLSerializer().serializeToString(svg);
  const blob = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${name.replace(/[^A-Za-z0-9_-]+/g, "-").toLowerCase()}.svg`;
  anchor.click();
  URL.revokeObjectURL(url);
}

function formattedDate(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  return new Intl.DateTimeFormat("es-MX", { dateStyle: "full", timeZone: "UTC" }).format(date);
}

function whatsAppShareUrl(phone: string, invitationUrl: string, familyName: string, coupleNames: string): string {
  const phoneDigits = phone.replace(/\D/g, "");
  const message = `Hola, ${familyName}. Les compartimos la invitación de ${coupleNames}: ${invitationUrl}`;
  return `https://wa.me/${phoneDigits}?text=${encodeURIComponent(message)}`;
}

function emailShareUrl(email: string, invitationUrl: string, familyName: string, coupleNames: string): string {
  const subject = `Invitación de boda · ${coupleNames}`;
  const body = `Hola, ${familyName}.\n\nNos encantará compartir este día contigo. Aquí puedes ver la invitación y confirmar tu asistencia:\n${invitationUrl}`;
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function WeddingInvitationManager({ eventId, eventName }: { eventId: string; eventName: string }) {
  const [settings, setSettings] = useState<WeddingSettingsDraft>(() => emptySettings(eventName));
  const [settingsSaved, setSettingsSaved] = useState(false);
  const [groups, setGroups] = useState<FamilyGroup[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newGroup, setNewGroup] = useState<NewGroupResult | null>(null);
  const [rotatedFamilyUrl, setRotatedFamilyUrl] = useState<{ groupId: string; url: string } | null>(null);
  const [rotatedPhotoUrl, setRotatedPhotoUrl] = useState<{ guestId: string; url: string } | null>(null);
  const [familyName, setFamilyName] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [members, setMembers] = useState([{ displayName: "", email: "" }]);
  const base = `/api/events/${encodeURIComponent(eventId)}/wedding-invitation`;

  async function loadGroups() {
    const result = await request<{ groups: FamilyGroup[] }>(`${base}/groups`);
    setGroups(result.groups);
  }

  useEffect(() => {
    let current = true;
    void Promise.all([
      request<{ settings: (WeddingSettings & { rsvpDeadline: string | null }) | null }>(`${base}/settings`),
      request<{ groups: FamilyGroup[] }>(`${base}/groups`),
    ]).then(([settingsResult, groupsResult]) => {
      if (!current) return;
      setSettings(settingsResult.settings ? {
        ...settingsResult.settings,
        rsvpDeadline: settingsResult.settings.rsvpDeadline?.slice(0, 10) ?? "",
      } : emptySettings(eventName));
      setSettingsSaved(Boolean(settingsResult.settings));
      setGroups(groupsResult.groups);
    }).catch((caught: unknown) => {
      if (current) setError(messageFor(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    }).finally(() => { if (current) setInitialLoading(false); });
    return () => { current = false; };
  }, [eventId]);

  function setField<K extends keyof WeddingSettingsDraft>(key: K, value: WeddingSettingsDraft[K]) {
    setSettings((current) => ({ ...current, [key]: value }));
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingSettings(true);
    setError(null);
    setNotice(null);
    try {
      await request(`${base}/settings`, {
        method: "PUT",
        body: JSON.stringify({
          ...settings,
          ceremonyMapsUrl: settings.ceremonyMapsUrl || null,
          receptionMapsUrl: settings.receptionMapsUrl || null,
          attire: settings.attire || null,
          rsvpDeadline: settings.rsvpDeadline || null,
          footerNote: settings.footerNote || null,
          heroImageUrl: settings.heroImageUrl || null,
        }),
      });
      setSettingsSaved(true);
      setNotice("La invitación quedó guardada. Las páginas familiares mostrarán estos cambios.");
    } catch (caught) {
      setError(messageFor(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    } finally {
      setSavingSettings(false);
    }
  }

  async function createFamilyGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreatingGroup(true);
    setError(null);
    setNotice(null);
    try {
      const result = await request<NewGroupResult>(`${base}/groups`, {
        method: "POST",
        body: JSON.stringify({
          familyName,
          contactName: contactName || null,
          contactEmail: contactEmail || null,
          contactPhone: contactPhone || null,
          guests: members.map((member) => ({ displayName: member.displayName, ...(member.email.trim() ? { email: member.email.trim() } : {}) })),
        }),
      });
      setNewGroup(result);
      setFamilyName("");
      setContactName("");
      setContactEmail("");
      setContactPhone("");
      setMembers([{ displayName: "", email: "" }]);
      await loadGroups();
      setNotice("Familia agregada. Guarda o comparte sus QRs; los enlaces personales se muestran una sola vez.");
    } catch (caught) {
      setError(messageFor(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    } finally {
      setCreatingGroup(false);
    }
  }

  async function rotateFamilyInvitation(group: FamilyGroup) {
    setError(null);
    if (!window.confirm(`El enlace público anterior de ${group.familyName} dejará de funcionar. ¿Generamos uno nuevo?`)) return;
    try {
      const result = await request<{ invitationUrl: string }>(`${base}/groups/${encodeURIComponent(group.id)}/rotate`, { method: "POST" });
      setRotatedFamilyUrl({ groupId: group.id, url: result.invitationUrl });
      await loadGroups();
    } catch (caught) {
      setError(messageFor(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    }
  }

  async function rotatePhotoLink(group: FamilyGroup, guestId: string) {
    setError(null);
    if (!window.confirm("El QR anterior de Momentia dejará de funcionar. ¿Generamos uno nuevo?")) return;
    try {
      const result = await request<{ url: string }>(`${base}/groups/${encodeURIComponent(group.id)}/guests/${encodeURIComponent(guestId)}/photo-link`, { method: "POST" });
      setRotatedPhotoUrl({ guestId, url: result.url });
      await loadGroups();
    } catch (caught) {
      setError(messageFor(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    }
  }

  async function revokeFamily(group: FamilyGroup) {
    if (!window.confirm(`La página de invitación de ${group.familyName} dejará de abrirse. El acceso personal a Momentia no cambiará. ¿La revocamos?`)) return;
    try {
      await request<void>(`${base}/groups/${encodeURIComponent(group.id)}`, { method: "DELETE" });
      setRotatedFamilyUrl(null);
      await loadGroups();
    } catch (caught) {
      setError(messageFor(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    }
  }

  function changeMember(index: number, key: "displayName" | "email", value: string) {
    setMembers((current) => current.map((member, memberIndex) => memberIndex === index ? { ...member, [key]: value } : member));
  }

  if (initialLoading) return <p className="py-5 text-sm text-stone-500" role="status">Preparando invitaciones…</p>;

  const confirmedGroups = groups.filter((group) => group.rsvpStatus === "ATTENDING").length;
  const attendingCount = groups.reduce((sum, group) => sum + (group.rsvpStatus === "ATTENDING" ? group.attendingCount ?? 0 : 0), 0);

  return (
    <section className="mt-6 border-t border-stone-200 pt-5" aria-label="Invitaciones dinámicas de boda">
      <div className="rounded-3xl border border-[#e9dfd1] bg-[#faf7f1] p-5 sm:p-7">
        <p className="text-xs font-semibold tracking-[0.2em] text-[#73363b] uppercase">Celebración · Invitación digital</p>
        <h3 className="mt-2 font-serif text-2xl font-medium text-[#302923]">Diseña la invitación de tu boda</h3>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-stone-600">Una página personal por familia para compartir la fecha, ceremonia y recepción, y confirmar asistencia. Cada persona obtiene además su propio QR para subir fotos a Momentia.</p>
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <SummaryCard label="Familias" value={String(groups.length)} />
          <SummaryCard label="Familias confirmadas" value={String(confirmedGroups)} />
          <SummaryCard label="Personas asistentes" value={String(attendingCount)} />
        </div>
      </div>

      {error && <p className="mt-4 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">{error}</p>}
      {notice && <p className="mt-4 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{notice}</p>}

      <form className="mt-5 rounded-3xl border border-stone-200 bg-white p-5 shadow-sm sm:p-7" onSubmit={saveSettings}>
        <div>
          <h4 className="font-semibold text-stone-900">Detalles de la invitación</h4>
          <p className="mt-1 text-sm text-stone-500">Usamos colores vino y marfil, tipografía editorial y tarjetas para cada ubicación.</p>
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <TextField label="Nombres de la pareja" value={settings.coupleNames} onChange={(value) => setField("coupleNames", value)} required maxLength={160} />
          <TextField label="Mensaje de bienvenida" value={settings.welcomeMessage} onChange={(value) => setField("welcomeMessage", value)} required maxLength={280} />
          <TextField label="Lugar de la ceremonia" value={settings.ceremonyVenue} onChange={(value) => setField("ceremonyVenue", value)} required maxLength={140} />
          <TextField label="Hora de la ceremonia" type="time" value={settings.ceremonyTime} onChange={(value) => setField("ceremonyTime", value)} required />
          <TextField label="Dirección de la ceremonia" value={settings.ceremonyAddress} onChange={(value) => setField("ceremonyAddress", value)} required maxLength={240} />
          <TextField label="Enlace de mapa (HTTPS)" type="url" value={settings.ceremonyMapsUrl ?? ""} onChange={(value) => setField("ceremonyMapsUrl", value)} placeholder="https://maps.google.com/..." />
          <TextField label="Lugar de la recepción" value={settings.receptionVenue} onChange={(value) => setField("receptionVenue", value)} required maxLength={140} />
          <TextField label="Hora de la recepción" type="time" value={settings.receptionTime} onChange={(value) => setField("receptionTime", value)} required />
          <TextField label="Dirección de la recepción" value={settings.receptionAddress} onChange={(value) => setField("receptionAddress", value)} required maxLength={240} />
          <TextField label="Enlace de mapa (HTTPS)" type="url" value={settings.receptionMapsUrl ?? ""} onChange={(value) => setField("receptionMapsUrl", value)} placeholder="https://maps.google.com/..." />
          <TextField label="Código de vestimenta (opcional)" value={settings.attire ?? ""} onChange={(value) => setField("attire", value)} maxLength={160} />
          <TextField label="Fecha límite de confirmación" type="date" value={settings.rsvpDeadline} onChange={(value) => setField("rsvpDeadline", value)} />
          <TextField label="Foto de portada HTTPS (opcional)" type="url" value={settings.heroImageUrl ?? ""} onChange={(value) => setField("heroImageUrl", value)} placeholder="https://..." />
          <TextField label="Mensaje final (opcional)" value={settings.footerNote ?? ""} onChange={(value) => setField("footerNote", value)} maxLength={500} />
        </div>
        <button className="mt-5 rounded-xl bg-[#73363b] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#58272c] disabled:opacity-60" type="submit" disabled={savingSettings}>
          {savingSettings ? "Guardando…" : "Guardar invitación"}
        </button>
      </form>

      <form className="mt-5 rounded-3xl border border-stone-200 bg-white p-5 shadow-sm sm:p-7" onSubmit={createFamilyGroup}>
        <h4 className="font-semibold text-stone-900">Agregar familia</h4>
        <p className="mt-1 text-sm leading-5 text-stone-500">Agrupa a quienes recibirán una misma invitación. Cada persona tendrá un QR individual de Momentia y la familia compartirá su página de confirmación.</p>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <TextField label="Nombre de la familia o grupo" value={familyName} onChange={setFamilyName} placeholder="Familia García" required maxLength={120} />
          <TextField label="Persona de contacto" value={contactName} onChange={setContactName} placeholder="Nombre de contacto" maxLength={80} />
          <TextField label="Correo de contacto" type="email" value={contactEmail} onChange={setContactEmail} maxLength={254} />
          <TextField label="WhatsApp de contacto (con código país)" type="tel" value={contactPhone} onChange={setContactPhone} placeholder="+52 442 000 0000" maxLength={30} />
        </div>
        <fieldset className="mt-5 space-y-3">
          <legend className="text-sm font-semibold text-stone-800">Personas invitadas</legend>
          {members.map((member, index) => (
            <div key={index} className="grid gap-3 rounded-2xl bg-stone-50 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
              <TextField label={`Nombre ${index + 1}`} value={member.displayName} onChange={(value) => changeMember(index, "displayName", value)} required maxLength={80} />
              <TextField label="Correo individual (opcional)" type="email" value={member.email} onChange={(value) => changeMember(index, "email", value)} maxLength={254} />
              <button className="rounded-xl border border-stone-300 px-3 py-2.5 text-sm text-stone-600 hover:bg-white disabled:opacity-50" type="button" aria-label={`Quitar persona ${index + 1}`} onClick={() => setMembers((current) => current.filter((_, memberIndex) => memberIndex !== index))} disabled={members.length === 1}>Quitar</button>
            </div>
          ))}
          <button className="rounded-xl border border-[#b68a70] px-3.5 py-2.5 text-sm font-semibold text-[#73363b] hover:bg-[#faf7f1] disabled:opacity-50" type="button" onClick={() => setMembers((current) => current.length < 40 ? [...current, { displayName: "", email: "" }] : current)} disabled={members.length >= 40}>+ Agregar otra persona</button>
        </fieldset>
        {!settingsSaved && <p className="mt-4 rounded-xl bg-amber-50 px-3.5 py-3 text-sm text-amber-900">Guarda los detalles de boda antes de crear enlaces familiares.</p>}
        <button className="mt-5 w-full rounded-xl bg-[#73363b] px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-[#58272c] disabled:opacity-60 sm:w-auto" type="submit" disabled={creatingGroup || !settingsSaved}>
          {creatingGroup ? "Creando QRs…" : "Crear invitación familiar y QRs"}
        </button>
      </form>

      {newGroup && <div className="mt-5 rounded-3xl border border-[#dfc9b6] bg-[#faf5ed] p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><p className="text-xs font-semibold tracking-[0.18em] text-[#73363b] uppercase">Enlaces creados</p><h4 className="mt-1 font-serif text-2xl text-[#302923]">{newGroup.group.familyName}</h4></div>
          <button className="rounded-xl border border-[#bca9a0] px-3 py-2 text-sm font-medium text-[#73363b] hover:bg-white/60" type="button" onClick={() => setNewGroup(null)}>Cerrar</button>
        </div>
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          <QrCard id={`family-${newGroup.group.id}`} title="Invitación y confirmación familiar" url={newGroup.invitationUrl} fileName={`invitacion-${newGroup.group.familyName}`} />
          {newGroup.photoInvitations.map((invite) => <QrCard key={invite.guestId} id={`photo-${invite.guestId}`} title={`Momentia · ${invite.displayName}`} url={invite.url} fileName={`momentia-${invite.displayName}`} />)}
        </div>
        {newGroup.group.contactPhone && <a className="mt-4 inline-flex rounded-xl bg-[#176b4d] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#11543c]" href={whatsAppShareUrl(newGroup.group.contactPhone, newGroup.invitationUrl, newGroup.group.familyName, settings.coupleNames)} target="_blank" rel="noreferrer">Preparar invitación en WhatsApp</a>}
        {newGroup.group.contactEmail && <a className="ml-0 mt-3 inline-flex rounded-xl border border-[#bca9a0] px-4 py-3 text-sm font-semibold text-[#73363b] transition hover:bg-white sm:ml-2" href={emailShareUrl(newGroup.group.contactEmail, newGroup.invitationUrl, newGroup.group.familyName, settings.coupleNames)}>Preparar correo</a>}
      </div>}

      <div className="mt-7">
        <div className="flex items-end justify-between gap-3">
          <div><h4 className="font-semibold text-stone-900">Familias invitadas</h4><p className="mt-1 text-sm text-stone-500">La lista y el RSVP se actualizan cuando cada familia responde.</p></div>
          <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-700">{groups.length}</span>
        </div>
        {groups.length === 0 ? <p className="mt-4 rounded-2xl border border-dashed border-stone-300 px-4 py-8 text-center text-sm text-stone-500">Aún no agregas familias para este evento.</p> : <ul className="mt-4 space-y-3">
          {groups.map((group) => <li key={group.id} className="rounded-3xl border border-stone-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2"><h5 className="font-semibold text-stone-900">{group.familyName}</h5><RsvpPill status={group.rsvpStatus} revoked={Boolean(group.revokedAt)} /></div>
                <p className="mt-1 text-sm text-stone-600">{group.guests.length} {group.guests.length === 1 ? "persona invitada" : "personas invitadas"}{group.rsvpStatus === "ATTENDING" ? ` · ${group.attendingCount ?? 0} asistirán` : ""}</p>
                {(group.contactName || group.contactPhone || group.contactEmail) && <p className="mt-1 break-words text-xs text-stone-500">{[group.contactName, group.contactPhone, group.contactEmail].filter(Boolean).join(" · ")}</p>}
                <ul className="mt-3 flex flex-wrap gap-1.5">{group.guests.map((guest) => <li key={guest.id} className="rounded-full bg-stone-100 px-2.5 py-1 text-xs text-stone-700">{guest.displayName}{guest.guestAccount ? " · cuenta activa" : ""}</li>)}</ul>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <button className="rounded-xl border border-stone-300 px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50" type="button" onClick={() => void rotateFamilyInvitation(group)}>{group.revokedAt ? "Reactivar página" : "Renovar enlace familiar"}</button>
                {!group.revokedAt && <button className="rounded-xl border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50" type="button" onClick={() => void revokeFamily(group)}>Revocar página</button>}
              </div>
            </div>
            {rotatedFamilyUrl?.groupId === group.id && <div className="mt-4 max-w-xl"><QrCard id={`family-rotated-${group.id}`} title="Nueva página familiar" url={rotatedFamilyUrl.url} fileName={`invitacion-${group.familyName}`} /></div>}
            {rotatedFamilyUrl?.groupId === group.id && group.contactPhone && <a className="mt-3 inline-flex rounded-xl bg-[#176b4d] px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#11543c]" href={whatsAppShareUrl(group.contactPhone, rotatedFamilyUrl.url, group.familyName, settings.coupleNames)} target="_blank" rel="noreferrer">Preparar mensaje de WhatsApp</a>}
            {rotatedFamilyUrl?.groupId === group.id && group.contactEmail && <a className="ml-2 mt-3 inline-flex rounded-xl border border-[#bca9a0] px-3.5 py-2.5 text-xs font-semibold text-[#73363b] transition hover:bg-stone-50" href={emailShareUrl(group.contactEmail, rotatedFamilyUrl.url, group.familyName, settings.coupleNames)}>Preparar correo</a>}
            <div className="mt-4 grid gap-2 border-t border-stone-100 pt-4 sm:grid-cols-2">
              {group.guests.map((guest) => <div key={guest.id} className="flex min-w-0 flex-col gap-2 rounded-2xl bg-stone-50 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0"><p className="truncate text-sm font-medium text-stone-800">{guest.displayName}</p><p className="text-xs text-stone-500">{guest.guestAccount ? "Puede volver con su cuenta" : guest.inviteLinks.length ? "QR personal creado" : "Sin QR personal"}</p></div>
                <button className="shrink-0 rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs font-semibold text-stone-700 hover:border-[#b68a70] hover:text-[#73363b]" type="button" onClick={() => void rotatePhotoLink(group, guest.id)}>{guest.inviteLinks.length ? "Renovar QR Momentia" : "Crear QR Momentia"}</button>
                {rotatedPhotoUrl?.guestId === guest.id && <div className="sm:col-span-2"><QrCard id={`photo-rotated-${guest.id}`} title={`QR Momentia · ${guest.displayName}`} url={rotatedPhotoUrl.url} fileName={`momentia-${guest.displayName}`} /></div>}
              </div>)}
            </div>
          </li>)}
        </ul>}
      </div>
    </section>
  );
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return <div className="rounded-2xl border border-[#ebdfd1] bg-white/75 px-4 py-3"><p className="text-xs text-stone-500">{label}</p><p className="mt-1 text-xl font-semibold text-[#73363b]">{value}</p></div>;
}

function TextField({
  label, value, onChange, type = "text", required = false, maxLength, placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  required?: boolean;
  maxLength?: number;
  placeholder?: string;
}) {
  return <label className="block text-sm font-medium text-stone-700">{label}<input className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3.5 py-3 text-base outline-none transition focus:border-[#8e5554] focus:ring-2 focus:ring-[#f2e9df]" type={type} value={value} onChange={(event) => onChange(event.target.value)} required={required} maxLength={maxLength} placeholder={placeholder} /></label>;
}

function QrCard({ id, title, url, fileName }: { id: string; title: string; url: string; fileName: string }) {
  const [message, setMessage] = useState("");
  async function copy() {
    try { await navigator.clipboard.writeText(url); setMessage("Enlace copiado."); }
    catch { setMessage("Selecciona y copia el enlace."); }
  }
  return <div className="flex min-w-0 gap-3 rounded-2xl border border-[#e7d9ca] bg-white p-3">
    <div className="shrink-0 rounded-xl bg-white p-1"><QRCodeSVG id={id} value={url} size={104} level="Q" marginSize={3} title={title} /></div>
    <div className="min-w-0 self-center"><p className="text-sm font-semibold text-stone-900">{title}</p><code className="mt-1 block break-all text-[10px] leading-4 text-stone-500">{url}</code><div className="mt-2 flex flex-wrap gap-2"><button className="rounded-lg bg-[#73363b] px-2.5 py-2 text-xs font-semibold text-white hover:bg-[#58272c]" type="button" onClick={() => downloadQr(id, fileName)}>Descargar QR</button><button className="rounded-lg border border-stone-300 px-2.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50" type="button" onClick={() => void copy()}>Copiar enlace</button></div>{message && <p className="mt-1 text-xs text-emerald-700" role="status">{message}</p>}</div>
  </div>;
}

function RsvpPill({ status, revoked }: { status: FamilyGroup["rsvpStatus"]; revoked: boolean }) {
  const label = revoked ? "Página revocada" : status === "ATTENDING" ? "Confirmada" : status === "DECLINED" ? "No asistirán" : "Pendiente";
  const color = revoked || status === "DECLINED" ? "bg-stone-100 text-stone-600" : status === "ATTENDING" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800";
  return <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${color}`}>{label}</span>;
}

export function PublicWeddingInvitation({ token }: { token: string }) {
  const [invitation, setInvitation] = useState<PublicInvitation | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [rsvpStatus, setRsvpStatus] = useState<"ATTENDING" | "DECLINED">("ATTENDING");
  const [attendingCount, setAttendingCount] = useState(1);
  const [note, setNote] = useState("");

  useEffect(() => {
    let current = true;
    void request<{ invitation: PublicInvitation }>(`/api/wedding-invitations/${encodeURIComponent(token)}`).then(({ invitation: result }) => {
      if (!current) return;
      setInvitation(result);
      setRsvpStatus(result.rsvpStatus === "DECLINED" ? "DECLINED" : "ATTENDING");
      setAttendingCount(Math.max(1, result.attendingCount ?? 1));
    }).catch((caught: unknown) => {
      if (current) setError(messageFor(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [token]);

  async function submitRsvp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    setMessage("");
    try {
      const result = await request<{ status: "ATTENDING" | "DECLINED"; attendingCount: number }>(`/api/wedding-invitations/${encodeURIComponent(token)}/rsvp`, {
        method: "POST",
        body: JSON.stringify({ status: rsvpStatus, attendingCount: rsvpStatus === "ATTENDING" ? attendingCount : 0, note }),
      });
      setInvitation((current) => current ? { ...current, rsvpStatus: result.status, attendingCount: result.attendingCount } : current);
      setMessage(result.status === "ATTENDING" ? "¡Gracias! Recibimos su confirmación." : "Gracias por avisarnos. Sentiremos que no puedan acompañarnos.");
    } catch (caught) {
      setError(messageFor(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <main className="flex min-h-screen items-center justify-center bg-[#eee6da] px-5 text-sm text-[#73363b]">Preparando tu invitación…</main>;
  if (!invitation) return <main className="flex min-h-screen items-center justify-center bg-[#eee6da] px-5"><div className="max-w-md rounded-3xl border border-[#dac9b8] bg-[#faf5ed] p-7 text-center"><p className="font-serif text-2xl text-[#73363b]">Invitación no disponible</p><p className="mt-3 text-sm text-stone-600">{error || messageFor("WEDDING_INVITATION_NOT_FOUND")}</p></div></main>;

  const { settings, event: weddingEvent } = invitation;
  const deadlinePassed = settings.rsvpDeadline && settings.rsvpDeadline.slice(0, 10) < new Date().toISOString().slice(0, 10);
  return (
    <main className="min-h-screen bg-[#eee6da] px-3 py-5 text-[#302923] sm:px-6 sm:py-10">
      <article className="mx-auto max-w-[850px] overflow-hidden border border-[#c8b6a9] bg-[#faf5ed] shadow-[0_12px_55px_-20px_rgba(48,41,35,0.35)]">
        <div className="m-2 border border-double border-[#8c5551] sm:m-4">
          {settings.heroImageUrl ? <img src={settings.heroImageUrl} alt="" className="h-56 w-full object-cover sm:h-80" /> : <div className="relative flex h-32 items-center justify-center overflow-hidden bg-[radial-gradient(ellipse_at_center,_#fffaf1_0%,_#f1e7d9_65%,_#e6d6c5_100%)] sm:h-44"><span className="font-serif text-5xl text-[#925d55]/30" aria-hidden="true">✦</span><span className="absolute bottom-4 font-serif text-xs tracking-[0.28em] text-[#73363b] uppercase">Una celebración para recordar</span></div>}
          <div className="px-4 pb-8 pt-7 text-center sm:px-12 sm:pb-12 sm:pt-10">
            <p className="text-[11px] font-semibold tracking-[0.34em] text-[#73363b] uppercase">Nos casamos</p>
            <p className="mt-2 text-xs tracking-[0.2em] text-stone-600 uppercase">{formattedDate(weddingEvent.eventDate)}</p>
            <h1 className="mt-5 font-serif text-4xl font-normal italic leading-tight text-[#73363b] sm:text-6xl">{settings.coupleNames}</h1>
            <div className="mx-auto mt-5 flex max-w-sm items-center gap-3 text-[#9b6f5e]" aria-hidden="true"><span className="h-px flex-1 bg-[#c8b6a9]"/><span className="font-serif text-2xl">&</span><span className="h-px flex-1 bg-[#c8b6a9]"/></div>
            <p className="mx-auto mt-5 max-w-xl text-base leading-7 text-stone-700 sm:text-lg">{settings.welcomeMessage}</p>
            <div className="mx-auto mt-7 max-w-xl rounded-2xl border border-[#dccabc] bg-white/65 px-4 py-4 sm:px-6">
              <p className="text-xs font-semibold tracking-[0.18em] text-[#73363b] uppercase">Con cariño invitamos a</p>
              <p className="mt-2 font-serif text-2xl italic text-[#73363b]">{invitation.familyName}</p>
              <ul className="mt-2 flex flex-wrap justify-center gap-x-2 text-sm text-stone-700">{invitation.guests.map((guest, index) => <li key={`${guest}-${index}`}>{guest}{index < invitation.guests.length - 1 ? " ·" : ""}</li>)}</ul>
            </div>

            <div className="mx-auto my-8 h-px max-w-lg bg-[#c8b6a9]" />
            <div className="grid gap-4 text-left sm:grid-cols-2">
              <EventDetail title="Ceremonia" venue={settings.ceremonyVenue} address={settings.ceremonyAddress} time={settings.ceremonyTime} mapsUrl={settings.ceremonyMapsUrl} icon="⌖" />
              <EventDetail title="Recepción" venue={settings.receptionVenue} address={settings.receptionAddress} time={settings.receptionTime} mapsUrl={settings.receptionMapsUrl} icon="✧" />
            </div>
            {settings.attire && <p className="mt-6 text-sm text-stone-600"><span className="font-semibold text-[#73363b]">Vestimenta:</span> {settings.attire}</p>}

            <section id="confirmar" className="mx-auto mt-10 max-w-xl border-t border-[#c8b6a9] pt-8 text-left">
              <div className="text-center"><p className="text-xs font-semibold tracking-[0.2em] text-[#73363b] uppercase">Nos encantará verte</p><h2 className="mt-2 font-serif text-3xl text-[#302923]">Confirma tu asistencia</h2><p className="mt-2 text-sm leading-6 text-stone-600">Una respuesta por familia, para que podamos preparar todo con cariño.</p>{settings.rsvpDeadline && <p className="mt-1 text-xs text-stone-500">Por favor responde antes del {formattedDate(settings.rsvpDeadline)}.</p>}</div>
              {deadlinePassed ? <p className="mt-5 rounded-xl bg-stone-100 px-4 py-3 text-center text-sm text-stone-600">El periodo para responder ya cerró. Gracias por visitar su invitación.</p> : <form className="mt-5 space-y-4" onSubmit={submitRsvp}>
                <label className="block text-sm font-medium text-stone-700">¿Podrán acompañarnos?<select className="mt-1.5 w-full rounded-xl border border-[#c8b6a9] bg-white px-3.5 py-3 text-base focus:border-[#73363b] focus:outline-none" value={rsvpStatus} onChange={(event) => setRsvpStatus(event.target.value as "ATTENDING" | "DECLINED")}><option value="ATTENDING">Sí, ahí estaremos</option><option value="DECLINED">Lo sentimos, no podremos asistir</option></select></label>
                {rsvpStatus === "ATTENDING" && <label className="block text-sm font-medium text-stone-700">Número de personas que asistirán<select className="mt-1.5 w-full rounded-xl border border-[#c8b6a9] bg-white px-3.5 py-3 text-base focus:border-[#73363b] focus:outline-none" value={attendingCount} onChange={(event) => setAttendingCount(Number(event.target.value))}>{Array.from({ length: invitation.guests.length }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count} {count === 1 ? "persona" : "personas"}</option>)}</select></label>}
                <label className="block text-sm font-medium text-stone-700">Mensaje para la pareja (opcional)<textarea className="mt-1.5 w-full resize-y rounded-xl border border-[#c8b6a9] bg-white px-3.5 py-3 text-base focus:border-[#73363b] focus:outline-none" rows={3} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} /></label>
                {error && <p className="rounded-xl bg-rose-50 px-3.5 py-3 text-sm text-rose-800" role="alert">{error}</p>}
                {message && <p className="rounded-xl bg-emerald-50 px-3.5 py-3 text-sm text-emerald-800" role="status">{message}</p>}
                <button className="w-full rounded-xl bg-[#73363b] px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-[#58272c] disabled:opacity-60" type="submit" disabled={submitting}>{submitting ? "Guardando respuesta…" : "Confirmar respuesta"}</button>
              </form>}
              <p className="mt-4 text-center text-xs leading-5 text-stone-500">Tu QR personal de Momentia te permitirá entrar al álbum y compartir tus fotos durante el evento.</p>
            </section>
            <footer className="mt-9 border-t border-[#c8b6a9] pt-6"><p className="font-serif text-2xl italic text-[#73363b]">¡Te esperamos!</p>{settings.footerNote && <p className="mt-2 text-sm text-stone-600">{settings.footerNote}</p>}<p className="mt-4 text-[10px] font-semibold tracking-[0.26em] text-[#8c5551] uppercase">Una invitación de Momentia</p></footer>
          </div>
        </div>
      </article>
    </main>
  );
}

function EventDetail({ title, venue, address, time, mapsUrl, icon }: { title: string; venue: string; address: string; time: string; mapsUrl: string | null; icon: string }) {
  return <div className="rounded-2xl border border-[#d6c4b5] px-4 py-5 text-center"><span className="text-2xl text-[#73363b]" aria-hidden="true">{icon}</span><p className="mt-2 text-xs font-semibold tracking-[0.18em] text-[#73363b] uppercase">{title}</p><h3 className="mt-2 font-serif text-xl font-semibold text-[#302923]">{venue}</h3><p className="mt-2 whitespace-pre-line text-sm leading-6 text-stone-600">{address}</p><p className="mt-3 font-serif text-2xl font-bold text-[#73363b]">{time}</p>{mapsUrl && <a className="mt-4 inline-flex rounded-lg border border-[#73363b] px-4 py-2.5 text-sm font-semibold text-[#73363b] transition hover:bg-[#73363b] hover:text-white" href={mapsUrl} target="_blank" rel="noreferrer">Ver ubicación</a>}</div>;
}
