import { useState, useEffect } from 'react';
import { X, Edit3, Save } from 'lucide-react';
import { format } from 'date-fns';
import { useToast } from '../../hooks/useToast';
import { DescriptionEditor } from '../common/DescriptionEditor';
import { TimeInput } from '../common/TimeInput';
import { useIsMobile } from '../../hooks/useIsMobile';
import type { EventItem, ClubItem, CategoryItem } from '../../context/DataContext';
import { OBSERVANCE_TAG, NO_SCHOOL_TAG, MARKER_TAGS, toSchoolTime, fromSchoolTime, detectScheduleMode, type ScheduleMode } from '../../utils/timeUtils';
import { isValidHHmm, addMinutesToTime, DURATION_OPTIONS } from '../../utils/timeInputUtils';

interface EditEventModalProps {
    event: EventItem | null;
    onClose: () => void;
    onSaveSuccess: () => void;
    clubs: ClubItem[];
    categories: CategoryItem[];
}

export const EditEventModal = ({
    event,
    onClose,
    onSaveSuccess,
    clubs = [],
    categories = [],
}: EditEventModalProps) => {
    const { toast } = useToast();
    const isMobile = useIsMobile();
    const [submitting, setSubmitting] = useState(false);

    const [title, setTitle] = useState('');
    const [clubId, setClubId] = useState<string>('');
    const [dateStr, setDateStr] = useState('');
    const [scheduleMode, setScheduleMode] = useState<ScheduleMode>('timed');
    const [timeStr, setTimeStr] = useState('09:00');
    const [hasEndDate, setHasEndDate] = useState(false);
    const [endDateStr, setEndDateStr] = useState('');
    const [endTimeStr, setEndTimeStr] = useState('');
    const [description, setDescription] = useState('');
    const [selectedTags, setSelectedTags] = useState<string[]>([]);
    const [recurring, setRecurring] = useState<string>('');
    const [recurrenceEndDate, setRecurrenceEndDate] = useState('');
    const [recurrenceMetaLoading, setRecurrenceMetaLoading] = useState(false);
    const [endTimeRevision, setEndTimeRevision] = useState(0);

    useEffect(() => {
        if (!event) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !submitting) onClose();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [event, submitting, onClose]);

    useEffect(() => {
        if (!event) return;

        setTitle(event.title || '');
        setClubId(event.clubId || '');
        setDescription(event.description || '');
        setRecurring(event.recurring || '');
        setSelectedTags(event.tags || []);

        const parsedStart = event.date ? toSchoolTime(event.date) : null;
        const validStart = parsedStart && !isNaN(parsedStart.getTime()) ? parsedStart : null;
        const parsedEnd = event.endDate ? toSchoolTime(event.endDate) : null;
        const validEnd = parsedEnd && !isNaN(parsedEnd.getTime()) ? parsedEnd : null;

        const startDayStr = validStart ? format(validStart, 'yyyy-MM-dd') : '';
        const endDayStr = validEnd ? format(validEnd, 'yyyy-MM-dd') : '';
        const hours = validStart ? validStart.getHours() : 0;
        const minutes = validStart ? validStart.getMinutes() : 0;

        const mode: ScheduleMode = validStart
            ? detectScheduleMode(event.date, event.endDate, event.tags)
            : 'timed';
        if (mode === 'holiday' || mode === 'observance') {
            setTimeStr('09:00');
        } else if (mode === 'allDay') {
            setTimeStr('08:00');
        } else if (validStart) {
            setTimeStr(`${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`);
        }
        setScheduleMode(mode);
        if (validStart) setDateStr(startDayStr);

        if (validEnd) {
            const endHours = validEnd.getHours();
            const endMinutes = validEnd.getMinutes();
            const sameDay = startDayStr === endDayStr;
            const isEndTimeSpecific = !(endHours === 23 && endMinutes === 59) && !(sameDay && endHours === 0 && endMinutes === 0);

            setEndTimeStr(mode === 'timed' && isEndTimeSpecific
                ? `${String(endHours).padStart(2, '0')}:${String(endMinutes).padStart(2, '0')}`
                : '');

            setHasEndDate(!sameDay);
            setEndDateStr(!sameDay ? endDayStr : '');
        } else {
            setHasEndDate(false);
            setEndDateStr('');
            setEndTimeStr('');
        }

        setRecurrenceEndDate('');
        let active = true;
        if (event.recurring && event.id) {
            setRecurrenceMetaLoading(true);
            fetch(`${import.meta.env.VITE_API_URL}/api/events/${event.id}`)
                .then(r => (r.ok ? r.json() : null))
                .then(data => {
                    if (active && data?.recurrenceEndDate) {
                        setRecurrenceEndDate(format(toSchoolTime(data.recurrenceEndDate), 'yyyy-MM-dd'));
                    }
                })
                .catch(() => {})
                .finally(() => {
                    if (active) setRecurrenceMetaLoading(false);
                });
        } else {
            setRecurrenceMetaLoading(false);
        }
        return () => {
            active = false;
        };
    }, [event]);

    if (!event) return null;

    const toggleTag = (tag: string) => {
        if (selectedTags.includes(tag)) {
            setSelectedTags(selectedTags.filter(t => t !== tag));
        } else {
            setSelectedTags([...selectedTags, tag]);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (submitting || recurrenceMetaLoading) return;
        if (!title.trim()) {
            toast('Please provide an event title', 'error');
            return;
        }
        if (!dateStr) {
            toast('Please select a start date', 'error');
            return;
        }

        if (scheduleMode === 'timed' && !isValidHHmm(timeStr)) {
            toast('Please enter a valid start time', 'error');
            return;
        }
        if (scheduleMode === 'timed' && endTimeStr && !isValidHHmm(endTimeStr)) {
            toast('Please enter a valid end time', 'error');
            return;
        }

        setSubmitting(true);

        try {
            const startIso = scheduleMode === 'timed' ? `${dateStr}T${timeStr}:00`
                : scheduleMode === 'allDay' ? `${dateStr}T08:00:00`
                : `${dateStr}T00:00:00`;
            const startDt = fromSchoolTime(startIso);

            let endDt: Date | null = null;
            const targetEndDay = (hasEndDate && endDateStr) ? endDateStr : dateStr;
            if (scheduleMode === 'allDay') {
                endDt = fromSchoolTime(`${targetEndDay}T17:00:00`);
            } else if (scheduleMode === 'timed') {
                if (endTimeStr) {
                    endDt = fromSchoolTime(`${targetEndDay}T${endTimeStr}:00`);
                } else if (hasEndDate && endDateStr) {
                    endDt = fromSchoolTime(`${targetEndDay}T23:59:59`);
                }
            } else if (hasEndDate && endDateStr) {
                endDt = fromSchoolTime(`${targetEndDay}T23:59:59`);
            }

            if (endDt && endDt < startDt) {
                toast('End date/time must be on or after the start date/time', 'error');
                setSubmitting(false);
                return;
            }
            if (recurring && recurrenceEndDate && dateStr && recurrenceEndDate < dateStr) {
                toast('Repeat Until Date must be on or after the event start date', 'error');
                setSubmitting(false);
                return;
            }

            const finalTags = selectedTags.filter(
                t => !MARKER_TAGS.some(m => m.toLowerCase() === t.trim().toLowerCase())
            );
            if (scheduleMode === 'observance') finalTags.push(OBSERVANCE_TAG);
            if (scheduleMode === 'holiday') finalTags.push(NO_SCHOOL_TAG);

            let allFuture = false;
            if (event.recurring) {
                allFuture = window.confirm(
                    'This is a recurring event series.\n\nClick OK to ALSO update ALL FUTURE occurrences in the series.\nClick Cancel to ONLY update this specific event.'
                );
            }

            const res = await fetch(`${import.meta.env.VITE_API_URL}/api/events/${event.id}?allFuture=${allFuture}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({
                    title: title.trim(),
                    date: startDt.toISOString(),
                    endDate: endDt ? endDt.toISOString() : null,
                    recurrenceEndDate: recurring && recurrenceEndDate
                        ? fromSchoolTime(`${recurrenceEndDate}T23:59:59`).toISOString()
                        : null,
                    description: description.trim() ? description : null,
                    clubId: clubId || null,
                    recurring: recurring || null,
                    tags: finalTags,
                }),
            });

            if (res.ok) {
                toast('Event updated successfully!', 'success');
                onSaveSuccess();
                onClose();
            } else {
                const data = await res.json().catch(() => ({}));
                toast(data.error || 'Failed to update event', 'error');
            }
        } catch (err) {
            console.error('Error saving event:', err);
            toast('Network or server error updating event', 'error');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="modal-overlay" onClick={() => !submitting && onClose()}>
            <div
                className="modal"
                role="dialog"
                aria-modal="true"
                aria-label="Edit Event"
                onClick={e => e.stopPropagation()}
                style={{
                    ...(isMobile ? {} : { maxWidth: '560px' }),
                    position: 'relative',
                }}
            >
                <button
                    type="button"
                    aria-label="Close modal"
                    disabled={submitting}
                    onClick={onClose}
                    className="btn btn-ghost"
                    style={{ position: 'absolute', top: '18px', right: '18px', padding: '8px', color: 'var(--text-muted)' }}
                >
                    <X size={20} />
                </button>

                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '24px', paddingRight: '36px' }}>
                    <div style={{
                        width: '40px', height: '40px', borderRadius: '50%',
                        background: 'var(--bcss-red-soft)', color: 'var(--bcss-red)',
                        border: '1px solid var(--border-strong)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center'
                    }}>
                        <Edit3 size={18} />
                    </div>
                    <div>
                        <h2 style={{ fontSize: '1.5rem', fontFamily: 'var(--font-display)', fontWeight: 800, margin: 0, color: 'var(--text-main)' }}>
                            Edit Event Details
                        </h2>
                        <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                            Modify event title, schedule, or organizing club
                        </span>
                    </div>
                </div>

                <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                    <div>
                        <label className="label">Event Title *</label>
                        <input
                            type="text"
                            className="input"
                            value={title}
                            onChange={e => setTitle(e.target.value)}
                            placeholder="e.g. Spring Music Performance"
                            required
                        />
                    </div>

                    <div>
                        <label className="label">Hosting Club / Organization</label>
                        <select
                            className="input"
                            value={clubId}
                            onChange={e => setClubId(e.target.value)}
                        >
                            <option value="">None (Burnaby Central School Event)</option>
                            {clubs.map(c => (
                                <option key={c.id} value={c.id}>
                                    {c.name} ({c.category})
                                </option>
                            ))}
                        </select>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        <div>
                            <label className="label">Schedule</label>
                            <select
                                className="input"
                                value={scheduleMode}
                                onChange={e => setScheduleMode(e.target.value as ScheduleMode)}
                            >
                                <option value="timed">Specific time</option>
                                <option value="allDay">All Day (8 AM – 5 PM)</option>
                                <option value="observance">Observed Day (school open)</option>
                                <option value="holiday">No School (holiday)</option>
                            </select>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))', gap: '12px' }}>
                            <div style={{ minWidth: 0 }}>
                                <label className="label">Start Date *</label>
                                <input
                                    type="date"
                                    className="input"
                                    value={dateStr}
                                    onChange={e => setDateStr(e.target.value)}
                                    required
                                />
                            </div>
                            <div style={{ minWidth: 0 }}>
                                <label className="label">{scheduleMode === 'timed' ? 'Start Time *' : 'Hours'}</label>
                                {scheduleMode === 'timed' ? (
                                    <TimeInput
                                        key={`start-${event.id}`}
                                        value={timeStr}
                                        onChange={setTimeStr}
                                        required
                                        ariaLabel="Start Time"
                                    />
                                ) : (
                                    <div className="input" style={{ color: 'var(--text-muted)', cursor: 'default', background: 'var(--bg-secondary)' }}>
                                        {scheduleMode === 'allDay' ? '8:00 AM – 5:00 PM' : scheduleMode === 'holiday' ? 'All day · no school' : 'All day · school open'}
                                    </div>
                                )}
                            </div>
                        </div>
                        {scheduleMode === 'timed' && (
                            <div style={{ minWidth: 0 }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', marginBottom: '8px', gap: '8px' }}>
                                    <label className="label" style={{ marginBottom: 0 }}>End Time (Optional)</label>
                                    {isValidHHmm(timeStr) && (
                                        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                                            {DURATION_OPTIONS.map(opt => {
                                                const target = addMinutesToTime(timeStr, opt.minutes);
                                                if (!target) return null;
                                                const active = endTimeStr === target;
                                                return (
                                                    <button
                                                        key={opt.label}
                                                        type="button"
                                                        onClick={() => { setEndTimeStr(target); setEndTimeRevision(r => r + 1); }}
                                                        style={{
                                                            background: active ? 'var(--bcss-red-soft)' : 'var(--bg-secondary)',
                                                            border: active ? '1px solid var(--bcss-red)' : '1px solid var(--border)',
                                                            color: active ? 'var(--bcss-red)' : 'var(--text-secondary)',
                                                            fontSize: '0.72rem',
                                                            fontWeight: 700,
                                                            padding: '2px 8px',
                                                            borderRadius: 'var(--radius-pill)',
                                                            cursor: 'pointer',
                                                        }}
                                                    >
                                                        {opt.label}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                                <TimeInput
                                    key={`end-${event.id}-${endTimeRevision}`}
                                    value={endTimeStr}
                                    onChange={setEndTimeStr}
                                    referenceStartTime={hasEndDate ? undefined : timeStr}
                                    allowClear
                                    placeholder="Optional (e.g. 4:30)"
                                    ariaLabel="End Time"
                                />
                            </div>
                        )}
                    </div>

                    <div>
                        <label style={{ fontSize: '0.82rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', marginBottom: '8px', color: 'var(--text-secondary)' }}>
                            <input
                                type="checkbox"
                                checked={hasEndDate}
                                onChange={e => {
                                    setHasEndDate(e.target.checked);
                                    if (!e.target.checked) setEndDateStr('');
                                }}
                                style={{ accentColor: 'var(--bcss-red)', cursor: 'pointer' }}
                            />
                            Multi-day event (different end date)
                        </label>

                        {hasEndDate && (
                            <input
                                type="date"
                                className="input"
                                value={endDateStr}
                                min={dateStr || undefined}
                                onChange={e => setEndDateStr(e.target.value)}
                                required
                            />
                        )}
                    </div>

                    <div>
                        <label className="label">Recurrence</label>
                        <select
                            className="input"
                            value={recurring}
                            onChange={e => setRecurring(e.target.value)}
                        >
                            <option value="">None (One-time)</option>
                            <option value="weekly">Weekly</option>
                            <option value="biweekly">Bi-weekly (Every 2 weeks)</option>
                            <option value="monthly">Monthly</option>
                        </select>
                        {recurring && (
                            <div style={{ marginTop: '10px' }}>
                                <label className="label">Repeat Until Date (Recurrence End Date)</label>
                                <input
                                    type="date"
                                    className="input"
                                    value={recurrenceEndDate}
                                    min={dateStr || undefined}
                                    onChange={e => setRecurrenceEndDate(e.target.value)}
                                />
                            </div>
                        )}
                    </div>

                    <div>
                        <label className="label">Categories & Tags</label>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                            {categories.filter(cat => !MARKER_TAGS.some(m => m.toLowerCase() === cat.name.trim().toLowerCase())).map(cat => {
                                const selected = selectedTags.includes(cat.name);
                                return (
                                    <button
                                        key={cat.name}
                                        type="button"
                                        onClick={() => toggleTag(cat.name)}
                                        className="pill"
                                        style={{
                                            cursor: 'pointer',
                                            border: selected ? '1px solid transparent' : '1px solid var(--border-strong)',
                                            padding: '6px 14px',
                                            fontSize: '0.75rem',
                                            background: selected ? cat.color : 'var(--bg-secondary)',
                                            color: selected ? '#fff' : 'var(--text-main)',
                                            transition: 'all 0.15s ease',
                                        }}
                                    >
                                        {cat.name}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <DescriptionEditor
                        label="Description / Details"
                        value={description}
                        onChange={setDescription}
                        placeholder="Add event information, requirements, or links (e.g. https://forms.gle/...)"
                        rows={3}
                    />

                    <div style={{ display: 'flex', gap: '12px', marginTop: '12px' }}>
                        <button
                            type="button"
                            onClick={onClose}
                            className="btn btn-outline"
                            style={{ flex: 1 }}
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            className="btn btn-red"
                            disabled={submitting || recurrenceMetaLoading}
                            style={{ flex: 1, gap: '8px' }}
                        >
                            <Save size={16} />
                            {submitting ? 'Saving...' : recurrenceMetaLoading ? 'Loading series...' : 'Save Changes'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};
