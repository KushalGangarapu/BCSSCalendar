import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Calendar, Clock, Tag, ChevronDown, Sparkles } from 'lucide-react';
import { format } from 'date-fns';
import { Helmet } from 'react-helmet-async';
import { generateGoogleCalendarUrl, getAppleCalendarUrl } from '../utils/calendarExport';
import { usePageTitle } from '../hooks/usePageTitle';
import { useIsMobile } from '../hooks/useIsMobile';
import { useAppData } from '../hooks/useAppData';
import type { EventItem } from '../context/DataContext';
import { isSameRecurringSeries } from '../utils/recurringUtils';
import { formatEventTime, getTagPillColor, toSchoolTime } from '../utils/timeUtils';
import { RichDescription } from '../components/common/RichDescription';

interface EventDetail extends EventItem {
    recurrenceEndDate?: string | Date | null;
    error?: string;
}

export const EventPage = () => {
    const params = useParams();
    const navigate = useNavigate();
    const isMobile = useIsMobile();
    const { events, categories: appCategories, hasSynced } = useAppData();

    const contextEvent = events.find(e => e.id === params.id) as EventDetail | undefined;
    const [event, setEvent] = useState<EventDetail | null>(contextEvent || null);
    usePageTitle(event?.title ? event.title : 'Event Details');
    const [categories, setCategories] = useState<{ name: string, color: string }[]>(appCategories || []);
    const [loading, setLoading] = useState(!contextEvent);
    const [prevId, setPrevId] = useState(params.id);
    const [showExportDropdown, setShowExportDropdown] = useState(false);
    const exportMenuRef = useRef<HTMLDivElement>(null);
    const hadContextEventRef = useRef<{ id: string | undefined; present: boolean }>({
        id: params.id,
        present: Boolean(contextEvent),
    });
    const prevContextSigRef = useRef<string | null>(
        contextEvent
            ? `${contextEvent.id}|${contextEvent.recurring || ''}|${contextEvent.seriesId || ''}|${contextEvent.date}|${contextEvent.endDate || ''}`
            : null
    );

    if (params.id !== prevId) {
        setPrevId(params.id);
        setEvent(contextEvent || null);
        setLoading(!contextEvent);
        setShowExportDropdown(false);
    }

    useEffect(() => {
        if (!showExportDropdown) return;
        const onOutside = (e: MouseEvent | TouchEvent) => {
            if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
                setShowExportDropdown(false);
            }
        };
        document.addEventListener('mousedown', onOutside);
        document.addEventListener('touchstart', onOutside);
        return () => {
            document.removeEventListener('mousedown', onOutside);
            document.removeEventListener('touchstart', onOutside);
        };
    }, [showExportDropdown]);

    useEffect(() => {
        if (hadContextEventRef.current.id !== params.id) {
            hadContextEventRef.current = { id: params.id, present: Boolean(contextEvent) };
        }
        let active = true;
        if (contextEvent) {
            const nextSig = `${contextEvent.id}|${contextEvent.recurring || ''}|${contextEvent.seriesId || ''}|${contextEvent.date}|${contextEvent.endDate || ''}`;
            const contextChanged = prevContextSigRef.current !== null
                && prevContextSigRef.current.startsWith(`${contextEvent.id}|`)
                && prevContextSigRef.current !== nextSig;
            prevContextSigRef.current = nextSig;
            hadContextEventRef.current = { id: params.id, present: true };
            setEvent(prev => ({
                ...contextEvent,
                recurrenceEndDate: contextEvent.recurring
                    ? (prev?.id === contextEvent.id
                        ? (contextEvent.recurrenceEndDate ?? prev.recurrenceEndDate)
                        : contextEvent.recurrenceEndDate)
                    : null,
            }));
            setLoading(false);
            // Bootstrap omits computed recurrenceEndDate; refresh it in background
            // only when a recurring event's schedule fields actually changed.
            const apiUrl = import.meta.env.VITE_API_URL;
            if (contextChanged && contextEvent.recurring && !contextEvent.recurrenceEndDate && apiUrl && params.id) {
                fetch(`${apiUrl}/api/events/${params.id}`)
                    .then(async (res) => {
                        if (!active || !res.ok) return;
                        const data = await res.json();
                        if (active && data && !data.error) {
                            setEvent(data);
                        }
                    })
                    .catch(() => {});
            }
        } else if (hasSynced && hadContextEventRef.current.present && params.id) {
            // Re-verify against the server before clearing: archived events are omitted
            // from /api/bootstrap on reload even if previously cached in localStorage,
            // whereas genuinely deleted events return 404.
            const apiUrl = import.meta.env.VITE_API_URL;
            if (apiUrl) {
                fetch(`${apiUrl}/api/events/${params.id}`)
                    .then(async (res) => {
                        if (!active) return;
                        if (res.status === 404) {
                            setEvent(null);
                        } else if (res.ok) {
                            const data = await res.json();
                            if (active && data && !data.error) {
                                setEvent(data);
                            }
                        }
                    })
                    .catch(() => {});
            }
        }
        if (appCategories && appCategories.length > 0) {
            setCategories(appCategories);
        }
        return () => {
            active = false;
        };
    }, [contextEvent, appCategories, hasSynced, params.id]);

    useEffect(() => {
        const apiUrl = import.meta.env.VITE_API_URL;
        if (!params.id || !apiUrl) {
            setLoading(false);
            return;
        }
        let active = true;
        const fetchDirect = async () => {
            try {
                const res = await fetch(`${apiUrl}/api/events/${params.id}`);
                if (!active) return;
                if (res.ok) {
                    const data = await res.json();
                    if (active && data && !data.error) {
                        setEvent(data);
                    }
                } else if (res.status === 404) {
                    setEvent(null);
                }
            } catch (err) {
                console.error('Error fetching event directly:', err);
            } finally {
                if (active) setLoading(false);
            }
        };

        fetchDirect();

        return () => {
            active = false;
        };
    }, [params.id]);

    const recurrenceEndDate = event?.recurrenceEndDate || (() => {
        if (!event?.recurring || !Array.isArray(events)) return null;
        const series = (events as EventDetail[])
            .filter(e => isSameRecurringSeries(e, event))
            .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
        const lastInSeries = series[series.length - 1];
        return lastInSeries ? (lastInSeries.endDate || lastInSeries.date) : null;
    })();

    if (loading) return (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '60vh', width: '100%' }}>
            <div className="loading-spinner" />
        </div>
    );
    if (!event || event.error) return (
        <div className="card" style={{ padding: '60px 24px', textAlign: 'center', maxWidth: '600px', margin: '40px auto', background: '#FFFFFF' }}>
            <h2 style={{ fontSize: '1.8rem', color: 'var(--text-main)', marginBottom: '12px' }}>Event Not Found</h2>
            <p style={{ color: 'var(--text-muted)', marginBottom: '24px' }}>The requested Burnaby Central event page does not exist or has been removed.</p>
            <button onClick={() => navigate('/calendar')} className="btn btn-red">
                <ArrowLeft size={16} /> Back to Calendar
            </button>
        </div>
    );

    return (
        <div style={{ animation: 'fadeUp 0.4s ease both' }}>
            <Helmet>
                <title>{event.title} | BCSS Calendar</title>
            </Helmet>

            <div style={{ maxWidth: '920px', margin: '0 auto', width: '100%' }}>
                <button onClick={() => navigate('/calendar')} className="btn btn-ghost" style={{ marginBottom: '24px', display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 14px', marginLeft: '-8px' }}>
                    <ArrowLeft size={18} /> Back to Calendar
                </button>

                <div className="card" style={{ padding: isMobile ? '24px 18px' : '44px', position: 'relative', background: '#FFFFFF' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '18px' }}>
                        {event.tags && event.tags.length > 0 ? (
                            event.tags.map((tag: string) => {
                                const catColor = getTagPillColor(tag, categories, '#0F172A');
                                return (
                                    <span key={tag} className="pill" style={{
                                        fontSize: '0.8rem',
                                        padding: '6px 16px',
                                        background: catColor,
                                        color: '#FFFFFF',
                                        fontWeight: 800,
                                        border: 'none',
                                        textTransform: 'uppercase',
                                        overflowWrap: 'anywhere',
                                        whiteSpace: 'normal',
                                        maxWidth: '100%',
                                    }}>
                                        {tag}
                                    </span>
                                );
                            })
                        ) : (
                            <span className="pill" style={{ 
                                fontSize: '0.8rem', 
                                padding: '6px 16px', 
                                background: categories.find(c => c.name.toLowerCase().trim() === (event.club?.category || '').toLowerCase().trim())?.color || '#0F172A',
                                color: '#FFFFFF',
                                fontWeight: 800,
                                border: 'none',
                                textTransform: 'uppercase',
                            }}>
                                {event.club?.category || 'School Event'}
                            </span>
                        )}
                    </div>

                    <h1 style={{ 
                        fontSize: 'clamp(1.75rem, 3.8vw, 2.75rem)', 
                        fontWeight: 900, 
                        fontFamily: 'var(--font-display)', 
                        marginBottom: '28px', 
                        lineHeight: 1.15, 
                        wordWrap: 'break-word', 
                        overflowWrap: 'anywhere',
                        color: 'var(--text-main)' 
                    }}>
                        {event.title}
                    </h1>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '24px', marginBottom: '36px', paddingBottom: '32px', borderBottom: '1px solid var(--border)', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '24px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-secondary)' }}>
                                <Calendar size={20} style={{ color: 'var(--bcss-blue)', flexShrink: 0 }} />
                                <span style={{ fontWeight: 700, color: 'var(--text-main)' }}>{format(toSchoolTime(event.date), 'EEEE, MMMM do, yyyy')}</span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-secondary)' }}>
                                <Clock size={20} style={{ color: 'var(--bcss-blue)', flexShrink: 0 }} />
                                <span style={{ fontWeight: 700, color: 'var(--text-main)' }}>
                                    {formatEventTime(event.date, event.endDate, event.tags)}
                                </span>
                            </div>
                            {event.club && (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-secondary)', minWidth: 0, maxWidth: '100%' }}>
                                    <Tag size={20} style={{ color: 'var(--bcss-red)', flexShrink: 0 }} />
                                    <span style={{ fontWeight: 600, minWidth: 0, overflowWrap: 'anywhere' }}>Hosted by: <button onClick={() => navigate(`/clubs/${event.club?.id}`)} style={{ background: 'none', border: 'none', color: 'var(--bcss-red)', cursor: 'pointer', padding: 0, fontWeight: 800, fontSize: '1.05rem', fontFamily: 'var(--font-display)', textAlign: 'left', overflowWrap: 'anywhere', maxWidth: '100%' }}>{event.club.name}</button></span>
                                </div>
                            )}
                        </div>

                        <div ref={exportMenuRef} style={{ position: 'relative' }}>
                            <button 
                                onClick={() => setShowExportDropdown(!showExportDropdown)}
                                className="btn btn-outline"
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '8px',
                                    padding: '10px 18px',
                                    fontSize: '0.9rem',
                                }}
                            >
                                <Calendar size={16} style={{ color: 'var(--bcss-red)' }} /> Add to Calendar <ChevronDown size={14} style={{ transform: showExportDropdown ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s ease' }} />
                            </button>
                            {showExportDropdown && (
                                <div style={{
                                    position: 'absolute',
                                    top: '100%',
                                    left: isMobile ? 0 : 'auto',
                                    right: isMobile ? 'auto' : 0,
                                    marginTop: '8px',
                                    background: '#FFFFFF',
                                    border: '1px solid var(--border-strong)',
                                    borderRadius: 'var(--radius-md)',
                                    boxShadow: 'var(--shadow-lg)',
                                    zIndex: 10,
                                    overflow: 'hidden',
                                    minWidth: 'min(220px, calc(100vw - 24px))',
                                    maxWidth: 'calc(100vw - 24px)',
                                    animation: 'fadeUp 0.15s ease both',
                                }}>
                                    <a 
                                        href={generateGoogleCalendarUrl(event, recurrenceEndDate)} 
                                        target="_blank" 
                                        rel="noopener noreferrer" 
                                        onClick={() => setShowExportDropdown(false)}
                                        style={{
                                            display: 'block',
                                            padding: '12px 18px',
                                            fontSize: '0.88rem',
                                            fontWeight: 700,
                                            color: 'var(--text-main)',
                                            textDecoration: 'none',
                                            transition: 'background 0.2s ease',
                                            cursor: 'pointer',
                                            borderBottom: '1px solid var(--border)',
                                        }}
                                    >
                                        Google Calendar (App / Web)
                                    </a>
                                    <a 
                                        href={getAppleCalendarUrl(event)} 
                                        onClick={() => setShowExportDropdown(false)}
                                        style={{
                                            display: 'block',
                                            padding: '12px 18px',
                                            fontSize: '0.88rem',
                                            fontWeight: 700,
                                            color: 'var(--text-main)',
                                            textDecoration: 'none',
                                            transition: 'background 0.2s ease',
                                            cursor: 'pointer',
                                        }}
                                    >
                                        Apple Calendar (iCal / iOS)
                                    </a>
                                </div>
                            )}
                        </div>
                    </div>

                    <div>
                        <h3 style={{ fontSize: '1.3rem', fontWeight: 800, fontFamily: 'var(--font-display)', marginBottom: '18px', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <Sparkles size={18} style={{ color: 'var(--bcss-blue)' }} /> About This Event
                        </h3>
                        {event.description ? (
                            <RichDescription content={event.description} style={{ fontSize: '1.08rem', lineHeight: 1.7 }} />
                        ) : (
                            <p style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>No additional details provided for this event.</p>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
