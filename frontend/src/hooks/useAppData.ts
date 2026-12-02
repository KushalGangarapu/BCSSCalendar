import { useContext } from 'react';
import { DataContext } from '../context/dataContextDef';

export const useAppData = () => {
    const context = useContext(DataContext);
    if (!context) {
        throw new Error('useAppData must be used within a DataProvider');
    }
    return context;
};
