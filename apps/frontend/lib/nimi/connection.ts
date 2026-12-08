import { createContext } from 'react';

export const ResumeConnection = createContext<'desktop' | 'connected' | 'reconnecting'>('desktop');
