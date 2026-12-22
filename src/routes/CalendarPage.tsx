import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Alert,
  Button,
  ConfirmDialog,
  EventDetails,
  EventFormModal,
  Input,
  Modal,
  WebmailCalendar,
  type CalendarEventRef,
  type CalendarSidebarItem,
  type EventFormValue,
  type EventRsvpResponse,
  type FreeBusySegment
} from "@pretorianx/mailduck-design-system";

import { AdSlot } from "../ads/AdSlot";
import { ModuleAdColumn } from "../ads/ModuleAdColumn";
import { useAuth } from "../auth/AuthContext";
import { getDeployEnv } from "../config/deployEnv";
import {
  CALENDAR_COLORS,
  createCalendar,
  createCalendarEvent,
  DEFAULT_CALENDARS,
  deleteCalendarEvent,
  calendarMailboxEmail,
  loadCalendarData,
  respondToCalendarEvent,
  toggleCalendarVisibility,
  toLocalIsoDateTime,
  updateCalendarEvent,
  viewerShouldRsvp
} from "../jmap/calendar";
import {
  calendarColorChoices,
  calendarMarkColor,
  pureEmailCalendarAccent
} from "../jmap/calendarColor";
import { useRealtimeSubscription } from "../realtime/RealtimeContext";
import ModuleShell from "../shared/ModuleShell";
import { useSignedInEmail } from "../shared/useSignedInEmail";
import ProfileMenu from "../shared/ProfileMenu";
import { useTheme } from "../theme/ThemeContext";
import { useTimezone } from "../time/TimezoneContext";

const branding = getDeployEnv("VITE_LOGIN_BRANDING")?.trim() || "DuckWebmail";

function makeDefaultEventForm(calendarId: string): EventFormValue {
  const now = new Date();
  const hour = now.getHours() >= 8 && now.getHours() <= 17 ? now.getHours() + 1 : 10;
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, 0, 0, 0);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  return {
    calendarId,
    title: "",
    allDay: false,
    start: toLocalIsoDateTime(start),
    end: toLocalIsoDateTime(end),
    location: "",
    description: "",
    attendees: [],
    reminder: "none",
    recurrence: "none"
  };
}

function toEventFormValue(ev: CalendarEventRef): EventFormValue {
  return {
    calendarId: ev.calendarId,
    title: ev.title,
    allDay: Boolean(ev.allDay),
    start: ev.start,
    end: ev.end,
    location: ev.location ?? "",
    description: ev.description ?? "",
    attendees: ev.attendees ?? [],
    reminder: ev.reminder ?? "none",
    recurrence: ev.recurrence ?? "none"
  };
}

export default function CalendarPage() {
  const { t } = useTranslation();
  const { scheme, theme } = useTheme();
  const { timeZone, additionalTimeZones, workingHours } = useTimezone();
  const calendarAccent = pureEmailCalendarAccent(scheme, theme);
  const authCtx = useAuth();
  const auth = authCtx.activeAuth;
  const hasFullAuthProfile = Boolean(
    (authCtx as { activeProfile?: unknown }).activeProfile
  );
  const { email, copyEmail } = useSignedInEmail();
  const initialAnchorDate = useMemo(() => new Date(), []);

  const [calendars, setCalendars] =
    useState<CalendarSidebarItem[]>(DEFAULT_CALENDARS);
  const [events, setEvents] = useState<CalendarEventRef[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [selectedEvent, setSelectedEvent] = useState<CalendarEventRef | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEventRef | null>(null);
  const [formValue, setFormValue] = useState<EventFormValue>(() =>
    makeDefaultEventForm(DEFAULT_CALENDARS[0].id)
  );
  const [deleteTarget, setDeleteTarget] = useState<CalendarEventRef | null>(null);

  const [calModalOpen, setCalModalOpen] = useState(false);
  const [newCalName, setNewCalName] = useState("");
  const [newCalColor, setNewCalColor] = useState(CALENDAR_COLORS[0]);

  const editorOpenRef = useRef(false);
  editorOpenRef.current = formOpen || calModalOpen || deleteTarget !== null;

  const reloadCalendar = useCallback(async () => {
    if (editorOpenRef.current) return;
    const data = await loadCalendarData(auth);
    if (editorOpenRef.current) return;
    setCalendars(data.calendars);
    setEvents(data.events);
    setSelectedEvent((prev) => {
      if (!prev) return prev;
      return data.events.find((event) => event.id === prev.id) ?? prev;
    });
  }, [auth]);

  useEffect(() => {
    void reloadCalendar();
  }, [reloadCalendar]);

  useRealtimeSubscription(["CalendarEvent"], () => {
    if (editorOpenRef.current) return;
    void reloadCalendar();
  });

  const shownCalendars = useMemo(
    () =>
      calendars.map((calendar) => ({
        ...calendar,
        color: calendarMarkColor(calendar.color, calendarAccent)
      })),
    [calendarAccent, calendars]
  );
  const colorChoices = useMemo(
    () => calendarColorChoices(calendarAccent, CALENDAR_COLORS),
    [calendarAccent]
  );

  const writableCalendars = useMemo(
    () => shownCalendars.filter((c) => c.writable !== false && c.kind !== "subscription"),
    [shownCalendars]
  );

  const calendarOptions = useMemo(() => {
    const source = writableCalendars.length > 0 ? writableCalendars : shownCalendars;
    return source.map((c) => ({ id: c.id, name: c.name }));
  }, [shownCalendars, writableCalendars]);

  const freeBusySegments = useMemo<FreeBusySegment[]>(() => {
    const dayPrefix = formValue.start.slice(0, 10);
    return events
      .filter(
        (ev) =>
          ev.id !== editingEvent?.id &&
          ev.start.slice(0, 10) === dayPrefix &&
          !ev.allDay
      )
      .map((ev) => ({
        start: ev.start,
        end: ev.end,
        status: "busy" as const
      }));
  }, [editingEvent?.id, events, formValue.start]);

  const handleToggleCalendar = async (id: string) => {
    const current = calendars.find((c) => c.id === id);
    if (!current) return;
    const nextHidden = !current.hidden;
    setCalendars((prev) =>
      prev.map((c) => (c.id === id ? { ...c, hidden: nextHidden } : c))
    );
    try {
      setErrorMessage(null);
      await toggleCalendarVisibility(auth, id, nextHidden);
    } catch (err) {
      setCalendars((prev) =>
        prev.map((c) => (c.id === id ? { ...c, hidden: current.hidden } : c))
      );
      setErrorMessage(
        err instanceof Error ? err.message : t("calendar.saveFailed")
      );
    }
  };

  const openCreateEvent = () => {
    setErrorMessage(null);
    setEditingEvent(null);
    setFormValue(
      makeDefaultEventForm(
        calendarOptions[0]?.id ?? DEFAULT_CALENDARS[0].id
      )
    );
    setFormOpen(true);
  };

  const openEditEvent = (ev: CalendarEventRef) => {
    setErrorMessage(null);
    setSelectedEvent(null);
    setEditingEvent(ev);
    setFormValue(toEventFormValue(ev));
    setFormOpen(true);
  };

  const handleSubmitEvent = async () => {
    if (!formValue.title.trim()) {
      window.alert(t("calendar.titleRequired"));
      return;
    }
    if (new Date(formValue.end).getTime() < new Date(formValue.start).getTime()) {
      window.alert(t("calendar.endAfterStart"));
      return;
    }

    try {
      setErrorMessage(null);
      if (editingEvent) {
        const updated = await updateCalendarEvent(auth, editingEvent, formValue, timeZone);
        setEvents((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
      } else {
        const created = await createCalendarEvent(auth, formValue, timeZone);
        setEvents((prev) => [...prev, created]);
      }
      setFormOpen(false);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : t("calendar.saveFailed")
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      setErrorMessage(null);
      await deleteCalendarEvent(auth, deleteTarget.id);
      setEvents((prev) => prev.filter((e) => e.id !== deleteTarget.id));
      if (selectedEvent?.id === deleteTarget.id) {
        setSelectedEvent(null);
      }
      setDeleteTarget(null);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : t("calendar.deleteFailed")
      );
      setDeleteTarget(null);
    }
  };

  const handleRsvp = async (ev: CalendarEventRef, response: EventRsvpResponse) => {
    try {
      setErrorMessage(null);
      const updated = await respondToCalendarEvent(auth, ev, response);
      setEvents((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setSelectedEvent(updated);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : t("calendar.saveFailed")
      );
    }
  };

  const handleCreateCalendar = async () => {
    const trimmed = newCalName.trim();
    if (!trimmed) return;
    try {
      setErrorMessage(null);
      const cal = await createCalendar(auth, trimmed, newCalColor);
      setCalendars((prev) => [...prev, cal]);
      setNewCalName("");
      setCalModalOpen(false);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : t("calendar.createCalendarFailed")
      );
    }
  };

  const selectedCalendar = selectedEvent
    ? shownCalendars.find((c) => c.id === selectedEvent.calendarId)
    : undefined;
  const canEditSelected = selectedCalendar
    ? selectedCalendar.writable !== false && selectedCalendar.kind !== "subscription"
    : true;

  return (
    <ModuleShell active="calendar">
      {errorMessage ? (
        <div style={{ padding: "8px 16px 0" }}>
          <Alert variant="error">{errorMessage}</Alert>
        </div>
      ) : null}
      <ModuleAdColumn>
        <WebmailCalendar
          sidebarExtra={<AdSlot placement="sidebar" />}
          showNavRail={false}
          initialView="week"
          initialAnchorDate={initialAnchorDate}
          brandTitle={branding}
          accountEmail={email ?? undefined}
          onAccountEmail={email ? copyEmail : undefined}
          headerTrailing={hasFullAuthProfile ? <ProfileMenu /> : undefined}
          calendars={shownCalendars}
          events={events}
          timeZone={timeZone}
          additionalTimeZones={additionalTimeZones}
          workingHours={workingHours}
          onToggleCalendar={(id) => void handleToggleCalendar(id)}
          onCreateEvent={openCreateEvent}
          onCreateCalendar={() => {
            setNewCalName("");
            setNewCalColor(calendarAccent ?? CALENDAR_COLORS[0]);
            setCalModalOpen(true);
          }}
          onSelectEvent={(ev) => setSelectedEvent(ev)}
        />
      </ModuleAdColumn>

      <Modal
        open={Boolean(selectedEvent)}
        onClose={() => setSelectedEvent(null)}
        title={t("calendar.eventDetailsTitle")}
        maxWidth="520px"
      >
        {selectedEvent ? (
          <EventDetails
            event={selectedEvent}
            calendarName={selectedCalendar?.name}
            calendarColor={selectedCalendar?.color}
            timeZone={timeZone}
            rsvpStatus={selectedEvent.rsvpStatus}
            onEdit={canEditSelected ? () => openEditEvent(selectedEvent) : undefined}
            onDelete={
              canEditSelected
                ? () => {
                    const target = selectedEvent;
                    setSelectedEvent(null);
                    setDeleteTarget(target);
                  }
                : undefined
            }
            onRsvp={
              viewerShouldRsvp(selectedEvent, auth ? calendarMailboxEmail(auth) : "")
                ? (resp) => void handleRsvp(selectedEvent, resp)
                : undefined
            }
          />
        ) : null}
      </Modal>

      <EventFormModal
        open={formOpen}
        title={editingEvent ? t("calendar.editEvent") : t("calendar.createEvent")}
        value={formValue}
        calendarOptions={calendarOptions}
        freeBusySegments={freeBusySegments}
        onChange={setFormValue}
        onSubmit={() => void handleSubmitEvent()}
        onCancel={() => setFormOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        variant="danger"
        title={t("calendar.deleteEventTitle")}
        message={t("calendar.deleteEventConfirm", {
          title: deleteTarget?.title ?? ""
        })}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />

      <Modal
        open={calModalOpen}
        onClose={() => setCalModalOpen(false)}
        title={t("calendar.createCalendarTitle")}
        maxWidth="420px"
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setCalModalOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={() => void handleCreateCalendar()}
            >
              {t("common.save")}
            </Button>
          </>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Input
            label={t("calendar.calendarNameLabel")}
            aria-label={t("calendar.calendarNameLabel")}
            value={newCalName}
            placeholder={t("calendar.calendarNamePlaceholder")}
            onChange={(e) => setNewCalName(e.target.value)}
          />
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
              {t("calendar.calendarColorLabel")}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              {colorChoices.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Color ${c}`}
                  aria-pressed={newCalColor === c}
                  onClick={() => setNewCalColor(c)}
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: "50%",
                    background: c,
                    border: newCalColor === c ? "2px solid #111827" : "2px solid transparent",
                    cursor: "pointer"
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      </Modal>
    </ModuleShell>
  );
}
