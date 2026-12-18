import type React from 'react';
import { format } from 'date-fns';
import { Trash2, Clock, Calendar, Edit3 } from 'lucide-react';
import type { EventItem } from '../../context/DataContext';
import { formatEventTime, schoolDayKey } from '../../utils/timeUtils';

interface AgendaViewProps {
    events: EventItem[];
    hovered: EventItem | null;
    setHovered: (ev: EventItem | null) => void;
    onEventClick: (ev: EventItem) => void;
    isAdmin: boolean;
    handleDeleteEvent: (ev: EventItem) => void;
    handleEditEvent?: (ev: EventItem) => void;
    getEventStyle: (ev: EventItem) => React.CSSProperties;
}

export const AgendaView = ({
    events, hovered, setHovered, onEventClick, isAdmin, handleDeleteEvent, handleEditEvent, getEventStyle
}: AgendaViewProps) => {

    const grouped: { [dateStr: string]: EventItem[] } = {};

    const sortedEvents = [...events].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const todayStr = schoolDayKey(new Date());

    sortedEvents.forEach((ev: EventItem) => {
        const startKey = schoolDayKey(ev.date);
        if (!grouped[startKey]) grouped[startKey] = [];
        grouped[startKey].push(ev);

        if (ev.endDate) {
            const endKey = schoolDayKey(ev.endDate);
            if (endKey !== startKey) {
                if (!grouped[endKey]) grouped[endKey] = [];
                if (!grouped[endKey].some((e: EventItem) => e.id === ev.id)) {
                    grouped[endKey].push(ev);
                }
                if (startKey !== todayStr && endKey !== todayStr && todayStr > startKey && todayStr < endKey) {
                    if (!grouped[todayStr]) grouped[todayStr] = [];
                    if (!grouped[todayStr].some((e: EventItem) => e.id === ev.id)) {
                        grouped[todayStr].push(ev);
                    }
                }
            }
        }
    });

    const dates = Object.keys(grouped).filter(d => d >= todayStr).sort();

    return (
        <div className="card" style={{ overflow: 'hidden', background: '#FFFFFF', border: '1px solid var(--border)', borderRadius: 'var(--radius-xl)', boxShadow: 'var(--shadow-sm)', animation: 'fadeUp 0.4s ease 0.1s both' }}>
            <div style={{ padding: '20px 24px', background: '#F8FAFC', borderBottom: '1px solid var(--border)' }}>
                <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.15rem', fontWeight: 900, display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-main)' }}>
                    <Calendar size={18} style={{ color: 'var(--bcss-red)' }} /> Upcoming School Agenda
                </h3>
            </div>

            <div style={{ padding: 'clamp(14px, 4vw, 24px)', minHeight: '360px', display: 'flex', flexDirection: 'column', gap: '24px', background: '#FFFFFF' }}>
                {dates.length === 0 ? (
                    <div style={{ textAlign: 'center', color: 'var(--text-muted)', marginTop: '50px', fontSize: '1rem', fontWeight: 600 }}>
                        No upcoming events to display on the agenda
                    </div>
                ) : (
                    dates.map(dateStr => {
                        const dayEvents = grouped[dateStr];
                        // dateStr is a school-local 'yyyy-MM-dd' key; local noon
                        // keeps the badge inside that day in every timezone
                        const dateObj = new Date(dateStr + 'T12:00:00');

                        return (
                            <div key={dateStr} style={{ display: 'flex', gap: 'clamp(10px, 3vw, 16px)', alignItems: 'flex-start', minWidth: 0 }}>
                                {/* Date Column Badge */}
                                <div style={{
                                    width: '56px', 
                                    flexShrink: 0, 
                                    textAlign: 'center', 
                                    display: 'flex', 
                                    flexDirection: 'column',
                                    padding: '10px 6px',
                                    borderRadius: 'var(--radius-md)',
                                    background: 'var(--bcss-red-soft)',
                                    border: '1px solid rgba(217, 4, 41, 0.2)',
                                    height: 'fit-content'
                                }}>
                                    <span style={{ fontSize: '0.76rem', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--bcss-red)' }}>
                                        {format(dateObj, 'EEE')}
                                    </span>
                                    <span style={{ fontSize: '1.45rem', fontWeight: 900, fontFamily: 'var(--font-display)', lineHeight: 1.1, color: 'var(--bcss-red)' }}>
                                        {format(dateObj, 'd')}
                                    </span>
                                    <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', marginTop: '2px', fontWeight: 700, textTransform: 'uppercase' }}>
                                        {format(dateObj, 'MMM')}
                                    </span>
                                </div>

                                {/* Events List */}
                                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                    {dayEvents.map((ev: EventItem) => {
                                        const style = getEventStyle(ev);
                                        return (
                                            <div 
                                                key={ev.id} 
                                                role="button"
                                                tabIndex={0}
                                                onClick={() => onEventClick(ev)} 
                                                onKeyDown={(e) => {
                                                    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                                                        e.preventDefault();
                                                        onEventClick(ev);
                                                    }
                                                }}
                                                style={{
                                                    position: 'relative', 
                                                    borderRadius: 'var(--radius-md)',
                                                    padding: '14px 18px', 
                                                    cursor: 'pointer', 
                                                    display: 'flex', 
                                                    flexDirection: 'column', 
                                                    gap: '6px',
                                                    fontFamily: 'var(--font)', 
                                                    transition: 'all 0.2s ease',
                                                    background: 'var(--bg-secondary)', 
                                                    color: 'var(--text-main)', 
                                                    border: '1px solid var(--border)',
                                                    borderLeft: `5px solid ${style.background || 'var(--bcss-red)'}`,
                                                    boxShadow: 'var(--shadow-sm)',
                                                }}
                                                onMouseEnter={() => setHovered(ev)}
                                                onMouseLeave={() => setHovered(null)}
                                                className="card-hover"
                                            >
                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', minWidth: 0 }}>
                                                    <div style={{ minWidth: 0, flex: 1 }}>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '3px' }}>
                                                            <span style={{ fontSize: '1.05rem', fontWeight: 900, fontFamily: 'var(--font-display)', color: 'var(--text-main)', wordBreak: 'break-word' }}>
                                                                {ev.title}
                                                            </span>
                                                        </div>
                                                        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 10px', fontSize: '0.82rem', color: 'var(--text-secondary)', minWidth: 0 }}>
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
                                                                <Clock size={13} style={{ color: 'var(--bcss-red)', flexShrink: 0 }} />
                                                                <span style={{ wordBreak: 'break-word' }}>{formatEventTime(ev.date, ev.endDate, ev.tags)}</span>
                                                            </div>
                                                            <span aria-hidden="true">&bull;</span>
                                                            <span style={{ fontWeight: 700, color: 'var(--text-main)', wordBreak: 'break-word' }}>{ev.club?.name || 'Burnaby Central'}</span>
                                                        </div>
                                                    </div>
                                                </div>

                                                {isAdmin && hovered?.id === ev.id && (
                                                    <div style={{
                                                        position: 'absolute', right: '14px', top: '50%', transform: 'translateY(-50%)',
                                                        display: 'flex', gap: '6px', zIndex: 2,
                                                    }}>
                                                        {handleEditEvent && (
                                                            <button onClick={(e) => { e.stopPropagation(); handleEditEvent(ev); }} style={{
                                                                background: 'var(--text-main)', border: 'none', borderRadius: '6px',
                                                                padding: '6px', color: '#fff', cursor: 'pointer', display: 'flex',
                                                            }} title="Edit Event">
                                                                <Edit3 size={13} />
                                                            </button>
                                                        )}
                                                        <button onClick={(e) => { e.stopPropagation(); handleDeleteEvent(ev); }} style={{
                                                            background: 'var(--bcss-red)', border: 'none', borderRadius: '6px',
                                                            padding: '6px', color: '#fff', cursor: 'pointer', display: 'flex',
                                                        }} title="Delete Event">
                                                            <Trash2 size={13} />
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })
                )}
            </div>
        </div>
    );
};
