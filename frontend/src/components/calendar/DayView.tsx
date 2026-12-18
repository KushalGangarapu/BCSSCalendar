import type React from 'react';
import { format } from 'date-fns';
import { Trash2, Clock, Edit3 } from 'lucide-react';
import type { EventItem } from '../../context/DataContext';
import { isEventOnDay, formatEventTime, schoolDayKey } from '../../utils/timeUtils';
import { RichDescription } from '../common/RichDescription';

interface DayViewProps {
    month: Date;
    events: EventItem[];
    hovered: EventItem | null;
    setHovered: (ev: EventItem | null) => void;
    onEventClick: (ev: EventItem) => void;
    isAdmin: boolean;
    handleDeleteEvent: (ev: EventItem) => void;
    handleEditEvent?: (ev: EventItem) => void;
    getEventStyle: (ev: EventItem) => React.CSSProperties;
}

export const DayView = ({
    month, events, hovered, setHovered, onEventClick, isAdmin, handleDeleteEvent, handleEditEvent, getEventStyle
}: DayViewProps) => {
    const selectedDay = month;
    const dateMatch = events.filter((ev: EventItem) => isEventOnDay(ev, selectedDay));

    return (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', background: '#FFFFFF', border: '1px solid var(--border)', borderRadius: 'var(--radius-xl)', boxShadow: 'var(--shadow-sm)', animation: 'fadeUp 0.4s ease 0.1s both' }}>
            <div style={{ textAlign: 'center', padding: '24px 20px', borderBottom: '1px solid var(--border)', background: '#F8FAFC' }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.1em', color: 'var(--text-muted)', fontFamily: 'var(--font-display)', marginBottom: '8px' }}>
                    {format(selectedDay, 'EEEE, MMMM d')}
                </div>
                <div style={{
                    width: '48px', height: '48px', margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'center',
                    borderRadius: '50%', fontSize: '1.4rem', fontWeight: 900, fontFamily: 'var(--font-display)',
                    ...(format(selectedDay, 'yyyy-MM-dd') === schoolDayKey(new Date()) ? { background: 'var(--bcss-red)', color: '#fff', boxShadow: '0 4px 14px rgba(217,4,41,0.35)' } : { color: 'var(--text-main)', background: '#FFFFFF', border: '1px solid var(--border)' }),
                }}>
                    {format(selectedDay, 'd')}
                </div>
            </div>

            <div style={{ padding: 'clamp(14px, 4vw, 24px)', minHeight: '360px', display: 'flex', flexDirection: 'column', gap: '14px', background: '#FFFFFF' }}>
                {dateMatch.length === 0 ? (
                    <div style={{ textAlign: 'center', color: 'var(--text-muted)', marginTop: '50px', fontSize: '1rem', fontWeight: 600 }}>
                        No Burnaby Central events scheduled for this day
                    </div>
                ) : (
                    dateMatch.map((ev: EventItem) => {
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
                                    borderRadius: 'var(--radius-lg)',
                                    padding: '18px 22px', 
                                    cursor: 'pointer', 
                                    display: 'flex', 
                                    flexDirection: 'column', 
                                    gap: '8px',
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
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', minWidth: 0 }}>
                                    <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                                            <span style={{ fontSize: '1.18rem', fontWeight: 900, fontFamily: 'var(--font-display)', color: 'var(--text-main)', wordBreak: 'break-word' }}>
                                                {ev.title}
                                            </span>
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 10px', fontSize: '0.86rem', color: 'var(--text-secondary)', minWidth: 0 }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
                                                <Clock size={14} style={{ color: 'var(--bcss-red)', flexShrink: 0 }} />
                                                <span style={{ wordBreak: 'break-word' }}>{formatEventTime(ev.date, ev.endDate, ev.tags)}</span>
                                            </div>
                                            <span aria-hidden="true">&bull;</span>
                                            <span style={{ fontWeight: 700, color: 'var(--text-main)', wordBreak: 'break-word' }}>{ev.club?.name || 'Burnaby Central'}</span>
                                        </div>
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <span className="pill" style={{ background: style.background || 'var(--bcss-red)', color: '#fff', border: 'none', padding: '5px 12px', fontSize: '0.75rem', fontWeight: 800 }}>
                                            {ev.tags?.find(t => t.trim().toLowerCase() !== 'school event') || ev.club?.category || 'School Event'}
                                        </span>
                                    </div>
                                </div>

                                {ev.description && (
                                    <RichDescription content={ev.description} style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginTop: '4px', lineHeight: 1.5 }} />
                                )}

                                {isAdmin && hovered?.id === ev.id && (
                                    <div style={{
                                        position: 'absolute', right: '14px', bottom: '14px',
                                        display: 'flex', gap: '6px', zIndex: 2,
                                    }}>
                                        {handleEditEvent && (
                                            <button onClick={(e) => { e.stopPropagation(); handleEditEvent(ev); }} style={{
                                                background: 'var(--text-main)', border: 'none', borderRadius: '6px',
                                                padding: '7px', color: '#fff', cursor: 'pointer', display: 'flex',
                                            }} title="Edit Event">
                                                <Edit3 size={14} />
                                            </button>
                                        )}
                                        <button onClick={(e) => { e.stopPropagation(); handleDeleteEvent(ev); }} style={{
                                            background: 'var(--bcss-red)', border: 'none', borderRadius: '6px',
                                            padding: '7px', color: '#fff', cursor: 'pointer', display: 'flex',
                                        }} title="Delete Event">
                                            <Trash2 size={14} />
                                        </button>
                                    </div>
                                )}
                            </div>
                        );
                    })
                )}
            </div>
        </div>
    );
};
