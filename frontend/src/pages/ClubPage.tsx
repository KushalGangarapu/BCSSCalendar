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
                <button onClick={() => navigate('/clubs')} className="btn btn-ghost" style={{ marginBottom: '24px', display: 'flex', alignItems: 'center', gap: '8px', paddingLeft: 0 }}>
                    <ArrowLeft size={18} /> Back to Directory
                </button>

                {/* Cover Media Banner */}
                <div style={{
                    borderRadius: 'var(--radius-xl)', 
                    overflow: 'hidden', 
                    marginBottom: '28px',
                    width: '100%',
                    aspectRatio: '21 / 9',
                    border: '1px solid var(--border)',
                    boxShadow: 'var(--shadow-sm)',
                    position: 'relative',
                    background: 'var(--bg-secondary)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    textAlign: 'center',
                }}>
                    {club.imageUrl ? (
                        <img 
                            src={club.imageUrl} 
                            alt={club.name} 
                            loading="lazy" 
                            decoding="async" 
                            style={{
                                width: '100%', 
                                height: '100%',
                                objectFit: 'cover',
                                objectPosition: 'center',
                                display: 'block'
                            }} 
                        />
                    ) : (
                        <span style={{
                            fontSize: isMobile ? '1.8rem' : '2.4rem',
                            fontWeight: 900,
                            fontFamily: 'var(--font-display)',
                            color: '#334155',
                            textAlign: 'center',
                            lineHeight: 1.2,
                            letterSpacing: '-0.02em',
                            maxWidth: '90%',
                            padding: '36px 24px',
                        }}>
                            {club.name}
                        </span>
                    )}
                </div>

                <div className="card" style={{ padding: '40px', position: 'relative', background: '#FFFFFF' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
                        <span className="pill" style={{ fontSize: '0.8rem', padding: '6px 16px', background: categoryColor, color: '#FFFFFF', fontWeight: 800 }}>
                            {club.category}
                        </span>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '24px', gap: '16px' }}>
                        <h1 style={{ fontSize: 'clamp(1.75rem, 3.8vw, 2.75rem)', fontWeight: 900, fontFamily: 'var(--font-display)', margin: 0, lineHeight: 1.1, color: 'var(--text-main)' }}>
                            {club.name}
                        </h1>
                        <button
                            onClick={toggleFollow}
                            className={`btn ${isFollowed ? 'btn-red' : 'btn-outline'}`}
                            style={{ gap: '8px', paddingInline: '22px' }}
                        >
                            <Heart size={18} fill={isFollowed ? 'currentColor' : 'none'} />
                            {isFollowed ? 'Following Club' : 'Follow Club'}
                        </button>
                    </div>

                    {/* Social links */}
                    {(() => {
                        const rawInstagram = normalizeSocialUrl(club.instagram, 'instagram');
                        const rawDiscord = normalizeSocialUrl(club.discord, 'discord');
                        const instagramUrl = rawInstagram && isSafeUrl(rawInstagram) ? rawInstagram : null;
                        const discordUrl = rawDiscord && isSafeUrl(rawDiscord) ? rawDiscord : null;

                        if (!instagramUrl && !discordUrl) return null;

                        return (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', marginBottom: '36px', paddingBottom: '32px', borderBottom: '1px solid var(--border)' }}>
                                {instagramUrl && (
                                    <a 
                                        href={instagramUrl} 
                                        target="_blank" 
                                        rel="noopener noreferrer" 
                                        className="btn btn-outline"
                                        style={{ padding: '10px 18px', fontSize: '0.9rem' }}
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
                                        style={{ padding: '10px 18px', fontSize: '0.9rem' }}
                                    >
                                        <MessageSquare size={16} style={{ color: 'var(--bcss-red)' }} /> Discord Community
                                    </a>
                                )}
                            </div>
                        );
                    })()}

                    <div style={{ marginBottom: '44px' }}>
                        <h3 style={{ fontSize: '1.3rem', fontWeight: 800, fontFamily: 'var(--font-display)', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-main)' }}>
                            <Users size={20} style={{ color: 'var(--bcss-red)' }} /> About {club.name}
                        </h3>
                        <p style={{ fontSize: '1.08rem', lineHeight: 1.7, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>
                            {club.description}
                        </p>
                    </div>

                    <div>
                        <h3 style={{ fontSize: '1.3rem', fontWeight: 800, fontFamily: 'var(--font-display)', marginBottom: '18px', display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-main)' }}>
                            <Calendar size={20} style={{ color: 'var(--bcss-red)' }} /> Upcoming Club Events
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
                                                padding: '18px 24px', 
                                                display: 'flex', 
                                                justifyContent: 'space-between', 
                                                alignItems: 'center',
                                                cursor: 'pointer', 
                                                background: '#FFFFFF',
                                            }}
                                        >
                                            <div>
                                                <div style={{ fontWeight: 800, fontSize: '1.1rem', marginBottom: '4px', color: 'var(--text-main)', fontFamily: 'var(--font-display)' }}>{ev.title}</div>
                                                <div style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                                                    {`${format(toSchoolTime(ev.date), 'EEEE, MMM do')} · ${formatEventTime(ev.date, ev.endDate, ev.tags)}`}
                                                </div>
                                            </div>
                                            <div style={{ color: 'var(--bcss-red)', fontWeight: 700, fontSize: '0.88rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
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
    );
};
