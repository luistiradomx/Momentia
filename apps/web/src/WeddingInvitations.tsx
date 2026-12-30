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
  linkStored: boolean;
  guests: Array<{
    id: string;
    displayName: string;
    email: string | null;
    revokedAt: string | null;
  }>;
};
type NewGroupResult = {
  group: Pick<FamilyGroup, "id" | "familyName" | "contactName" | "contactEmail" | "contactPhone"> & { guests: Array<{ id: string; displayName: string; email: string | null }> };
  invitationUrl: string;
};
type GuestEditorRow = { id?: string; displayName: string; email: string; active: boolean };
type FamilyEditorDraft = {
  familyName: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  guests: GuestEditorRow[];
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
    INVALID_GUEST_LIST: "La lista de personas cambió. Recarga la página y vuelve a guardar.",
    INVITATION_GROUP_NOT_FOUND: "No encontramos esa familia.",
    GUEST_NOT_FOUND: "No encontramos a esa persona.",
    TOO_MANY_ATTEMPTS: "Hubo muchos intentos. Espera un momento y vuelve a probar.",
    RSVP_CLOSED: "El periodo para confirmar asistencia ya terminó.",
    ATTENDING_COUNT_EXCEEDS_INVITED: "La cantidad de asistentes no puede superar las personas invitadas.",
    WEDDING_INVITATION_NOT_FOUND: "Esta invitación ya no está disponible.",
    WEDDING_SETTINGS_REQUIRED: "Guarda primero los datos de la invitación de boda.",
    INVITATION_LINK_RECOVERY_REQUIRED: "Este QR se creó antes del guardado seguro. Puedes recuperar el mismo si tienes su enlace o renovarlo para guardar uno nuevo.",
    INVITATION_LINK_RECOVERY_INVALID: "Ese enlace no corresponde a la página activa de esta familia.",
    GALLERY_LINK_RECOVERY_NOT_CONFIGURED: "No se puede guardar ni recuperar el QR porque falta GALLERY_TOKEN_ENCRYPTION_KEY en la API. Configúrala, mantenla estable y reinicia la API.",
    INVITATION_LINK_KEY_MISMATCH: "No se pudo leer el QR guardado. Restaura la clave GALLERY_TOKEN_ENCRYPTION_KEY usada antes; si ya no la tienes, renueva la invitación para crear un QR nuevo.",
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
  const [qrRecoveryReady, setQrRecoveryReady] = useState<boolean | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newGroup, setNewGroup] = useState<NewGroupResult | null>(null);
  const [rotatedFamilyUrl, setRotatedFamilyUrl] = useState<{ groupId: string; url: string } | null>(null);
  const [familyRecoveryId, setFamilyRecoveryId] = useState<string | null>(null);
  const [familyRecoveryUrl, setFamilyRecoveryUrl] = useState("");
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<FamilyEditorDraft | null>(null);
  const [savingGroupId, setSavingGroupId] = useState<string | null>(null);
  const [familyName, setFamilyName] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [members, setMembers] = useState([{ displayName: "", email: "" }]);
  const base = `/api/events/${encodeURIComponent(eventId)}/wedding-invitation`;

  async function loadGroups() {
    const result = await request<{ groups: FamilyGroup[]; qrRecoveryReady: boolean }>(`${base}/groups`);
    setGroups(result.groups);
    setQrRecoveryReady(result.qrRecoveryReady);
  }

  useEffect(() => {
    let current = true;
    void Promise.all([
      request<{ settings: (WeddingSettings & { rsvpDeadline: string | null }) | null }>(`${base}/settings`),
      request<{ groups: FamilyGroup[]; qrRecoveryReady: boolean }>(`${base}/groups`),
    ]).then(([settingsResult, groupsResult]) => {
      if (!current) return;
      setSettings(settingsResult.settings ? {
        ...settingsResult.settings,
        rsvpDeadline: settingsResult.settings.rsvpDeadline?.slice(0, 10) ?? "",
      } : emptySettings(eventName));
      setSettingsSaved(Boolean(settingsResult.settings));
      setGroups(groupsResult.groups);
      setQrRecoveryReady(groupsResult.qrRecoveryReady);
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
          heroImageUrl: null,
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
      setNotice("Familia agregada. Comparte su invitación de boda; el QR del álbum del evento se administra por separado.");
    } catch (caught) {
      setError(messageFor(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    } finally {
      setCreatingGroup(false);
    }
  }

  async function rotateFamilyInvitation(group: FamilyGroup) {
    setError(null);
    setNotice(null);
    const confirmation = group.revokedAt
      ? `Reactivaremos la invitación de ${group.familyName} con un QR nuevo. ¿Continuar?`
      : `El QR actual de ${group.familyName} dejará de funcionar y generaremos otro. ¿Continuar?`;
    if (!window.confirm(confirmation)) return;
    try {
      const result = await request<{ invitationUrl: string }>(`${base}/groups/${encodeURIComponent(group.id)}/rotate`, { method: "POST" });
      setRotatedFamilyUrl({ groupId: group.id, url: result.invitationUrl });
      setFamilyRecoveryId(null);
      setFamilyRecoveryUrl("");
      await loadGroups();
      setNotice(group.revokedAt
        ? `La invitación de ${group.familyName} está activa otra vez. Descarga o comparte el QR nuevo.`
        : `Se renovó el QR de ${group.familyName}. El anterior dejó de funcionar.`);
    } catch (caught) {
      setError(messageFor(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    }
  }

  async function shareFamilyInvitation(group: FamilyGroup) {
    setError(null);
    try {
      const result = await request<{ invitationUrl: string }>(`${base}/groups/${encodeURIComponent(group.id)}/link`);
      setRotatedFamilyUrl({ groupId: group.id, url: result.invitationUrl });
      setFamilyRecoveryId(null);
      setNotice(`Se mostró el QR vigente de ${group.familyName}. Puedes descargarlo o compartirlo; no se renovó.`);
    } catch (caught) {
      if (caught instanceof Error && caught.message === "INVITATION_LINK_RECOVERY_REQUIRED") {
        setFamilyRecoveryId(group.id);
        setNotice(messageFor(caught.message));
      } else {
        setError(messageFor(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
      }
    }
  }

  async function recoverFamilyInvitation(event: FormEvent<HTMLFormElement>, group: FamilyGroup) {
    event.preventDefault();
    setError(null);
    try {
      const result = await request<{ invitationUrl: string }>(`${base}/groups/${encodeURIComponent(group.id)}/link`, {
        method: "PUT",
        body: JSON.stringify({ url: familyRecoveryUrl }),
      });
      setRotatedFamilyUrl({ groupId: group.id, url: result.invitationUrl });
      setFamilyRecoveryUrl("");
      setFamilyRecoveryId(null);
      setNotice(`Se recuperó la invitación de ${group.familyName}; el enlace no cambió.`);
    } catch (caught) {
      setError(messageFor(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    }
  }

  async function revokeFamily(group: FamilyGroup) {
    if (!window.confirm(`La invitación de boda de ${group.familyName} dejará de abrirse. ¿La revocamos?`)) return;
    try {
      await request<void>(`${base}/groups/${encodeURIComponent(group.id)}`, { method: "DELETE" });
      setRotatedFamilyUrl(null);
      setFamilyRecoveryId(null);
      await loadGroups();
    } catch (caught) {
      setError(messageFor(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    }
  }

  function startEditingGroup(group: FamilyGroup) {
    setEditingGroupId(group.id);
    setEditDraft({
      familyName: group.familyName,
      contactName: group.contactName ?? "",
      contactEmail: group.contactEmail ?? "",
      contactPhone: group.contactPhone ?? "",
      guests: group.guests.map((guest) => ({
        id: guest.id,
        displayName: guest.displayName,
        email: guest.email ?? "",
        active: !guest.revokedAt,
      })),
    });
    setError(null);
    setNotice(null);
  }

  function toggleEditingGroup(group: FamilyGroup) {
    if (editingGroupId === group.id) {
      setEditingGroupId(null);
      setEditDraft(null);
      return;
    }
    startEditingGroup(group);
  }

  function changeEditField(key: keyof Omit<FamilyEditorDraft, "guests">, value: string) {
    setEditDraft((current) => current ? { ...current, [key]: value } : current);
  }

  function changeEditGuest(index: number, key: "displayName" | "email", value: string) {
    setEditDraft((current) => current ? {
      ...current,
      guests: current.guests.map((guest, guestIndex) => guestIndex === index ? { ...guest, [key]: value } : guest),
    } : current);
  }

  function setEditGuestActive(index: number, active: boolean) {
    setEditDraft((current) => current ? {
      ...current,
      guests: current.guests.map((guest, guestIndex) => guestIndex === index ? { ...guest, active } : guest),
    } : current);
  }

  async function saveFamilyGroup(event: FormEvent<HTMLFormElement>, groupId: string) {
    event.preventDefault();
    if (!editDraft) return;
    const activeCount = editDraft.guests.filter((guest) => guest.active).length;
    const removesPeople = editDraft.guests.some((guest) => guest.id && !guest.active && groups.find((group) => group.id === groupId)?.guests.some((original) => original.id === guest.id && !original.revokedAt));
    if (removesPeople && !window.confirm("Las personas que quites ya no aparecerán en la invitación ni podrán confirmar asistencia. ¿Guardar estos cambios?")) return;
    if (activeCount < 1 || activeCount > 40) {
      setError("La familia debe tener entre 1 y 40 personas activas.");
      return;
    }
    setSavingGroupId(groupId);
    setError(null);
    setNotice(null);
    try {
      await request<{ updated: true }>(`${base}/groups/${encodeURIComponent(groupId)}`, {
        method: "PUT",
        body: JSON.stringify({
          familyName: editDraft.familyName,
          contactName: editDraft.contactName || null,
          contactEmail: editDraft.contactEmail || null,
          contactPhone: editDraft.contactPhone || null,
          guests: editDraft.guests.filter((guest) => guest.id || guest.active).map((guest) => ({
            ...(guest.id ? { id: guest.id } : {}),
            displayName: guest.displayName,
            ...(guest.email.trim() ? { email: guest.email.trim() } : {}),
            active: guest.active,
          })),
        }),
      });
      setEditingGroupId(null);
      setEditDraft(null);
      await loadGroups();
      setNotice(`Familia actualizada. Quedaron ${activeCount} ${activeCount === 1 ? "persona invitada" : "personas invitadas"}.`);
    } catch (caught) {
      setError(messageFor(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    } finally {
      setSavingGroupId(null);
    }
  }

  function changeMember(index: number, key: "displayName" | "email", value: string) {
    setMembers((current) => current.map((member, memberIndex) => memberIndex === index ? { ...member, [key]: value } : member));
  }

  if (initialLoading) return <p className="py-5 text-sm text-stone-500" role="status">Preparando invitaciones…</p>;

  const confirmedGroups = groups.filter((group) => group.rsvpStatus === "ATTENDING").length;

  return (
    <section className="mt-6 border-t border-stone-200 pt-5" aria-label="Invitaciones dinámicas de boda">
      <div className="rounded-3xl border border-[#e9dfd1] bg-[#faf7f1] p-5 sm:p-7">
        <p className="text-xs font-semibold tracking-[0.2em] text-[#73363b] uppercase">Celebración · Invitación digital</p>
        <h3 className="mt-2 font-serif text-2xl font-medium text-[#302923]">Diseña la invitación de tu boda</h3>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-stone-600">Una página personal por familia para compartir la fecha, ceremonia y recepción, y confirmar asistencia. El álbum de fotos tiene un QR único para todo el evento.</p>
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <SummaryCard label="Familias" value={String(groups.length)} />
          <SummaryCard label="Familias confirmadas" value={String(confirmedGroups)} />
        </div>
      </div>

      {error && <p className="mt-4 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">{error}</p>}
      {notice && <p className="mt-4 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{notice}</p>}
      {qrRecoveryReady === false && <p className="qr-key-warning mt-4" role="alert"><strong>Falta configurar el respaldo de QR.</strong> La API necesita `GALLERY_TOKEN_ENCRYPTION_KEY` para guardar, renovar y volver a mostrar invitaciones. Configúrala en el entorno de la API, mantenla estable y reinicia el servidor.</p>}

      <form className="mt-5 rounded-3xl border border-stone-200 bg-white p-5 shadow-sm sm:p-7" onSubmit={saveSettings}>
        <div>
          <h4 className="font-semibold text-stone-900">Detalles de la invitación</h4>
          <p className="mt-1 text-sm text-stone-500">Usamos colores vino y marfil, tipografía editorial y tarjetas para cada ubicación.</p>
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <TextField label="Nombres de la pareja" value={settings.coupleNames} onChange={(value) => setField("coupleNames", value)} required maxLength={160} />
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
          <TextField label="Mensaje final (opcional)" value={settings.footerNote ?? ""} onChange={(value) => setField("footerNote", value)} maxLength={500} />
        </div>
        <button className="mt-5 rounded-xl bg-[#73363b] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#58272c] disabled:opacity-60" type="submit" disabled={savingSettings}>
          {savingSettings ? "Guardando…" : "Guardar invitación"}
        </button>
      </form>

      <form className="mt-5 rounded-3xl border border-stone-200 bg-white p-5 shadow-sm sm:p-7" onSubmit={createFamilyGroup}>
        <h4 className="font-semibold text-stone-900">Agregar familia</h4>
        <p className="mt-1 text-sm leading-5 text-stone-500">Agrupa a quienes recibirán una misma invitación. La familia comparte su página de confirmación; el acceso a las fotos usa un QR único para todo el evento.</p>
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
          {creatingGroup ? "Creando invitación…" : "Crear invitación familiar"}
        </button>
      </form>

      {newGroup && <div className="mt-5 rounded-3xl border border-[#dfc9b6] bg-[#faf5ed] p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><p className="text-xs font-semibold tracking-[0.18em] text-[#73363b] uppercase">Invitación familiar lista</p><h4 className="mt-1 font-serif text-2xl text-[#302923]">{newGroup.group.familyName}</h4></div>
          <button className="rounded-xl border border-[#bca9a0] px-3 py-2 text-sm font-medium text-[#73363b] hover:bg-white/60" type="button" onClick={() => setNewGroup(null)}>Cerrar</button>
        </div>
        <div className="mt-5 max-w-xl">
          <QrCard id={`family-${newGroup.group.id}`} title="Invitación y confirmación familiar" url={newGroup.invitationUrl} fileName={`invitacion-${newGroup.group.familyName}`} />
        </div>
        <a className="mt-4 inline-flex rounded-xl bg-[#176b4d] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#11543c]" href={whatsAppShareUrl(newGroup.group.contactPhone ?? "", newGroup.invitationUrl, newGroup.group.familyName, settings.coupleNames)} target="_blank" rel="noreferrer">Preparar invitación en WhatsApp</a>
        {newGroup.group.contactEmail && <a className="ml-0 mt-3 inline-flex rounded-xl border border-[#bca9a0] px-4 py-3 text-sm font-semibold text-[#73363b] transition hover:bg-white sm:ml-2" href={emailShareUrl(newGroup.group.contactEmail, newGroup.invitationUrl, newGroup.group.familyName, settings.coupleNames)}>Preparar correo</a>}
      </div>}

      <div className="mt-7">
        <div className="flex items-end justify-between gap-3">
          <div><h4 className="font-semibold text-stone-900">Familias invitadas</h4><p className="mt-1 text-sm text-stone-500">La lista y el RSVP se actualizan cuando cada familia responde.</p></div>
          <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-700">{groups.length}</span>
        </div>
        {groups.length === 0 ? <p className="mt-4 rounded-2xl border border-dashed border-stone-300 px-4 py-8 text-center text-sm text-stone-500">Aún no agregas familias para este evento.</p> : <ul className="wedding-family-list mt-4">
          {groups.map((group) => <li key={group.id} className="wedding-family-card rounded-3xl border border-stone-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="wedding-family-layout">
              <div className="wedding-family-main min-w-0">
                <div className="flex flex-wrap items-center gap-2"><h5 className="font-semibold text-stone-900">{group.familyName}</h5><RsvpPill status={group.rsvpStatus} revoked={Boolean(group.revokedAt)} /><FamilyQrState saved={group.linkStored} revoked={Boolean(group.revokedAt)} /></div>
                <p className="mt-1 text-sm text-stone-600">{group.guests.filter((guest) => !guest.revokedAt).length} {group.guests.filter((guest) => !guest.revokedAt).length === 1 ? "persona invitada" : "personas invitadas"}{group.rsvpStatus === "ATTENDING" ? ` · ${group.attendingCount ?? 0} asistirán` : ""}</p>
                {(group.contactName || group.contactPhone || group.contactEmail) && <p className="mt-1 break-words text-xs text-stone-500">{[group.contactName, group.contactPhone, group.contactEmail].filter(Boolean).join(" · ")}</p>}
                <ul className="mt-3 flex flex-wrap gap-1.5">{group.guests.filter((guest) => !guest.revokedAt).map((guest) => <li key={guest.id} className="rounded-full bg-stone-100 px-2.5 py-1 text-xs text-stone-700">{guest.displayName}</li>)}</ul>
              </div>
              <div className="wedding-family-actions">
                <button className="rounded-xl border border-[#b68a70] px-3 py-2 text-xs font-semibold text-[#73363b] hover:bg-[#faf7f1]" type="button" onClick={() => toggleEditingGroup(group)}>{editingGroupId === group.id ? "Cerrar edición" : "Editar familia"}</button>
                {!group.revokedAt && <button className="rounded-xl border border-[#176b4d] px-3 py-2 text-xs font-semibold text-[#176b4d] hover:bg-emerald-50" type="button" onClick={() => void shareFamilyInvitation(group)}>{group.linkStored ? "Ver QR guardado" : "Recuperar QR"}</button>}
                <button className="rounded-xl border border-stone-300 px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50" type="button" onClick={() => void rotateFamilyInvitation(group)}>{group.revokedAt ? "Reactivar con QR nuevo" : "Renovar QR"}</button>
                {!group.revokedAt && <button className="rounded-xl border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50" type="button" onClick={() => void revokeFamily(group)}>Revocar página</button>}
              </div>
            </div>
            {familyRecoveryId === group.id && <form className="family-recovery-form mt-4" onSubmit={(event) => void recoverFamilyInvitation(event, group)}>
              <p>Si aún tienes el enlace anterior, pégalo para conservar exactamente el mismo QR. Si no, renueva la invitación: se creará un QR nuevo y el anterior dejará de funcionar.</p>
              <label className="sr-only" htmlFor={`recover-family-link-${group.id}`}>Enlace familiar que ya compartiste</label>
              <input id={`recover-family-link-${group.id}`} className="min-w-0 flex-1 rounded-xl border border-stone-300 px-3 py-3 text-sm" type="url" required value={familyRecoveryUrl} onChange={(event) => setFamilyRecoveryUrl(event.target.value)} placeholder="Pega el enlace original de esta familia" />
              <button className="rounded-xl border border-stone-400 bg-white px-4 py-3 text-sm font-semibold text-[#a83349] hover:bg-[#fff0ee]" type="submit">Guardar este QR</button>
              <button className="family-renew-fallback rounded-xl bg-[#c74257] px-4 py-3 text-sm font-semibold text-white hover:bg-[#a83349]" type="button" onClick={() => void rotateFamilyInvitation(group)}>Crear QR nuevo</button>
            </form>}
            {editingGroupId === group.id && editDraft && <form className="mt-4 rounded-2xl border border-[#eadfd3] bg-[#faf7f1] p-4 sm:p-5" onSubmit={(event) => void saveFamilyGroup(event, group.id)}>
              <div>
                <h6 className="font-semibold text-stone-900">Editar familia e invitados</h6>
                <p className="mt-1 text-sm text-stone-600">Actualiza los datos o ajusta cuántas personas están invitadas. Esta lista solo se usa para la invitación y el RSVP de boda.</p>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <TextField label="Nombre de la familia o grupo" value={editDraft.familyName} onChange={(value) => changeEditField("familyName", value)} required maxLength={120} />
                <TextField label="Persona de contacto" value={editDraft.contactName} onChange={(value) => changeEditField("contactName", value)} maxLength={80} />
                <TextField label="Correo de contacto" type="email" value={editDraft.contactEmail} onChange={(value) => changeEditField("contactEmail", value)} maxLength={254} />
                <TextField label="WhatsApp de contacto" type="tel" value={editDraft.contactPhone} onChange={(value) => changeEditField("contactPhone", value)} maxLength={30} />
              </div>
              <fieldset className="mt-5 space-y-3">
                <legend className="text-sm font-semibold text-stone-800">Personas invitadas · {editDraft.guests.filter((guest) => guest.active).length} activas</legend>
                {editDraft.guests.map((guest, index) => <div key={guest.id ?? `new-${index}`} className={`grid gap-3 rounded-2xl p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end ${guest.active ? "bg-white" : "bg-stone-100"}`}>
                  <TextField label={`Nombre ${index + 1}`} value={guest.displayName} onChange={(value) => changeEditGuest(index, "displayName", value)} required maxLength={80} />
                  <TextField label="Correo individual (opcional)" type="email" value={guest.email} onChange={(value) => changeEditGuest(index, "email", value)} maxLength={254} />
                  {guest.id ? <button className={`rounded-xl border px-3 py-2.5 text-sm font-medium ${guest.active ? "border-rose-200 text-rose-700 hover:bg-rose-50" : "border-emerald-200 text-emerald-800 hover:bg-emerald-50"}`} type="button" onClick={() => setEditGuestActive(index, !guest.active)}>{guest.active ? "Quitar" : "Volver a incluir"}</button> : <button className="rounded-xl border border-stone-300 px-3 py-2.5 text-sm text-stone-600 hover:bg-stone-50" type="button" onClick={() => setEditDraft((current) => current ? { ...current, guests: current.guests.filter((_, guestIndex) => guestIndex !== index) } : current)}>Quitar</button>}
                </div>)}
                <button className="rounded-xl border border-[#b68a70] px-3.5 py-2.5 text-sm font-semibold text-[#73363b] hover:bg-white disabled:opacity-50" type="button" onClick={() => setEditDraft((current) => current && current.guests.filter((guest) => guest.active).length < 40 ? { ...current, guests: [...current.guests, { displayName: "", email: "", active: true }] } : current)} disabled={editDraft.guests.filter((guest) => guest.active).length >= 40}>+ Agregar persona</button>
              </fieldset>
              <div className="mt-5 flex flex-wrap gap-2">
                <button className="rounded-xl bg-[#73363b] px-4 py-3 text-sm font-semibold text-white hover:bg-[#58272c] disabled:opacity-60" type="submit" disabled={savingGroupId === group.id || editDraft.guests.filter((guest) => guest.active).length < 1}>{savingGroupId === group.id ? "Guardando…" : "Guardar cambios"}</button>
                <button className="rounded-xl border border-stone-300 bg-white px-4 py-3 text-sm font-semibold text-stone-700 hover:bg-stone-50" type="button" onClick={() => { setEditingGroupId(null); setEditDraft(null); }}>Cancelar</button>
              </div>
            </form>}
            {rotatedFamilyUrl?.groupId === group.id && <div className="mt-4 max-w-xl"><QrCard id={`family-rotated-${group.id}`} title="Nueva página familiar" url={rotatedFamilyUrl.url} fileName={`invitacion-${group.familyName}`} /></div>}
            {rotatedFamilyUrl?.groupId === group.id && <a className="mt-3 inline-flex rounded-xl bg-[#176b4d] px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#11543c]" href={whatsAppShareUrl(group.contactPhone ?? "", rotatedFamilyUrl.url, group.familyName, settings.coupleNames)} target="_blank" rel="noreferrer">Preparar mensaje de WhatsApp</a>}
            {rotatedFamilyUrl?.groupId === group.id && group.contactEmail && <a className="ml-2 mt-3 inline-flex rounded-xl border border-[#bca9a0] px-3.5 py-2.5 text-xs font-semibold text-[#73363b] transition hover:bg-stone-50" href={emailShareUrl(group.contactEmail, rotatedFamilyUrl.url, group.familyName, settings.coupleNames)}>Preparar correo</a>}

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

function FamilyQrState({ saved, revoked }: { saved: boolean; revoked: boolean }) {
  const label = revoked ? "QR revocado" : saved ? "QR guardado" : "QR sin respaldo";
  return <span className={`family-qr-state ${revoked ? "revoked" : saved ? "saved" : "needs-save"}`}>{label}</span>;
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
      setAttendingCount(result.attendingCount && result.attendingCount > 0 ? result.attendingCount : result.guests.length);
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
      setAttendingCount(result.attendingCount);
      setInvitation((current) => current ? { ...current, rsvpStatus: result.status, attendingCount: result.attendingCount } : current);
      setMessage(result.status === "ATTENDING"
        ? `¡Gracias! Recibimos su confirmación para ${result.attendingCount} ${result.attendingCount === 1 ? "persona" : "personas"}.`
        : "Gracias por avisarnos. Sentiremos que no puedan acompañarnos.");
    } catch (caught) {
      setError(messageFor(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <main className="flex min-h-screen items-center justify-center bg-[#eee6da] px-5 text-sm text-[#73363b]">Preparando tu invitación…</main>;
  if (!invitation) return <main className="flex min-h-screen items-center justify-center bg-[#eee6da] px-5"><div className="max-w-md rounded-3xl border border-[#dac9b8] bg-[#faf5ed] p-7 text-center"><p className="font-serif text-2xl text-[#73363b]">Invitación no disponible</p><p className="mt-3 text-sm text-stone-600">{error || messageFor("WEDDING_INVITATION_NOT_FOUND")}</p></div></main>;

  const { settings } = invitation;
  const deadlinePassed = settings.rsvpDeadline && settings.rsvpDeadline.slice(0, 10) < new Date().toISOString().slice(0, 10);
  return (
    <main className="min-h-screen bg-[#eee6da] text-[#302923]" style={{ fontFamily: "Georgia, serif" }}>
      <article className="mx-auto min-h-screen w-full max-w-[850px] bg-[#faf5ed] shadow-[0_4px_35px_rgba(57,39,28,0.13)]">
        <div className="relative">
          <img
            src="/images/wedding-invitation-hero.png"
            alt="Invitación de boda estilo grabado antiguo de Querétaro"
            className="block h-auto w-full"
            fetchPriority="high"
          />
          <div
            className="absolute left-[28%] right-[28%] top-[39.5%] flex h-[13%] flex-col items-center justify-center overflow-hidden px-1 text-center"
            style={{ background: "radial-gradient(ellipse at center, rgb(231 223 214) 0%, rgb(231 223 214 / 0.98) 76%, rgb(231 223 214 / 0) 100%)" }}
            aria-label={`Invitación para ${invitation.familyName}: ${invitation.guests.join(", ")}`}
          >
            <p className="text-[clamp(7px,0.8vw,10px)] leading-none text-[#302923]">Estimada</p>
            <p className="mt-0.5 max-w-full break-words text-[clamp(9px,1.8vw,20px)] leading-tight text-[#682c32] italic">{invitation.familyName}</p>
            <p className="mt-0.5 max-w-full break-words text-[clamp(6px,0.95vw,11px)] leading-tight text-[#302923]">
              {invitation.guests.join(" · ")}
            </p>
            <div className="mt-0.5 flex w-[78%] items-center gap-1 text-[#682c32]" aria-hidden="true"><span className="h-px flex-1 bg-[#8c5551]" /><span className="text-[clamp(6px,0.8vw,10px)] leading-none">❧</span><span className="h-px flex-1 bg-[#8c5551]" /></div>
          </div>
        </div>

        <section className="px-[clamp(18px,5vw,60px)] pb-[55px] pt-[22px] text-center">
          <div className="mx-auto mb-[26px] h-px max-w-[450px] bg-[#bda398]" />
          <div className="grid grid-cols-1 gap-6 min-[571px]:grid-cols-2">
            <EventDetail title="Ceremonia religiosa" venue={settings.ceremonyVenue} address={settings.ceremonyAddress} time={settings.ceremonyTime} mapsUrl={settings.ceremonyMapsUrl} />
            <EventDetail title="Recepción" venue={settings.receptionVenue} address={settings.receptionAddress} time={settings.receptionTime} mapsUrl={settings.receptionMapsUrl} />
          </div>
          {settings.attire && <p className="mt-6 text-sm"><span className="font-semibold text-[#682c32]">Vestimenta:</span> {settings.attire}</p>}

          <div className="mx-auto my-[26px] h-px max-w-[450px] bg-[#bda398]" />
          <section id="confirmar" className="mx-auto max-w-[510px] text-left">
            <div className="text-center">
              <h2 className="my-2 text-[22px] text-[#682c32]">Confirma tu asistencia</h2>
              <p className="leading-6">Nos ayudará mucho saber cuántas personas de su grupo podrán acompañarnos.</p>
              {settings.rsvpDeadline && <p className="mt-1 text-sm text-[#675b53]">Por favor responde antes del {formattedDate(settings.rsvpDeadline)}.</p>}
            </div>
            {deadlinePassed ? <p className="mt-5 border border-[#c8b6a9] px-4 py-3 text-center text-sm text-stone-600">El periodo para responder ya terminó. Gracias por visitar su invitación.</p> : <form className="mx-auto mt-5 max-w-[510px]" onSubmit={submitRsvp}>
              <label className="mt-[17px] mb-1.5 block font-sans text-sm font-semibold text-stone-700">¿Podrán acompañarnos?<select className="mt-1.5 w-full rounded-[4px] border border-[#bca9a0] bg-white p-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b78440]" value={rsvpStatus} onChange={(event) => {
                const nextStatus = event.target.value as "ATTENDING" | "DECLINED";
                if (nextStatus === "ATTENDING" && attendingCount < 1) setAttendingCount(invitation.guests.length);
                setRsvpStatus(nextStatus);
              }}><option value="ATTENDING">Sí, asistiremos</option><option value="DECLINED">Lo sentimos, no podremos asistir</option></select></label>
              {rsvpStatus === "ATTENDING" && <label className="mt-[17px] mb-1.5 block font-sans text-sm font-semibold text-stone-700">¿Cuántas personas asistirán? <span className="font-normal text-stone-500">(de {invitation.guests.length} invitadas)</span><select className="mt-1.5 w-full rounded-[4px] border border-[#bca9a0] bg-white p-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b78440]" value={Math.min(Math.max(attendingCount, 1), invitation.guests.length)} onChange={(event) => setAttendingCount(Number(event.target.value))}>
                {Array.from({ length: invitation.guests.length }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count} {count === 1 ? "persona" : "personas"}</option>)}
              </select></label>}
              <label className="mt-[17px] mb-1.5 block font-sans text-sm font-semibold text-stone-700">Mensaje para la pareja (opcional)<textarea className="mt-1.5 w-full resize-y rounded-[4px] border border-[#bca9a0] bg-white p-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b78440]" rows={3} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} /></label>
              {error && <p className="mt-3 rounded-[4px] bg-rose-50 px-3.5 py-3 font-sans text-sm text-rose-800" role="alert">{error}</p>}
              {message && <p className="mt-3 rounded-[4px] bg-emerald-50 px-3.5 py-3 font-sans text-sm text-emerald-800" role="status">{message}</p>}
              <button className="mt-5 w-full rounded-[4px] bg-[#682c32] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#54252a] focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-[#b78440] disabled:opacity-60" type="submit" disabled={submitting}>{submitting ? "Guardando…" : "Confirmar por Momentia"}</button>
            </form>}
            <p className="mt-4 text-center font-sans text-[13px] leading-5 text-[#675b53]">El acceso al álbum de fotos se comparte con un QR único para todo el evento.</p>
          </section>
          <footer className="mt-9 text-sm font-bold text-[#682c32]"><p>¡TE ESPERAMOS!</p>{settings.footerNote && <p className="mt-2 font-normal">{settings.footerNote}</p>}<p className="mt-2">Tu presencia es el mejor regalo</p></footer>
        </section>
      </article>
    </main>
  );
}

function EventDetail({ title, venue, address, time, mapsUrl }: { title: string; venue: string; address: string; time: string; mapsUrl: string | null }) {
  return <div className="border border-[#c8b6a9] px-3 py-5 text-center"><h2 className="my-2 text-[22px] text-[#682c32]">{title}</h2><p className="leading-6"><strong>{venue}</strong><br />{address}</p><p className="mt-4 text-[23px] font-bold text-[#682c32]">{time}</p>{mapsUrl && <a className="mt-2 inline-block rounded-[4px] border border-[#682c32] px-5 py-3 font-sans text-[15px] font-semibold text-[#682c32] transition hover:bg-[#682c32] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b78440]" href={mapsUrl} target="_blank" rel="noreferrer">Ver ubicación</a>}</div>;
}
