import { createContext } from 'react';

export interface EventItem {
    id: string;
    title: string;
    date: string;
    endDate?: string | null;
    description?: string | null;
    clubId?: string | null;
    recurring?: string | null;
    seriesId?: string | null;
    tags?: string[];
    club?: { id: string; name: string; category?: string; imageUrl?: string };
}

export interface ClubItem {
    id: string;
    name: string;
    category: string;
    description?: string | null;
    instagram?: string | null;
    discord?: string | null;
    imageUrl?: string | null;
    isFeatured?: boolean;
    events?: EventItem[];
}

export interface CategoryItem {
    name: string;
    color: string;
}

export interface MetricsData {
    pageVisits?: number;
    clubCount?: number;
    eventCount?: number;
    archivedEventCount?: number;
}

export interface DataContextType {
    events: EventItem[];
    clubs: ClubItem[];
    categories: CategoryItem[];
    metrics: MetricsData;
    loading: boolean;
    hasSynced: boolean;
    archivedEventCount: number;
    archiveCutoff: string | null;
    archivedLoaded: boolean;
    loadingArchived: boolean;
    loadArchivedEvents: () => Promise<void>;
    refreshData: (resource?: string) => Promise<void>;
    addOptimisticEvent: (event: EventItem) => void;
    updateOptimisticEvent: (event: EventItem) => void;
    deleteOptimisticEvent: (id: string) => void;
    addOptimisticClub: (club: ClubItem) => void;
    updateOptimisticClub: (club: ClubItem) => void;
    deleteOptimisticClub: (id: string) => void;
}

export const DataContext = createContext<DataContextType | null>(null);
