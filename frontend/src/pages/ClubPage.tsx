import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Users, Calendar, ArrowLeft, ExternalLink, MessageSquare, Heart, Sparkles } from 'lucide-react';
import { format } from 'date-fns';
import { Helmet } from 'react-helmet-async';
import { SkeletonClubDetail } from '../components/Skeleton';
import { useIsMobile } from '../hooks/useIsMobile';
import { usePageTitle } from '../hooks/usePageTitle';
import { useAppData } from '../hooks/useAppData';
import type { ClubItem, CategoryItem, EventItem } from '../context/DataContext';
import { endOfSchoolDay, formatEventTime, isAllDayEvent, toSchoolTime } from '../utils/timeUtils';
import { filterRecurringEvents } from '../utils/recurringUtils';
import { isSafeUrl, normalizeSocialUrl } from '../utils/linkUtils';
import { getFollowedClubIds, saveFollowedClubIds, subscribeFollowedClubsChange } from '../utils/followUtils';
import { syncPushPreferences } from '../utils/pushUtils';

interface ClubDetail extends ClubItem {
    error?: string;
}

export const ClubPage = () => {
    const params = useParams();
    const navigate = useNavigate();
    const isMobile = useIsMobile();
    const { clubs, events: appEvents, categories: appCategories, hasSynced } = useAppData();

    const contextClub = clubs.find(c => c.id === params.id) as ClubDetail | undefined;
    const [club, setClub] = useState<ClubDetail | null>(contextClub || null);
    usePageTitle(club?.name ? club.name : 'Club Details');
    const [categoryColor, setCategoryColor] = useState('var(--bcss-red)');
    const [loading, setLoading] = useState(!contextClub);
    const [prevId, setPrevId] = useState(params.id);
    const [isFollowed, setIsFollowed] = useState(false);
    const hadContextClubRef = useRef<{ id: string | undefined; present: boolean }>({
        id: params.id,
        present: Boolean(contextClub),
    });

    if (params.id !== prevId) {
        setPrevId(params.id);
        setClub(contextClub || null);
        setCategoryColor('var(--bcss-red)');
        setLoading(!contextClub);
    }

    useEffect(() => {
        const update = () => {
            const followed = getFollowedClubIds();
            setIsFollowed(Boolean(params.id && followed.includes(params.id)));
        };
        update();
        return subscribeFollowedClubsChange(update);
    }, [params.id]);

    useEffect(() => {
        if (hadContextClubRef.current.id !== params.id) {
            hadContextClubRef.current = { id: params.id, present: Boolean(contextClub) };
        }
        if (contextClub) {
            hadContextClubRef.current = { id: params.id, present: true };
            setClub(prev => ({
                ...contextClub,
                events: prev?.id === contextClub.id ? (contextClub.events ?? prev.events) : contextClub.events,
            }));
            setLoading(false);
            if (contextClub.category && appCategories) {
                const matched = appCategories.find(c => c.name.toLowerCase() === contextClub.category.toLowerCase());
                setCategoryColor(matched ? matched.color : 'var(--bcss-red)');
            } else {
                setCategoryColor('var(--bcss-red)');
            }
        } else if (hasSynced && hadContextClubRef.current.present) {
            setClub(null);
            setLoading(false);
        }
    }, [contextClub, appCategories, hasSynced, params.id]);

    const toggleFollow = () => {
        if (!params.id) return;
        const followed = getFollowedClubIds();
        const isCurrentlyFollowed = followed.includes(params.id);
        const newFollowed = isCurrentlyFollowed
            ? followed.filter(id => id !== params.id)
            : [...followed, params.id];
        const saved = saveFollowedClubIds(newFollowed);
        setIsFollowed(!isCurrentlyFollowed);
        const apiUrl = import.meta.env.VITE_API_URL;
        if (apiUrl) {
            void syncPushPreferences(apiUrl, { followedClubs: saved });
        }
    };

    useEffect(() => {
        const apiUrl = import.meta.env.VITE_API_URL;
        if (!params.id || !apiUrl) {
            setLoading(false);
            return;
        }
        let active = true;
        const fetchDirect = async () => {
            try {
                const [clubRes, catRes] = await Promise.all([
                    fetch(`${apiUrl}/api/clubs/${params.id}`),
                    fetch(`${apiUrl}/api/categories`)
                ]);
                if (!active) return;
                if (clubRes.ok) {
                    const clubData = await clubRes.json();
                    if (!active) return;
                    if (clubData && !clubData.error) {
                        setClub(clubData);
                        if (catRes.ok) {
                            const categoriesData = await catRes.json();
                            if (active && clubData?.category && Array.isArray(categoriesData)) {
                                const matched = categoriesData.find((c: CategoryItem) => c.name.toLowerCase() === clubData.category.toLowerCase());
                                setCategoryColor(matched ? matched.color : 'var(--bcss-red)');
                            }
                        }
                    }
                } else if (clubRes.status === 404) {
                    setClub(null);
                }
            } catch (err) {
                console.error('Error fetching club directly:', err);
            } finally {
                if (active) setLoading(false);
            }
        };

        fetchDirect();

        return () => {
            active = false;
        };
    }, [params.id]);

    if (loading) return (
        <div style={{ maxWidth: '900px', margin: '0 auto', width: '100%', padding: '24px 0' }}>
            <SkeletonClubDetail />
        </div>
    );
    if (!club || club.error) return (
        <div className="card" style={{ padding: '60px 24px', textAlign: 'center', maxWidth: '600px', margin: '40px auto', background: '#FFFFFF' }}>
            <h2 style={{ fontSize: '1.8rem', color: 'var(--text-main)', marginBottom: '12px' }}>Club Not Found</h2>
            <p style={{ color: 'var(--text-muted)', marginBottom: '24px' }}>The requested Burnaby Central club page does not exist or has been removed.</p>
            <button onClick={() => navigate('/clubs')} className="btn btn-red">
                <ArrowLeft size={16} /> Back to Directory
            </button>
        </div>
    );

    return (
        <div style={{ animation: 'fadeUp 0.4s ease both' }}>
            <Helmet>
                <title>{club.name} | BCSS Calendar</title>
                <meta property="og:title" content={`${club.name} | BCSS`} />
                <meta property="og:description" content={club.description || ''} />
                {club.imageUrl && <meta property="og:image" content={club.imageUrl} />}
                <meta name="twitter:title" content={`${club.name} | BCSS`} />
                <meta name="twitter:description" content={club.description || ''} />
                {club.imageUrl && <meta name="twitter:image" content={club.imageUrl} />}
            </Helmet>

            <div style={{ maxWidth: '920px', margin: '0 auto', width: '100%' }}>
                <button onClick={() => navigate('/clubs')} className="btn btn-ghost" style={{ marginBottom: '24px', display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 14px', marginLeft: '-8px' }}>
                    <ArrowLeft size={18} /> Back to Directory
                </button>

                <div className="card" style={{ padding: 0, overflow: 'hidden', position: 'relative', background: '#FFFFFF' }}>
                    <div style={{ height: '4px', width: '100%', background: categoryColor }} />
                    {/* Polished Hero Header Band */}
                    <div style={{
                        padding: isMobile ? '24px 20px' : '36px 40px',
                        background: 'linear-gradient(180deg, #F8FAFC 0%, #FFFFFF 100%)',
                        borderBottom: '1px solid var(--border)',
                        display: 'flex',
                        flexDirection: isMobile ? 'column' : 'row',
                        gap: isMobile ? '20px' : '36px',
                        alignItems: isMobile ? 'stretch' : 'center',
                    }}>
                        {club.imageUrl && (
                            <div style={{
                                borderRadius: 'var(--radius-lg)',
                                overflow: 'hidden',
                                width: '100%',
                                maxWidth: isMobile ? '460px' : '360px',
                                margin: isMobile ? '0 auto' : 0,
                                flexShrink: 0,
                                aspectRatio: '3 / 2',
                                border: '1px solid var(--border-strong)',
                                boxShadow: 'var(--shadow-md)',
                                background: '#FFFFFF',
                            }}>
                                <img
                                    src={club.imageUrl}
                                    alt={club.name}
                                    loading="lazy"
                                    decoding="async"
                                    style={{
                                        width: '100%',
                                        height: '100%',
                                        objectFit: 'cover',
                                        objectPosition: 'top center',
                                        display: 'block',
                                    }}
                                />
                            </div>
                        )}

                        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '16px', alignItems: 'flex-start' }}>
                            <span className="pill" style={{
                                fontSize: '0.76rem',
                                padding: '5px 14px',
                                background: categoryColor,
                                color: '#FFFFFF',
                                fontWeight: 800,
                                textTransform: 'uppercase',
                                letterSpacing: '0.04em',
                            }}>
                                {club.category}
                            </span>

                            <h1 style={{
                                fontSize: 'clamp(1.85rem, 3.8vw, 2.75rem)',
                                fontWeight: 900,
                                fontFamily: 'var(--font-display)',
                                margin: 0,
                                lineHeight: 1.08,
                                letterSpacing: '-0.03em',
                                color: 'var(--text-main)',
                                overflowWrap: 'anywhere',
                            }}>
                                {club.name}
                            </h1>

                            {/* Unified Action Bar */}
                            {(() => {
                                const rawInstagram = normalizeSocialUrl(club.instagram, 'instagram');
                                const rawDiscord = normalizeSocialUrl(club.discord, 'discord');
                                const instagramUrl = rawInstagram && isSafeUrl(rawInstagram) ? rawInstagram : null;
                                const discordUrl = rawDiscord && isSafeUrl(rawDiscord) ? rawDiscord : null;

                                return (
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '4px' }}>
                                        <button
                                            type="button"
                                            onClick={toggleFollow}
                                            className={`btn ${isFollowed ? 'btn-red' : 'btn-outline'}`}
                                            style={{
                                                gap: '8px',
                                                padding: '10px 20px',
                                                fontSize: '0.9rem',
                                                background: isFollowed ? 'var(--bcss-red)' : '#FFFFFF',
                                            }}
                                        >
                                            <Heart size={17} fill={isFollowed ? 'currentColor' : 'none'} />
                                            {isFollowed ? 'Following' : 'Follow Club'}
                                        </button>
                                        {instagramUrl && (
                                            <a
                                                href={instagramUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="btn btn-outline"
                                                style={{ padding: '10px 18px', fontSize: '0.9rem', background: '#FFFFFF' }}
                                            >
                                                <ExternalLink size={16} style={{ color: 'var(--bcss-red)' }} /> Instagram
                                            </a>
                                        )}
                                        {discordUrl && (
                                            <a
                                                href={discordUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="btn btn-outline"
                                                style={{ padding: '10px 18px', fontSize: '0.9rem', background: '#FFFFFF' }}
                                            >
                                                <MessageSquare size={16} style={{ color: 'var(--bcss-red)' }} /> Discord
                                            </a>
                                        )}
                                    </div>
                                );
                            })()}
                        </div>
                    </div>

                    {/* Card Body */}
                    <div style={{ padding: isMobile ? '24px 20px' : '36px 40px' }}>
                        <div style={{ marginBottom: '40px' }}>
                            <h3 style={{ fontSize: '1.2rem', fontWeight: 800, fontFamily: 'var(--font-display)', marginBottom: '12px', display: 'flex', alignItems: 'flex-start', gap: '10px', color: 'var(--text-main)', overflowWrap: 'anywhere' }}>
                                <Users size={19} style={{ color: 'var(--bcss-red)', flexShrink: 0, marginTop: '3px' }} /> <span>About {club.name}</span>
                            </h3>
                            <p style={{ fontSize: '1.05rem', lineHeight: 1.7, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxWidth: '68ch' }}>
                                {club.description}
                            </p>
                        </div>

                    <div>
                        <h3 style={{ fontSize: '1.3rem', fontWeight: 800, fontFamily: 'var(--font-display)', marginBottom: '18px', display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-main)' }}>
                            <Calendar size={20} style={{ color: 'var(--bcss-red)', flexShrink: 0 }} /> Upcoming Club Events
                        </h3>

                        {(() => {
                            const contextEvents = appEvents.filter((ev: EventItem) => ev.clubId === club.id);
                            const sourceEvents = hasSynced
                                ? contextEvents
                                : (club.events && club.events.length > 0 ? club.events : contextEvents);

                            if (sourceEvents.length === 0) {
                                return (
                                    <div style={{ padding: '36px', textAlign: 'center', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-lg)', border: '1px solid var(--border)' }}>
                                        <p style={{ color: 'var(--text-muted)', fontSize: '0.98rem' }}>There are no upcoming events currently scheduled for this club.</p>
                                    </div>
                                );
                            }

                            const now = new Date();
                            const upcomingEvents = filterRecurringEvents(sourceEvents).filter((ev: EventItem) => {
                                const start = new Date(ev.date);
                                const end = ev.endDate ? new Date(ev.endDate) : null;
                                if (end) {
                                    return (isAllDayEvent(start, end) ? endOfSchoolDay(end) : end) >= now;
                                } else if (isAllDayEvent(start, null)) {
                                    // All-day events stay "upcoming" for their entire school-local day
                                    return endOfSchoolDay(start) >= now;
                                } else {
                                    const oneHourLater = new Date(start.getTime() + 60 * 60 * 1000);
                                    return oneHourLater >= now;
                                }
                            });
                            return upcomingEvents.length > 0 ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                                    {upcomingEvents.map((ev: EventItem) => (
                                        <div 
                                            key={ev.id} 
                                            className="card card-hover"
                                            onClick={() => navigate(`/events/${ev.id}`)} 
                                            style={{
                                                padding: isMobile ? '16px 18px' : '18px 24px', 
                                                display: 'flex', 
                                                flexWrap: 'wrap',
                                                justifyContent: 'space-between', 
                                                alignItems: 'center',
                                                gap: '12px',
                                                cursor: 'pointer', 
                                                background: '#FFFFFF',
                                            }}
                                        >
                                            <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                                                <div style={{ fontWeight: 800, fontSize: '1.1rem', marginBottom: '4px', color: 'var(--text-main)', fontFamily: 'var(--font-display)', overflowWrap: 'anywhere' }}>{ev.title}</div>
                                                <div style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                                                    {`${format(toSchoolTime(ev.date), 'EEEE, MMM do')} · ${formatEventTime(ev.date, ev.endDate, ev.tags)}`}
                                                </div>
                                            </div>
                                            <div style={{ color: 'var(--bcss-red)', fontWeight: 700, fontSize: '0.88rem', display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap', flexShrink: 0 }}>
                                                View Details <Sparkles size={14} />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <div style={{ padding: '36px', textAlign: 'center', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-lg)', border: '1px solid var(--border)' }}>
                                    <p style={{ color: 'var(--text-muted)', fontSize: '0.98rem' }}>There are no upcoming events currently scheduled for this club.</p>
                                </div>
                            );
                        })()}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};
