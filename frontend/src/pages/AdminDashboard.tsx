import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { PlusCircle, Calendar as CalIcon, LogOut, Trash2, Edit3, X, Users, Tag, ImagePlus, Loader2, Star, AlertTriangle, Search, Copy } from 'lucide-react';
import { useToast } from '../hooks/useToast';
import { Helmet } from 'react-helmet-async';
import getCroppedImg from '../utils/cropImage';
import { ImageCropModal } from '../components/common/ImageCropModal';
import { usePageTitle } from '../hooks/usePageTitle';
import { useIsMobile } from '../hooks/useIsMobile';
import { useAppData } from '../hooks/useAppData';
import type { ClubItem, EventItem } from '../context/DataContext';
import { filterRecurringEvents, isSameRecurringSeries } from '../utils/recurringUtils';
import { normalizeSocialUrl } from '../utils/linkUtils';
import { DescriptionEditor } from '../components/common/DescriptionEditor';
import { TimeInput } from '../components/common/TimeInput';
import { OBSERVANCE_TAG, NO_SCHOOL_TAG, MARKER_TAGS, formatEventTime, getTagPillColor, toSchoolTime, fromSchoolTime, isUnrecognizedTimeZone, isAllDayEvent, endOfSchoolDay, detectScheduleMode, type ScheduleMode } from '../utils/timeUtils';
import { isValidHHmm, addMinutesToTime, DURATION_OPTIONS } from '../utils/timeInputUtils';
import { rankAndFilter } from '../utils/searchUtils';
import { format } from 'date-fns';

type Club = ClubItem;

type Tab = 'events' | 'clubs';
type EventTimeFilter = 'upcoming' | 'past' | 'all';

const toColorPickerHex = (rawColor: string): { storedHex: string | null; displayHex: string } => {
    const trimmed = rawColor.trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(trimmed)) {
        return { storedHex: trimmed, displayHex: trimmed };
    }
    if (/^#[0-9a-f]{3}$/.test(trimmed)) {
        const expanded = `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`;
        return { storedHex: trimmed, displayHex: expanded };
    }
    return { storedHex: null, displayHex: '#d90429' };
};

const CategoryColorInput = ({
    name,
    color,
    onCommit,
}: {
    name: string;
    color: string;
    onCommit: (categoryName: string, nextColor: string) => void;
}) => {
    const { storedHex, displayHex } = toColorPickerHex(color);
    const [localColor, setLocalColor] = useState(displayHex);
    const [prevDisplayHex, setPrevDisplayHex] = useState(displayHex);
    const [isFocused, setIsFocused] = useState(false);
    const [isDirty, setIsDirty] = useState(false);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    if (displayHex !== prevDisplayHex) {
        setPrevDisplayHex(displayHex);
        if (!isFocused) {
            setLocalColor(displayHex);
            setIsDirty(false);
        }
    }

    useEffect(() => () => {
        if (timerRef.current) clearTimeout(timerRef.current);
    }, []);

    const commitIfChanged = (val: string, dirtyOverride?: boolean) => {
        const normalizedVal = val.toLowerCase();
        const dirty = dirtyOverride ?? isDirty;
        if (normalizedVal !== storedHex && (dirty || storedHex !== null)) {
            setIsDirty(false);
            onCommit(name, val);
        }
    };

    return (
        <input
            type="color"
            value={localColor}
            onFocus={() => {
                setIsFocused(true);
            }}
            onChange={(e) => {
                const nextColor = e.target.value;
                setIsDirty(true);
                setLocalColor(nextColor);
                if (timerRef.current) clearTimeout(timerRef.current);
                timerRef.current = setTimeout(() => {
                    timerRef.current = null;
                    commitIfChanged(nextColor, true);
                }, 600);
            }}
            onBlur={(e) => {
                setIsFocused(false);
                if (timerRef.current) {
                    clearTimeout(timerRef.current);
                    timerRef.current = null;
                }
                commitIfChanged(e.target.value);
            }}
            style={{ position: 'absolute', top: '-10px', left: '-10px', width: '44px', height: '44px', cursor: 'pointer', border: 'none', padding: 0 }}
            title="Click to Change Tag Color"
        />
    );
};

export const AdminDashboard = () => {
    usePageTitle('Admin Dashboard');
    const isMobile = useIsMobile();
    const [tab, setTab] = useState<Tab>('events');
    const {
        events,
        clubs,
        categories,
        refreshData,
        archivedEventCount,
        archivedLoaded,
        loadingArchived,
        loadArchivedEvents,
    } = useAppData();

    // Event form state
    const [title, setTitle] = useState('');
    const [date, setDate] = useState('');
    const [scheduleMode, setScheduleMode] = useState<ScheduleMode>('timed');
    const [time, setTime] = useState('15:00');
    const [hasEndDate, setHasEndDate] = useState(false);
    const [endDate, setEndDate] = useState('');
    const [endTime, setEndTime] = useState('');
    const [description, setDescription] = useState('');
    const [clubId, setClubId] = useState('');
    const [recurring, setRecurring] = useState('');
    const [recurrenceEndDate, setRecurrenceEndDate] = useState('');
    const [eventTags, setEventTags] = useState<string[]>([]);
    const [editingEvent, setEditingEvent] = useState<EventItem | null>(null);
    const [formSessionKey, setFormSessionKey] = useState(0);
    const [endTimeRevision, setEndTimeRevision] = useState(0);

    // Event list filter state
    const [eventTimeFilter, setEventTimeFilter] = useState<EventTimeFilter>('upcoming');
    const [eventSearch, setEventSearch] = useState('');
    const [eventCategoryFilter, setEventCategoryFilter] = useState('');
    const eventFormRef = useRef<HTMLDivElement>(null);

    // Club form state
    const [clubName, setClubName] = useState('');
    const [clubCategory, setClubCategory] = useState('');
    const [clubDesc, setClubDesc] = useState('');
    const [clubInsta, setClubInsta] = useState('');
    const [clubDiscord, setClubDiscord] = useState('');
    const [clubImageUrl, setClubImageUrl] = useState('');
    const [clubIsFeatured, setClubIsFeatured] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [editingClub, setEditingClub] = useState<Club | null>(null);
    const [customCategory, setCustomCategory] = useState('');

    // Club list filter state
    const [clubSearch, setClubSearch] = useState('');
    const [clubCategoryFilter, setClubCategoryFilter] = useState('');

    // Cropper State
    const [cropFileUrl, setCropFileUrl] = useState<string | null>(null);
    const [cropFile, setCropFile] = useState<File | null>(null);

    const [submitting, setSubmitting] = useState(false);
    const navigate = useNavigate();
    const { toast } = useToast();

    useEffect(() => {
        fetch(`${import.meta.env.VITE_API_URL}/api/auth/verify`, { credentials: 'include' })
            .then(r => { if (!r.ok) navigate('/admin'); })
            .catch(() => navigate('/admin'));
    }, [navigate]);

    useEffect(() => {
        if ((eventTimeFilter === 'past' || eventTimeFilter === 'all') && archivedEventCount > 0 && !archivedLoaded) {
            void loadArchivedEvents();
        }
    }, [eventTimeFilter, archivedEventCount, archivedLoaded, loadArchivedEvents]);

    const handleEventSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (submitting) return;
        if (!title.trim()) {
            toast('Please provide an event title', 'error');
            return;
        }
        if (!date) {
            toast('Please select a start date', 'error');
            return;
        }
        setSubmitting(true);
        try {
            let dt: Date;
            let endDt: Date | null = null;
            const targetEndDate = hasEndDate && endDate ? endDate : date;

            if (scheduleMode === 'timed') {
                if (!isValidHHmm(time)) {
                    toast('Please enter a valid start time', 'error');
                    return;
                }
                if (endTime && !isValidHHmm(endTime)) {
                    toast('Please enter a valid end time', 'error');
                    return;
                }
                dt = fromSchoolTime(`${date}T${time}:00`);
                if (endTime) {
                    endDt = fromSchoolTime(`${targetEndDate}T${endTime}:00`);
                } else if (hasEndDate && endDate) {
                    endDt = fromSchoolTime(`${targetEndDate}T23:59:59`);
                }
            } else if (scheduleMode === 'allDay') {
                dt = fromSchoolTime(`${date}T08:00:00`);
                endDt = fromSchoolTime(`${targetEndDate}T17:00:00`);
            } else {
                dt = fromSchoolTime(`${date}T00:00:00`);
                if (hasEndDate && endDate) {
                    endDt = fromSchoolTime(`${targetEndDate}T23:59:59`);
                }
            }

            if (endDt && endDt < dt) {
                toast('End date/time must be on or after the start date/time', 'error');
                return;
            }
            if (recurring && recurrenceEndDate && date && recurrenceEndDate < date) {
                toast('Repeat Until Date must be on or after the event start date', 'error');
                return;
            }

            const finalTags = eventTags.filter(
                t => !MARKER_TAGS.some(m => m.toLowerCase() === t.trim().toLowerCase())
            );
            if (scheduleMode === 'observance') finalTags.push(OBSERVANCE_TAG);
            if (scheduleMode === 'holiday') finalTags.push(NO_SCHOOL_TAG);

            let url = `${import.meta.env.VITE_API_URL}/api/events`;
            let method = 'POST';

            if (editingEvent) {
                let allFuture = false;
                if (editingEvent.recurring) {
                    allFuture = window.confirm('This is a recurring event series.\n\nClick OK to ALSO update ALL FUTURE occurrences.\nClick Cancel to ONLY update this specific date.');
                }
                url = `${import.meta.env.VITE_API_URL}/api/events/${editingEvent.id}?allFuture=${allFuture}`;
                method = 'PUT';
            }

            const r = await fetch(url, {
                method, headers: { 'Content-Type': 'application/json' }, credentials: 'include',
                body: JSON.stringify({
                    title: title.trim(),
                    date: dt.toISOString(),
                    endDate: endDt?.toISOString() || null,
                    recurrenceEndDate: recurring && recurrenceEndDate ? fromSchoolTime(`${recurrenceEndDate}T23:59:59`).toISOString() : null,
                    description: description.trim() ? description : null,
                    clubId: clubId || null,
                    recurring: recurring || null,
                    tags: finalTags,
                }),
            });
            if (r.ok) {
                toast(editingEvent ? 'Event updated!' : 'Event published!');
                resetEventForm();
                refreshData('all').catch(() => {});
            } else {
                const d = await r.json().catch(() => ({}));
                toast(d.error || 'Failed', 'error');
            }
        } catch { toast('Submission error', 'error'); }
        finally { setSubmitting(false); }
    };

    const handleDeleteEvent = async (event: EventItem) => {
        const confirmDelete = window.confirm('Are you sure you want to delete this event?');
        if (!confirmDelete) return;

        let allFuture = false;
        if (event.recurring) {
            allFuture = window.confirm('This is a recurring event series.\n\nClick OK to ALSO delete ALL FUTURE occurrences.\nClick Cancel to ONLY delete this specific date.');
        }

        try {
            const r = await fetch(`${import.meta.env.VITE_API_URL}/api/events/${event.id}?allFuture=${allFuture}`, { method: 'DELETE', credentials: 'include' });
            if (r.ok) {
                toast(allFuture ? 'Event series deleted' : 'Event deleted');
                if (editingEvent && (editingEvent.id === event.id || (allFuture && isSameRecurringSeries(event, editingEvent)))) {
                    resetEventForm();
                }
                refreshData('all').catch(() => {});
            } else {
                const d = await r.json().catch(() => ({}));
                toast(d.error || 'Failed to delete', 'error');
            }
        } catch {
            toast('Network error deleting event', 'error');
        }
    };

    const handleClubSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (submitting) return;
        if (!clubName.trim()) {
            toast('Please provide a club name', 'error');
            return;
        }
        if (!clubDesc.trim()) {
            toast('Please provide a club description', 'error');
            return;
        }
        const normalizedInsta = clubInsta.trim() ? normalizeSocialUrl(clubInsta, 'instagram') : null;
        if (clubInsta.trim() && !normalizedInsta) {
            toast('Invalid Instagram URL or handle (e.g. @handle or https://instagram.com/...)', 'error');
            return;
        }
        const normalizedDiscord = clubDiscord.trim() ? normalizeSocialUrl(clubDiscord, 'discord') : null;
        if (clubDiscord.trim() && !normalizedDiscord) {
            toast('Invalid Discord invite URL or code (e.g. https://discord.gg/...)', 'error');
            return;
        }

        const finalCategory = (clubCategory === '__custom__' ? customCategory : clubCategory).trim();
        if (!finalCategory) {
            toast('Please select or enter a club category', 'error');
            return;
        }
        if (MARKER_TAGS.some(m => m.toLowerCase() === finalCategory.toLowerCase())) {
            toast(`"${finalCategory}" is a reserved schedule marker tag, not a club category`, 'error');
            return;
        }
        setSubmitting(true);
        const body = {
            name: clubName,
            category: finalCategory,
            description: clubDesc,
            instagram: normalizedInsta,
            discord: normalizedDiscord,
            imageUrl: clubImageUrl || null,
            isFeatured: clubIsFeatured
        };

        try {
            const url = editingClub
                ? `${import.meta.env.VITE_API_URL}/api/clubs/${editingClub.id}`
                : `${import.meta.env.VITE_API_URL}/api/clubs`;
            const r = await fetch(url, {
                method: editingClub ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' }, credentials: 'include',
                body: JSON.stringify(body),
            });
            if (r.ok) {
                toast(editingClub ? 'Club updated!' : 'Club created!');
                resetClubForm();
                refreshData('all').catch(() => {});
            } else {
                const d = await r.json().catch(() => ({}));
                toast(d.error || 'Failed', 'error');
            }
        } catch { toast('Submission error', 'error'); }
        finally { setSubmitting(false); }
    };

    const handleToggleFeatured = async (clubId: string) => {
        try {
            const r = await fetch(`${import.meta.env.VITE_API_URL}/api/clubs/${clubId}/feature`, {
                method: 'PUT',
                credentials: 'include',
            });
            if (r.ok) {
                const updated = await r.json();
                toast(updated.isFeatured ? 'Club pinned to Featured!' : 'Club removed from Featured');
                await refreshData('all');
            } else {
                toast('Failed to update featured status', 'error');
            }
        } catch {
            toast('Network error', 'error');
        }
    };

    const handleDeleteClub = async (id: string) => {
        if (!window.confirm('Delete this club and all its events?')) return;
        try {
            const r = await fetch(`${import.meta.env.VITE_API_URL}/api/clubs/${id}`, { method: 'DELETE', credentials: 'include' });
            if (r.ok) {
                toast('Club deleted');
                if (editingClub?.id === id) {
                    resetClubForm();
                }
                if (editingEvent?.clubId === id) {
                    resetEventForm();
                }
                refreshData('all').catch(() => {});
            } else {
                const d = await r.json().catch(() => ({}));
                toast(d.error || 'Failed to delete', 'error');
            }
        } catch {
            toast('Network error deleting club', 'error');
        }
    };

    const handleDeleteCategory = async (category: string) => {
        if (!window.confirm(`Delete category "${category}" AND all its clubs and events? This cannot be undone.`)) return;
        try {
            const r = await fetch(`${import.meta.env.VITE_API_URL}/api/categories/${encodeURIComponent(category)}`, { method: 'DELETE', credentials: 'include' });
            if (r.ok) {
                toast('Category deleted');
                if (editingClub && editingClub.category === category) {
                    resetClubForm();
                } else if (clubCategory === category) {
                    setClubCategory('');
                }
                const editingEventCategory = editingEvent?.club?.category
                    || clubs.find(c => c.id === editingEvent?.clubId)?.category;
                if (editingEvent && editingEventCategory === category) {
                    resetEventForm();
                }
                setEventTags(prev => prev.filter(t => t !== category));
                if (eventCategoryFilter === category) {
                    setEventCategoryFilter('');
                }
                if (clubCategoryFilter === category) {
                    setClubCategoryFilter('');
                }
                refreshData('all').catch(() => {});
            } else {
                const d = await r.json().catch(() => ({}));
                toast(d.error || 'Failed to delete category', 'error');
            }
        } catch {
            toast('Network error deleting category', 'error');
        }
    };

    const handleUpdateCategoryColor = async (categoryName: string, color: string) => {
        try {
            const r = await fetch(`${import.meta.env.VITE_API_URL}/api/categories/${encodeURIComponent(categoryName)}/color`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ color })
            });
            if (r.ok) {
                toast('Category color updated');
                refreshData('categories').catch(() => {});
            } else {
                const d = await r.json().catch(() => ({}));
                toast(d.error || 'Failed to update color', 'error');
            }
        } catch {
            toast('Network error updating color', 'error');
        }
    };

    const populateEventForm = (event: EventItem, asDuplicate = false) => {
        setEditingEvent(asDuplicate ? null : event);
        setFormSessionKey(k => k + 1);
        setTitle(event.title);
        setDescription(event.description || '');
        setClubId(event.clubId || '');
        setRecurring(event.recurring || '');
        setEventTags(event.tags || []);

        const d = toSchoolTime(event.date);
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        const startDateString = `${yyyy}-${mm}-${dd}`;
        setDate(startDateString);

        const hours = d.getHours();
        const minutes = d.getMinutes();
        const ed = event.endDate ? toSchoolTime(event.endDate) : null;

        const detectedMode: ScheduleMode = detectScheduleMode(event.date, event.endDate, event.tags);
        if (detectedMode === 'holiday' || detectedMode === 'observance') {
            setTime('15:00');
        } else if (detectedMode === 'allDay') {
            setTime('08:00');
        } else {
            setTime(`${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`);
        }
        setScheduleMode(detectedMode);

        // For recurring events, determine the series cutoff date (Repeat Until Date)
        if (event.recurring) {
            const seriesEvents = events
                .filter(e => isSameRecurringSeries(event, e))
                .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

            const lastInSeries = seriesEvents[seriesEvents.length - 1];
            if (lastInSeries && seriesEvents.length > 1) {
                const ld = toSchoolTime(lastInSeries.date);
                setRecurrenceEndDate(`${ld.getFullYear()}-${String(ld.getMonth() + 1).padStart(2, '0')}-${String(ld.getDate()).padStart(2, '0')}`);
            } else {
                setRecurrenceEndDate('');
            }
        } else {
            setRecurrenceEndDate('');
        }

        if (ed) {
            const eYyyy = ed.getFullYear();
            const eMm = String(ed.getMonth() + 1).padStart(2, '0');
            const eDd = String(ed.getDate()).padStart(2, '0');
            const endDateString = `${eYyyy}-${eMm}-${eDd}`;
            const sameDay = endDateString === startDateString;
            const eHours = ed.getHours();
            const eMinutes = ed.getMinutes();

            if (detectedMode === 'timed') {
                const isImplicitEndOfDay = (eHours === 23 && eMinutes === 59) || (sameDay && eHours === 0 && eMinutes === 0);
                setEndTime(isImplicitEndOfDay ? '' : `${String(eHours).padStart(2, '0')}:${String(eMinutes).padStart(2, '0')}`);
                setHasEndDate(!sameDay);
                setEndDate(!sameDay ? endDateString : '');
            } else {
                setEndTime('');
                setHasEndDate(!sameDay);
                setEndDate(!sameDay ? endDateString : '');
            }
        } else {
            setHasEndDate(false);
            setEndDate('');
            setEndTime('');
        }

        eventFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (asDuplicate) {
            toast('Event copied to form — pick a new date and publish');
        }
    };

    const startEditEvent = (event: EventItem) => populateEventForm(event, false);

    const duplicateEvent = (event: EventItem) => populateEventForm(event, true);

    const resetEventForm = () => {
        setEditingEvent(null);
        setFormSessionKey(k => k + 1);
        setTitle('');
        setDescription('');
        setClubId('');
        setRecurring('');
        setRecurrenceEndDate('');
        setEventTags([]);
        setDate('');
        setScheduleMode('timed');
        setTime('15:00');
        setHasEndDate(false);
        setEndDate('');
        setEndTime('');
    };

    const startEditClub = (club: Club) => {
        setEditingClub(club);
        setClubName(club.name);
        setClubCategory(club.category);
        setCustomCategory('');
        setClubDesc(club.description || '');
        setClubInsta(club.instagram || '');
        setClubDiscord(club.discord || '');
        setClubImageUrl(club.imageUrl || '');
        setClubIsFeatured(Boolean(club.isFeatured));
    };

    const resetClubForm = () => {
        setEditingClub(null);
        setClubName(''); setClubCategory(''); setClubDesc('');
        setClubInsta(''); setClubDiscord(''); setCustomCategory(''); setClubImageUrl('');
        setClubIsFeatured(false);
        closeCropModal();
    };

    const handleFileSelect = (file: File) => {
        if (!file.type.startsWith('image/')) {
            toast('Please select a valid image file (PNG, JPG, or WEBP)', 'error');
            return;
        }
        if (cropFileUrl) URL.revokeObjectURL(cropFileUrl);
        setCropFile(file);
        setCropFileUrl(URL.createObjectURL(file));
    };

    const cropFileUrlRef = useRef<string | null>(null);
    cropFileUrlRef.current = cropFileUrl;

    useEffect(() => () => {
        if (cropFileUrlRef.current) URL.revokeObjectURL(cropFileUrlRef.current);
    }, []);

    const closeCropModal = () => {
        if (cropFileUrl) URL.revokeObjectURL(cropFileUrl);
        setCropFileUrl(null);
        setCropFile(null);
    };

    const handleConfirmCrop = async (croppedAreaPixels: { x: number; y: number; width: number; height: number }, rotation: number) => {
        if (!cropFileUrl || !croppedAreaPixels) return;

        try {
            setUploading(true);
            const croppedFile = await getCroppedImg(cropFileUrl, croppedAreaPixels, rotation);
            if (!croppedFile) throw new Error('Failed to crop image');

            closeCropModal();
            await handleImageUpload(croppedFile);
        } catch {
            toast('Failed to crop image', 'error');
            setUploading(false);
        }
    };

    const handleUseOriginal = async () => {
        if (!cropFile) return;
        const file = cropFile;
        closeCropModal();
        await handleImageUpload(file);
    };

    const handleImageUpload = async (file: File) => {
        setUploading(true);
        const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
        const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;

        try {
            const formData = new FormData();
            formData.append('file', file);
            formData.append('upload_preset', uploadPreset);
            const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
                method: 'POST', body: formData,
            });
            const data = await res.json();
            if (data.secure_url) {
                setClubImageUrl(data.secure_url);
                toast('Image uploaded!');
            } else {
                toast(`Upload failed: ${data.error?.message || 'Unknown error'}`, 'error');
            }
        } catch {
            toast('Upload error', 'error');
        } finally {
            setUploading(false);
        }
    };

    const handleLogout = async () => {
        try {
            await fetch(`${import.meta.env.VITE_API_URL}/api/auth/logout`, { method: 'POST', credentials: 'include' });
        } catch {
            // Still redirect to login screen even if network call fails
        }
        navigate('/admin');
    };

    const tabStyle = (active: boolean): React.CSSProperties => ({
        padding: isMobile ? '10px 14px' : '12px 26px', borderRadius: 'var(--radius-pill)', fontWeight: 800,
        fontFamily: 'var(--font-display)', fontSize: isMobile ? '0.82rem' : '0.88rem', cursor: 'pointer', border: 'none',
        transition: 'all 0.25s ease',
        background: active ? 'var(--bcss-red)' : 'transparent',
        color: active ? '#FFF' : 'var(--text-secondary)',
        whiteSpace: 'nowrap',
    });

    const normalizedInstaPreview = clubInsta.trim() ? normalizeSocialUrl(clubInsta, 'instagram') : null;
    const isInstaInvalid = Boolean(clubInsta.trim() && !normalizedInstaPreview);
    const normalizedDiscordPreview = clubDiscord.trim() ? normalizeSocialUrl(clubDiscord, 'discord') : null;
    const isDiscordInvalid = Boolean(clubDiscord.trim() && !normalizedDiscordPreview);

    const toggleEventTag = (tagName: string) => {
        if (eventTags.includes(tagName)) {
            setEventTags(eventTags.filter(t => t !== tagName));
        } else {
            setEventTags([...eventTags, tagName]);
        }
    };

    return (
        <div style={{ animation: 'fadeUp 0.4s ease both' }}>
            <Helmet>
                <title>Admin Dashboard | BCSS Calendar</title>
            </Helmet>
            
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '28px', flexWrap: 'wrap', gap: '16px' }}>
                <div>
                    <h1 style={{ fontSize: 'clamp(1.75rem, 3.5vw, 2.5rem)', fontFamily: 'var(--font-display)', fontWeight: 900, letterSpacing: '-0.03em', color: 'var(--text-main)' }}>
                        Admin Control Dashboard
                    </h1>
                    <p style={{ color: 'var(--text-secondary)', fontSize: '1rem', marginTop: '4px' }}>
                        Manage Burnaby Central events and student clubs.
                    </p>
                </div>
                <button onClick={handleLogout} className="btn btn-outline" style={{ gap: '8px' }}>
                    <LogOut size={16} /> Sign Out
                </button>
            </div>

            {isUnrecognizedTimeZone() && (
                <div style={{
                    display: 'flex', alignItems: 'center', gap: '10px',
                    background: '#FEF3C7', border: '1px solid #F59E0B', borderRadius: 'var(--radius-md)',
                    padding: '12px 16px', marginBottom: '20px', color: '#92400E',
                    fontSize: '0.85rem', fontWeight: 600,
                }}>
                    <AlertTriangle size={18} style={{ flexShrink: 0 }} />
                    <span>
                        Your browser doesn't recognize this device's timezone ({Intl.DateTimeFormat().resolvedOptions().timeZone || 'unknown'}).
                        This calendar always displays Burnaby school time, so events are unaffected — but other
                        apps may show wrong times until your browser/OS updates (BC moved to year-round
                        "Pacific Time", UTC−7).
                    </span>
                </div>
            )}

            {/* Tabs */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '28px', background: '#FFFFFF', border: '1px solid var(--border)', borderRadius: 'var(--radius-pill)', padding: '6px', width: 'fit-content', maxWidth: '100%' }}>
                <button onClick={() => setTab('events')} style={tabStyle(tab === 'events')}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}><CalIcon size={16} /> Manage Events</span>
                </button>
                <button onClick={() => setTab('clubs')} style={tabStyle(tab === 'clubs')}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}><Users size={16} /> Clubs & Categories</span>
                </button>
            </div>

            {/* Event Tab */}
            {tab === 'events' && (
                <div ref={eventFormRef} className="card" style={{ padding: isMobile ? '20px 16px' : '36px', animation: 'fadeUp 0.3s ease both', background: '#FFFFFF' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '28px', paddingBottom: '18px', borderBottom: '1px solid var(--border)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                            {editingEvent ? <Edit3 size={24} style={{ color: 'var(--bcss-red)' }} /> : <PlusCircle size={24} style={{ color: 'var(--bcss-red)' }} />}
                            <h2 style={{ fontSize: '1.4rem', fontFamily: 'var(--font-display)', fontWeight: 800, margin: 0, color: 'var(--text-main)' }}>
                                {editingEvent ? 'Edit Scheduled Event' : 'Create New School Event'}
                            </h2>
                        </div>
                        {editingEvent && (
                            <button type="button" onClick={resetEventForm} className="btn btn-ghost" style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}>
                                <X size={16} /> Clear Selection
                            </button>
                        )}
                    </div>
                    <form onSubmit={handleEventSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '20px' }}>
                            <div><label className="label">Event Title *</label><input required className="input" placeholder="e.g. Winter Spirit Assembly" value={title} onChange={e => setTitle(e.target.value)} /></div>
                            <div><label className="label">Hosting Club / Organization</label>
                                <select className="input" value={clubId} onChange={e => setClubId(e.target.value)}>
                                    <option value="">None (Burnaby Central Event)</option>
                                    {clubs.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                </select>
                            </div>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, minmax(0, 1fr))', gap: '20px' }}>
                            <div><label className="label">Date *</label><input required type="date" className="input" value={date} onChange={e => setDate(e.target.value)} /></div>
                            <div>
                                <label className="label">Schedule</label>
                                <select className="input" value={scheduleMode} onChange={e => setScheduleMode(e.target.value as ScheduleMode)}>
                                    <option value="timed">Specific time</option>
                                    <option value="allDay">All Day (8 AM – 5 PM)</option>
                                    <option value="observance">Observed Day (school open)</option>
                                    <option value="holiday">No School (holiday)</option>
                                </select>
                            </div>
                            <div><label className="label">Recurrence</label>
                                <select className="input" value={recurring} onChange={e => setRecurring(e.target.value)}>
                                    <option value="">None (One-time)</option>
                                    <option value="weekly">Weekly</option>
                                    <option value="biweekly">Bi-weekly (Every 2 weeks)</option>
                                    <option value="monthly">Monthly</option>
                                </select>
                            </div>
                        </div>

                        {scheduleMode === 'timed' ? (
                            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))', gap: '20px' }}>
                                <div style={{ minWidth: 0 }}>
                                    <label className="label">Start Time *</label>
                                    <TimeInput
                                        key={`start-${formSessionKey}`}
                                        required
                                        value={time}
                                        onChange={setTime}
                                        ariaLabel="Start Time"
                                    />
                                </div>
                                <div style={{ minWidth: 0 }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', marginBottom: '8px', gap: '8px' }}>
                                        <label className="label" style={{ marginBottom: 0 }}>End Time (Optional)</label>
                                        {isValidHHmm(time) && (
                                            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                                                {DURATION_OPTIONS.map(opt => {
                                                    const target = addMinutesToTime(time, opt.minutes);
                                                    if (!target) return null;
                                                    const active = endTime === target;
                                                    return (
                                                        <button
                                                            key={opt.label}
                                                            type="button"
                                                            onClick={() => { setEndTime(target); setEndTimeRevision(r => r + 1); }}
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
                                        key={`end-${formSessionKey}-${endTimeRevision}`}
                                        value={endTime}
                                        onChange={setEndTime}
                                        referenceStartTime={hasEndDate ? undefined : time}
                                        allowClear
                                        placeholder="Optional (e.g. 4:30)"
                                        ariaLabel="End Time"
                                    />
                                </div>
                            </div>
                        ) : (
                            <div className="input" style={{ color: 'var(--text-muted)', cursor: 'default', background: 'var(--bg-secondary)' }}>
                                {scheduleMode === 'allDay' ? '8:00 AM – 5:00 PM' : scheduleMode === 'holiday' ? 'All day · no school' : 'All day · school open'}
                            </div>
                        )}

                        {recurring && (
                            <div style={{ animation: 'fadeUp 0.2s ease both', background: 'rgba(255, 46, 84, 0.04)', border: '1px solid rgba(255, 46, 84, 0.18)', borderRadius: 'var(--radius-md)', padding: '16px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                <label className="label" style={{ color: 'var(--bcss-red)' }}>Repeat Until Date (Recurrence End Date)</label>
                                <input 
                                    type="date" 
                                    className="input" 
                                    value={recurrenceEndDate} 
                                    min={date || undefined}
                                    onChange={e => setRecurrenceEndDate(e.target.value)} 
                                />
                                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                                    Optional: Recurrence will automatically generate on this schedule until this date. On the live calendar, only the single next upcoming date is shown until it passes.
                                </span>
                            </div>
                        )}

                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '4px' }}>
                            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                                <input
                                    type="checkbox"
                                    checked={hasEndDate}
                                    onChange={e => {
                                        setHasEndDate(e.target.checked);
                                        if (!e.target.checked) setEndDate('');
                                    }}
                                    style={{ accentColor: 'var(--bcss-red)', width: '16px', height: '16px' }}
                                />
                                Multi-day event (different end date)
                            </label>
                        </div>

                        {hasEndDate && (
                            <div style={{ animation: 'fadeUp 0.2s ease both' }}>
                                <label className="label">End Date *</label>
                                <input required type="date" className="input" value={endDate} min={date || undefined} onChange={e => setEndDate(e.target.value)} />
                            </div>
                        )}

                        <div>
                            <label className="label">Event Categories / Tags</label>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', padding: '12px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                                {categories.length === 0 && <span style={{ fontSize: '0.88rem', color: 'var(--text-muted)' }}>No categories available yet. Add some in the Clubs tab.</span>}
                                {categories.filter(cat => !MARKER_TAGS.some(m => m.toLowerCase() === cat.name.trim().toLowerCase())).map(cat => (
                                    <button
                                        key={cat.name} type="button"
                                        onClick={() => toggleEventTag(cat.name)}
                                        className="pill"
                                        style={{
                                            padding: '6px 14px', fontSize: '0.78rem', border: 'none', cursor: 'pointer',
                                            background: eventTags.includes(cat.name) ? cat.color : 'var(--border)',
                                            color: eventTags.includes(cat.name) ? '#fff' : 'var(--text-secondary)',
                                            transition: 'all 0.2s ease',
                                        }}
                                    >
                                        {cat.name}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <DescriptionEditor
                            label="Event Details / Description"
                            value={description}
                            onChange={setDescription}
                            placeholder="Add room location, instructions, or links (e.g. https://forms.gle/...)"
                            rows={3}
                        />

                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '8px' }}>
                            <button type="button" onClick={resetEventForm} className="btn btn-ghost">Cancel</button>
                            <button type="submit" disabled={submitting} className="btn btn-red" style={{ paddingInline: '36px' }}>
                                {submitting ? 'Saving...' : (editingEvent ? 'Update Event' : 'Publish Event')}
                            </button>
                        </div>
                    </form>

                    {(() => {
                        const now = new Date();
                        const isUpcomingEvent = (e: EventItem): boolean => {
                            const start = new Date(e.date);
                            const end = e.endDate ? new Date(e.endDate) : null;
                            if (isAllDayEvent(start, end)) {
                                return endOfSchoolDay(end ?? start) >= now;
                            }
                            if (end) {
                                return end >= now;
                            }
                            const oneHourLater = new Date(start.getTime() + 60 * 60 * 1000);
                            return oneHourLater >= now;
                        };

                        const baseEvents = filterRecurringEvents(events);
                        const upcomingCount = baseEvents.filter(isUpcomingEvent).length;
                        const pastCount = baseEvents.length - upcomingCount;
                        const preFilteredEvents = baseEvents
                            .filter(e => {
                                if (eventTimeFilter === 'upcoming' && !isUpcomingEvent(e)) return false;
                                if (eventTimeFilter === 'past' && isUpcomingEvent(e)) return false;

                                if (eventCategoryFilter) {
                                    const catLower = eventCategoryFilter.toLowerCase();
                                    const clubCatMatch = e.club?.category?.toLowerCase().trim() === catLower;
                                    const tagMatch = e.tags?.some(t => {
                                        const normalizedTag = t.trim().toLowerCase() === 'holiday' ? OBSERVANCE_TAG.toLowerCase() : t.trim().toLowerCase();
                                        return normalizedTag === catLower;
                                    });
                                    if (!clubCatMatch && !tagMatch) return false;
                                }
                                return true;
                            })
                            .sort((a, b) => {
                                const tA = new Date(a.date).getTime();
                                const tB = new Date(b.date).getTime();
                                return eventTimeFilter === 'upcoming' ? tA - tB : tB - tA;
                            });

                        const filteredEvents = rankAndFilter(preFilteredEvents, eventSearch, e => {
                            let dateKeywords = '';
                            try {
                                dateKeywords = format(toSchoolTime(e.date), 'MMMM MMM d yyyy EEEE EEE');
                            } catch {
                                dateKeywords = '';
                            }
                            return [
                                { text: e.title, weight: 5 },
                                { text: e.club?.name || 'Burnaby Central School Event', weight: 3.5 },
                                { text: e.club?.category, weight: 2.5 },
                                { text: (e.tags || []).join(' '), weight: 2.5 },
                                { text: e.recurring, weight: 1.5 },
                                { text: dateKeywords, weight: 1.5 },
                                { text: e.description, weight: 1 },
                            ];
                        });

                        const getEventCategoryColor = (event: EventItem) => {
                            if (event.tags && event.tags.length > 0) {
                                for (const tag of event.tags) {
                                    const lower = tag.trim().toLowerCase();
                                    if (lower === 'school event') continue;
                                    const markerOrCatColor = getTagPillColor(tag, categories, '');
                                    if (markerOrCatColor) return markerOrCatColor;
                                }
                            }
                            const clubCat = event.club?.category?.trim().toLowerCase();
                            if (clubCat) {
                                const matched = categories.find(c => c.name.trim().toLowerCase() === clubCat);
                                if (matched) return matched.color;
                            }
                            return '#0F172A';
                        };

                        const listHeading = eventTimeFilter === 'upcoming'
                            ? 'Upcoming Scheduled Events'
                            : eventTimeFilter === 'past'
                                ? 'Past Scheduled Events'
                                : 'All Scheduled Events';

                        return (
                            <div style={{ marginTop: '44px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: '16px', paddingBottom: '14px', borderBottom: '1px solid var(--border)' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                        <CalIcon size={20} style={{ color: 'var(--bcss-red)' }} />
                                        <h2 style={{ fontSize: '1.25rem', fontFamily: 'var(--font-display)', fontWeight: 800, margin: 0, color: 'var(--text-main)' }}>
                                            {listHeading} ({filteredEvents.length})
                                        </h2>
                                        {loadingArchived && (
                                            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                                                Loading archived events...
                                            </span>
                                        )}
                                    </div>
                                    <div style={{ display: 'flex', gap: '4px', background: 'var(--bg-secondary)', padding: '4px', borderRadius: 'var(--radius-pill)', border: '1px solid var(--border)' }}>
                                        {([
                                            { id: 'upcoming', label: `Upcoming (${upcomingCount})` },
                                            { id: 'past', label: `Past (${pastCount + (!archivedLoaded ? archivedEventCount : 0)})` },
                                            { id: 'all', label: `All (${baseEvents.length + (!archivedLoaded ? archivedEventCount : 0)})` },
                                        ] as const).map(opt => (
                                            <button
                                                key={opt.id}
                                                type="button"
                                                onClick={() => setEventTimeFilter(opt.id)}
                                                style={{
                                                    padding: '6px 14px',
                                                    borderRadius: 'var(--radius-pill)',
                                                    border: 'none',
                                                    cursor: 'pointer',
                                                    fontSize: '0.78rem',
                                                    fontWeight: 700,
                                                    fontFamily: 'var(--font-display)',
                                                    background: eventTimeFilter === opt.id ? 'var(--bcss-red)' : 'transparent',
                                                    color: eventTimeFilter === opt.id ? '#FFFFFF' : 'var(--text-secondary)',
                                                    transition: 'all 0.15s ease',
                                                }}
                                            >
                                                {opt.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 220px', gap: '12px', marginBottom: '16px' }}>
                                    <div style={{ position: 'relative' }}>
                                        <Search size={16} style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
                                        <input
                                            type="text"
                                            className="input"
                                            placeholder="Search events by title, club, tag, or description..."
                                            value={eventSearch}
                                            onChange={e => setEventSearch(e.target.value)}
                                            style={{ paddingLeft: '40px', paddingRight: eventSearch ? '36px' : '16px' }}
                                        />
                                        {eventSearch && (
                                            <button
                                                type="button"
                                                onClick={() => setEventSearch('')}
                                                aria-label="Clear event search"
                                                style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '4px', display: 'flex' }}
                                            >
                                                <X size={15} />
                                            </button>
                                        )}
                                    </div>
                                    <select
                                        className="input"
                                        aria-label="Filter events by category"
                                        value={eventCategoryFilter}
                                        onChange={e => setEventCategoryFilter(e.target.value)}
                                    >
                                        <option value="">All Categories</option>
                                        {categories.filter(c => !MARKER_TAGS.some(m => m.toLowerCase() === c.name.trim().toLowerCase())).map(c => (
                                            <option key={c.name} value={c.name}>{c.name}</option>
                                        ))}
                                        <option value={NO_SCHOOL_TAG}>{NO_SCHOOL_TAG}</option>
                                        <option value={OBSERVANCE_TAG}>{OBSERVANCE_TAG}</option>
                                    </select>
                                </div>

                                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: '420px', overflowY: 'auto', paddingRight: '4px' }}>
                                    {filteredEvents.map((event, idx) => {
                                        const d = toSchoolTime(event.date);
                                        const categoryColor = getEventCategoryColor(event);
                                        const isPast = !isUpcomingEvent(event);
                                        return (
                                            <div
                                                key={event.id || idx}
                                                className="card card-hover"
                                                style={{
                                                    padding: '16px 20px',
                                                    display: 'flex',
                                                    flexWrap: 'wrap',
                                                    justifyContent: 'space-between',
                                                    alignItems: 'center',
                                                    gap: '12px',
                                                    borderLeft: `4px solid ${categoryColor}`,
                                                    background: '#FFFFFF',
                                                    opacity: isPast ? 0.88 : 1,
                                                }}
                                            >
                                                <div style={{ flex: 1, minWidth: 0 }}>
                                                    <div style={{ fontWeight: 800, fontSize: '1.05rem', fontFamily: 'var(--font-display)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', color: 'var(--text-main)' }}>
                                                        <span style={{ overflowWrap: 'anywhere' }}>{event.title}</span>
                                                        {isPast && (
                                                            <span style={{
                                                                fontSize: '0.68rem',
                                                                padding: '2px 8px',
                                                                background: 'var(--bg-secondary)',
                                                                color: 'var(--text-muted)',
                                                                border: '1px solid var(--border)',
                                                                borderRadius: 'var(--radius-pill)',
                                                                fontWeight: 700,
                                                                textTransform: 'uppercase',
                                                            }}>Past</span>
                                                        )}
                                                        {event.tags && event.tags.length > 0 && (
                                                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                                                {event.tags.map((t: string) => {
                                                                    const tagColor = getTagPillColor(t, categories);
                                                                    return (
                                                                        <span key={t} style={{
                                                                            fontSize: '0.68rem',
                                                                            padding: '3px 10px',
                                                                            background: tagColor,
                                                                            color: '#FFFFFF',
                                                                            borderRadius: 'var(--radius-pill)',
                                                                            maxWidth: '100%',
                                                                            overflowWrap: 'anywhere',
                                                                            fontWeight: 800,
                                                                            fontFamily: 'var(--font-display)',
                                                                            textTransform: 'uppercase'
                                                                        }}>{t}</span>
                                                                    );
                                                                })}
                                                            </div>
                                                        )}
                                                    </div>
                                                    <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '4px', wordBreak: 'break-word' }}>
                                                        {d.toLocaleDateString()} · {formatEventTime(event.date, event.endDate, event.tags)} · <span style={{ color: 'var(--text-main)', fontWeight: 600 }}>{event.club?.name || 'Burnaby Central'}</span>
                                                    </div>
                                                </div>
                                                <div style={{ display: 'flex', gap: '6px' }}>
                                                    <button type="button" onClick={() => duplicateEvent(event)} className="btn btn-ghost" style={{ padding: '8px', color: 'var(--text-secondary)' }} title="Duplicate Event">
                                                        <Copy size={16} />
                                                    </button>
                                                    <button type="button" onClick={() => startEditEvent(event)} className="btn btn-ghost" style={{ padding: '8px', color: 'var(--text-secondary)' }} title="Edit Event">
                                                        <Edit3 size={16} />
                                                    </button>
                                                    <button type="button" onClick={() => handleDeleteEvent(event)} className="btn btn-ghost" style={{ padding: '8px', color: 'var(--bcss-red)' }} title="Delete Event">
                                                        <Trash2 size={16} />
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                    {filteredEvents.length === 0 && (
                                        <div className="card" style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
                                            <div>
                                                {eventSearch || eventCategoryFilter
                                                    ? 'No events match your current search or category filter.'
                                                    : eventTimeFilter === 'past'
                                                        ? 'No past events recorded.'
                                                        : 'No upcoming events scheduled'}
                                            </div>
                                            {(eventSearch || eventCategoryFilter) && (
                                                <button
                                                    type="button"
                                                    onClick={() => { setEventSearch(''); setEventCategoryFilter(''); }}
                                                    className="btn btn-outline"
                                                    style={{ marginTop: '14px', fontSize: '0.84rem', padding: '8px 16px' }}
                                                >
                                                    Reset search &amp; filters
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })()}
                </div>
            )}

            {/* Clubs & Categories Tab */}
            {tab === 'clubs' && (
                <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))', gap: '28px', animation: 'fadeUp 0.3s ease both' }}>
                    {/* Club Creation / Edit Form */}
                    <div className="card" style={{ padding: isMobile ? '20px 16px' : '32px', background: '#FFFFFF', minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '24px', paddingBottom: '16px', borderBottom: '1px solid var(--border)' }}>
                            {editingClub ? <Edit3 size={22} style={{ color: 'var(--bcss-red)' }} /> : <PlusCircle size={22} style={{ color: 'var(--bcss-red)' }} />}
                            <h2 style={{ fontSize: '1.25rem', fontFamily: 'var(--font-display)', fontWeight: 800, margin: 0, color: 'var(--text-main)' }}>
                                {editingClub ? 'Edit Club Profile' : 'Register New Club'}
                            </h2>
                            {editingClub && (
                                <button onClick={resetClubForm} className="btn btn-ghost" style={{ marginLeft: 'auto', padding: '6px' }}>
                                    <X size={18} />
                                </button>
                            )}
                        </div>

                        <form onSubmit={handleClubSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                            <div><label className="label">Club Name *</label><input required className="input" placeholder="e.g. Robotics Club" value={clubName} onChange={e => setClubName(e.target.value)} /></div>
                            <div>
                                <label className="label">Category *</label>
                                <select required className="input" value={clubCategory} onChange={e => setClubCategory(e.target.value)}>
                                    <option value="">Select category...</option>
                                    {categories.filter(c => !MARKER_TAGS.some(m => m.toLowerCase() === c.name.trim().toLowerCase())).map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
                                    <option value="__custom__">+ Add New Category</option>
                                </select>
                            </div>
                            {clubCategory === '__custom__' && (
                                <div style={{ animation: 'fadeUp 0.2s ease both' }}>
                                    <label className="label">New Category Name *</label>
                                    <input required className="input" placeholder="e.g. STEM, Athletics" value={customCategory} onChange={e => setCustomCategory(e.target.value)} />
                                </div>
                            )}

                            <div><label className="label">Description *</label><textarea required className="input" rows={3} style={{ resize: 'vertical' }} placeholder="Overview of the club's mission and activities..." value={clubDesc} onChange={e => setClubDesc(e.target.value)} /></div>
                            
                            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '16px' }}>
                                <div>
                                    <label className="label">Instagram Link or Handle</label>
                                    <input
                                        className="input"
                                        placeholder="@handle or URL"
                                        value={clubInsta}
                                        onChange={e => setClubInsta(e.target.value)}
                                        style={isInstaInvalid ? { borderColor: 'var(--bcss-red)' } : undefined}
                                    />
                                    {isInstaInvalid && (
                                        <div style={{ fontSize: '0.75rem', color: 'var(--bcss-red)', fontWeight: 600, marginTop: '4px' }}>
                                            Invalid Instagram handle or URL
                                        </div>
                                    )}
                                    {normalizedInstaPreview && normalizedInstaPreview !== clubInsta.trim() && (
                                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px', wordBreak: 'break-all' }}>
                                            Saves as: {normalizedInstaPreview}
                                        </div>
                                    )}
                                </div>
                                <div>
                                    <label className="label">Discord Invite</label>
                                    <input
                                        className="input"
                                        placeholder="discord.gg/... or code"
                                        value={clubDiscord}
                                        onChange={e => setClubDiscord(e.target.value)}
                                        style={isDiscordInvalid ? { borderColor: 'var(--bcss-red)' } : undefined}
                                    />
                                    {isDiscordInvalid && (
                                        <div style={{ fontSize: '0.75rem', color: 'var(--bcss-red)', fontWeight: 600, marginTop: '4px' }}>
                                            Invalid Discord invite URL or code
                                        </div>
                                    )}
                                    {normalizedDiscordPreview && normalizedDiscordPreview !== clubDiscord.trim() && (
                                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px', wordBreak: 'break-all' }}>
                                            Saves as: {normalizedDiscordPreview}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Image Upload */}
                            <div>
                                <label className="label">Club Banner / Image</label>
                                {clubImageUrl ? (
                                    <div style={{ position: 'relative', borderRadius: 'var(--radius-md)', overflow: 'hidden', marginTop: '8px', border: '1px solid var(--border)', background: 'var(--bg-secondary)', width: '100%', maxWidth: '360px', aspectRatio: '3 / 2' }}>
                                        <img src={clubImageUrl} alt="Club Banner Preview" style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'top center', display: 'block' }} />
                                        <button type="button" aria-label="Remove club image" onClick={() => setClubImageUrl('')} style={{
                                            position: 'absolute', top: '10px', right: '10px',
                                            background: 'rgba(15,23,42,0.85)', border: '1px solid rgba(255,255,255,0.2)', borderRadius: '50%',
                                            width: '30px', height: '30px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                            cursor: 'pointer', color: '#fff',
                                        }}>
                                            <X size={16} />
                                        </button>
                                    </div>
                                ) : (
                                    <label style={{
                                        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                                        border: '2px dashed var(--border-strong)', borderRadius: 'var(--radius-md)',
                                        padding: '28px', cursor: 'pointer', marginTop: '8px',
                                        transition: 'all 0.25s ease', background: 'var(--bg-secondary)',
                                    }}
                                        onDragOver={e => { e.preventDefault(); e.currentTarget.style.borderColor = 'var(--bcss-red)'; }}
                                        onDragLeave={e => { e.currentTarget.style.borderColor = 'var(--border-strong)'; }}
                                        onDrop={e => { e.preventDefault(); e.currentTarget.style.borderColor = 'var(--border-strong)'; const f = e.dataTransfer.files[0]; if (f) handleFileSelect(f); }}
                                    >
                                        {uploading ? (
                                            <Loader2 size={26} style={{ color: 'var(--bcss-red)', animation: 'spin 1s linear infinite' }} />
                                        ) : (
                                            <>
                                                <ImagePlus size={28} style={{ color: 'var(--bcss-red)', marginBottom: '10px' }} />
                                                <span style={{ fontSize: '0.88rem', color: 'var(--text-main)', fontWeight: 700 }}>Upload Banner Image</span>
                                                <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '4px' }}>PNG, JPG or WEBP (3:2 banner)</span>
                                            </>
                                        )}
                                        <input type="file" accept="image/*" style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) handleFileSelect(f); }} />
                                    </label>
                                )}
                            </div>

                            <div style={{ padding: '12px 16px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                                <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-main)' }}>
                                    <input 
                                        type="checkbox" 
                                        checked={clubIsFeatured} 
                                        onChange={e => setClubIsFeatured(e.target.checked)} 
                                        style={{ accentColor: 'var(--bcss-red)', width: '18px', height: '18px', cursor: 'pointer' }} 
                                    />
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <Star size={16} fill={clubIsFeatured ? '#F59E0B' : 'none'} style={{ color: clubIsFeatured ? '#F59E0B' : 'var(--text-muted)' }} />
                                        <span>Feature on Dashboard Home Page</span>
                                    </div>
                                </label>
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '8px' }}>
                                {editingClub && <button type="button" onClick={resetClubForm} className="btn btn-ghost">Cancel</button>}
                                <button type="submit" disabled={submitting} className="btn btn-red" style={{ paddingInline: '32px' }}>
                                    {submitting ? 'Saving...' : editingClub ? 'Update Club' : 'Create Club'}
                                </button>
                            </div>
                        </form>
                    </div>

                    {/* Crop Modal */}
                    {cropFileUrl && (
                        <ImageCropModal
                            imageUrl={cropFileUrl}
                            uploading={uploading}
                            onCancel={closeCropModal}
                            onConfirm={handleConfirmCrop}
                            onUseOriginal={handleUseOriginal}
                        />
                    )}

                    {/* Content Lists */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '32px', minWidth: 0 }}>
                        {/* Club List */}
                        {(() => {
                            const categoryFilteredClubs = clubs.filter(club => {
                                if (clubCategoryFilter && club.category.toLowerCase().trim() !== clubCategoryFilter.toLowerCase().trim()) {
                                    return false;
                                }
                                return true;
                            });
                            const filteredClubs = rankAndFilter(categoryFilteredClubs, clubSearch, club => [
                                { text: club.name, weight: 5 },
                                { text: club.category, weight: 3 },
                                { text: club.description, weight: 1.5 },
                                { text: club.instagram, weight: 1.5 },
                                { text: club.discord, weight: 1.5 },
                            ]);

                            return (
                                <div>
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                            <Users size={20} style={{ color: 'var(--bcss-red)' }} />
                                            <h3 style={{ fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: '1.25rem', margin: 0, color: 'var(--text-main)' }}>
                                                Registered Clubs ({filteredClubs.length}{filteredClubs.length !== clubs.length ? ` of ${clubs.length}` : ''})
                                            </h3>
                                        </div>
                                        <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)', background: 'var(--bg-secondary)', padding: '4px 10px', borderRadius: 'var(--radius-pill)', border: '1px solid var(--border)' }}>
                                            ⭐ {clubs.filter(c => c.isFeatured).length} Featured
                                        </span>
                                    </div>
                                    <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : 'minmax(0, 1fr) 180px', gap: '10px', marginBottom: '14px' }}>
                                        <div style={{ position: 'relative' }}>
                                            <Search size={15} style={{ position: 'absolute', left: '13px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
                                            <input
                                                type="text"
                                                className="input"
                                                placeholder="Search clubs..."
                                                value={clubSearch}
                                                onChange={e => setClubSearch(e.target.value)}
                                                style={{ paddingLeft: '38px', paddingRight: clubSearch ? '34px' : '14px' }}
                                            />
                                            {clubSearch && (
                                                <button
                                                    type="button"
                                                    onClick={() => setClubSearch('')}
                                                    aria-label="Clear club search"
                                                    style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '4px', display: 'flex' }}
                                                >
                                                    <X size={14} />
                                                </button>
                                            )}
                                        </div>
                                        <select
                                            className="input"
                                            aria-label="Filter clubs by category"
                                            value={clubCategoryFilter}
                                            onChange={e => setClubCategoryFilter(e.target.value)}
                                        >
                                            <option value="">All Categories</option>
                                            {categories.filter(c => !MARKER_TAGS.some(m => m.toLowerCase() === c.name.trim().toLowerCase())).map(c => (
                                                <option key={c.name} value={c.name}>{c.name}</option>
                                            ))}
                                        </select>
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: '380px', overflowY: 'auto', paddingRight: '4px' }}>
                                        {filteredClubs.map(club => (
                                            <div key={club.id} className="card card-hover" style={{
                                                padding: '16px 20px', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '12px', background: '#FFFFFF',
                                            }}>
                                                <div style={{ flex: 1, minWidth: 0 }}>
                                                    <div style={{ fontWeight: 800, fontSize: '1.05rem', fontFamily: 'var(--font-display)', overflowWrap: 'anywhere', color: 'var(--text-main)' }}>{club.name}</div>
                                                    <span style={{
                                                        marginTop: '6px',
                                                        fontSize: '0.68rem',
                                                        padding: '3px 10px',
                                                        background: categories.find(c => c.name.toLowerCase().trim() === club.category.toLowerCase().trim())?.color || 'var(--bcss-red)',
                                                        color: '#FFFFFF',
                                                        fontWeight: 800,
                                                        borderRadius: 'var(--radius-pill)',
                                                        display: 'inline-block',
                                                        fontFamily: 'var(--font-display)',
                                                        textTransform: 'uppercase'
                                                    }}>
                                                        {club.category}
                                                    </span>
                                                </div>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleToggleFeatured(club.id)}
                                                        className="btn"
                                                        style={{
                                                            padding: '6px 12px',
                                                            fontSize: '0.78rem',
                                                            fontWeight: 700,
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            gap: '6px',
                                                            borderRadius: 'var(--radius-pill)',
                                                            border: club.isFeatured ? '1px solid #FCD34D' : '1px solid var(--border)',
                                                            background: club.isFeatured ? '#FEF3C7' : 'var(--bg-secondary)',
                                                            color: club.isFeatured ? '#B45309' : 'var(--text-secondary)',
                                                            cursor: 'pointer',
                                                            transition: 'all 0.2s ease',
                                                        }}
                                                        title={club.isFeatured ? 'Click to unpin from dashboard featured' : 'Click to pin to dashboard featured'}
                                                    >
                                                        <Star size={14} fill={club.isFeatured ? '#F59E0B' : 'none'} style={{ color: club.isFeatured ? '#F59E0B' : 'var(--text-muted)' }} />
                                                        {club.isFeatured ? 'Featured' : 'Feature'}
                                                    </button>
                                                    <button onClick={() => startEditClub(club)} className="btn btn-ghost" style={{ padding: '8px', color: 'var(--text-secondary)' }} title="Edit Club">
                                                        <Edit3 size={16} />
                                                    </button>
                                                    <button onClick={() => handleDeleteClub(club.id)} className="btn btn-ghost" style={{ padding: '8px', color: 'var(--bcss-red)' }} title="Delete Club">
                                                        <Trash2 size={16} />
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                        {filteredClubs.length === 0 && (
                                            <div className="card" style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
                                                <div>
                                                    {clubSearch || clubCategoryFilter
                                                        ? 'No clubs match your current search or category filter.'
                                                        : 'No clubs created yet. Add your first Burnaby Central club!'}
                                                </div>
                                                {(clubSearch || clubCategoryFilter) && (
                                                    <button
                                                        type="button"
                                                        onClick={() => { setClubSearch(''); setClubCategoryFilter(''); }}
                                                        className="btn btn-outline"
                                                        style={{ marginTop: '14px', fontSize: '0.84rem', padding: '8px 16px' }}
                                                    >
                                                        Reset search &amp; filters
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })()}

                        {/* Category List */}
                        <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
                                <Tag size={20} style={{ color: 'var(--bcss-red)' }} />
                                <h3 style={{ fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: '1.25rem', margin: 0, color: 'var(--text-main)' }}>
                                    Manage Categories
                                </h3>
                            </div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                                {categories.map(cat => (
                                    <div key={cat.name} className="card" style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 14px', background: '#FFFFFF' }}>
                                        <div style={{ position: 'relative', width: '22px', height: '22px', borderRadius: '50%', overflow: 'hidden', border: '1px solid var(--border)', flexShrink: 0 }}>
                                            <CategoryColorInput
                                                name={cat.name}
                                                color={cat.color}
                                                onCommit={handleUpdateCategoryColor}
                                            />
                                        </div>
                                        <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-main)' }}>{cat.name}</span>
                                        <button onClick={() => handleDeleteCategory(cat.name)} className="btn btn-ghost" style={{ padding: '4px', color: 'var(--bcss-red)', minHeight: 0, height: 'auto' }} title={`Delete ${cat.name} and all associated items`}>
                                            <X size={15} />
                                        </button>
                                    </div>
                                ))}
                                {categories.length === 0 && (
                                    <div style={{ color: 'var(--text-muted)', fontSize: '0.92rem' }}>No categories registered yet.</div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
