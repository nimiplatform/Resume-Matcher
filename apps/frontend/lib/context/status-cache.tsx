'use client';

import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { ResumeConnection } from '@/lib/nimi/connection';
import { fetchSystemStatus, type SystemStatus } from '@/lib/api/config';

// Cache duration constants
const LLM_HEALTH_CHECK_INTERVAL = 30 * 60 * 1000; // 30 minutes
const STATUS_STALE_THRESHOLD = 5 * 60 * 1000; // 5 minutes for DB stats
interface CachedStatus {
  status: SystemStatus | null;
  lastFetched: number | null;
  lastLlmCheck: number | null;
  isLoading: boolean;
  isCheckingModel: boolean;
  error: string | null;
}

interface StatusCacheContextValue {
  // Cached data
  status: SystemStatus | null;
  isLoading: boolean;
  isCheckingModel: boolean;
  error: string | null;
  lastFetched: Date | null;

  // Actions
  refreshStatus: () => Promise<void>;
  refreshLlmHealth: () => Promise<void>;

  // Increment counters (for optimistic updates)
  incrementResumes: () => void;
  decrementResumes: () => void;
  incrementJobs: () => void;
  incrementImprovements: () => void;
  setHasMasterResume: (value: boolean) => void;
}

const StatusCacheContext = createContext<StatusCacheContextValue | null>(null);

export function StatusCacheProvider({ children }: { children: React.ReactNode }) {
  const [cache, setCache] = useState<CachedStatus>({
    status: null,
    lastFetched: null,
    lastLlmCheck: null,
    isLoading: true,
    isCheckingModel: true,
    error: null,
  });

  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const connection = useContext(ResumeConnection);
  const latestRequest = useRef<Promise<SystemStatus> | null>(null);

  const refresh = useCallback(
    async (full: boolean) => {
      if (connection === 'reconnecting') return;
      const request = fetchSystemStatus();
      latestRequest.current = request;
      setCache((prev) => ({
        ...prev,
        isLoading: full || prev.isLoading,
        isCheckingModel: true,
        error: null,
      }));
      try {
        const status = await request;
        if (request !== latestRequest.current) return;

        const now = Date.now();
        setCache((prev) => {
          // A model-only refresh must not undo optimistic changes to the resume list.
          const replace = full || prev.isLoading;
          return {
            status:
              replace || !prev.status
                ? status
                : {
                    ...prev.status,
                    llm_configured: status.llm_configured,
                    llm_healthy: status.llm_healthy,
                    status:
                      status.llm_healthy && prev.status.has_master_resume
                        ? 'ready'
                        : 'setup_required',
                  },
            lastFetched: replace || !prev.status ? now : prev.lastFetched,
            lastLlmCheck: now,
            isLoading: false,
            isCheckingModel: false,
            error: null,
          };
        });
      } catch (err) {
        if (request !== latestRequest.current) return;
        setCache((prev) => ({
          ...prev,
          isLoading: false,
          isCheckingModel: false,
          error: (err as Error).message || 'Failed to fetch status',
        }));
      }
    },
    [connection]
  );

  const refreshStatus = useCallback(() => refresh(true), [refresh]);
  const refreshLlmHealth = useCallback(() => refresh(false), [refresh]);

  // Counter update methods (optimistic updates)
  const incrementResumes = useCallback(() => {
    setCache((prev) => {
      if (!prev.status) return prev;
      return {
        ...prev,
        status: {
          ...prev.status,
          database_stats: {
            ...prev.status.database_stats,
            total_resumes: prev.status.database_stats.total_resumes + 1,
          },
        },
      };
    });
  }, []);

  const decrementResumes = useCallback(() => {
    setCache((prev) => {
      if (!prev.status) return prev;
      return {
        ...prev,
        status: {
          ...prev.status,
          database_stats: {
            ...prev.status.database_stats,
            total_resumes: Math.max(0, prev.status.database_stats.total_resumes - 1),
          },
        },
      };
    });
  }, []);

  const incrementJobs = useCallback(() => {
    setCache((prev) => {
      if (!prev.status) return prev;
      return {
        ...prev,
        status: {
          ...prev.status,
          database_stats: {
            ...prev.status.database_stats,
            total_jobs: prev.status.database_stats.total_jobs + 1,
          },
        },
      };
    });
  }, []);

  const incrementImprovements = useCallback(() => {
    setCache((prev) => {
      if (!prev.status) return prev;
      return {
        ...prev,
        status: {
          ...prev.status,
          database_stats: {
            ...prev.status.database_stats,
            total_improvements: prev.status.database_stats.total_improvements + 1,
          },
        },
      };
    });
  }, []);

  const setHasMasterResume = useCallback((value: boolean) => {
    setCache((prev) => {
      if (!prev.status) return prev;
      return {
        ...prev,
        status: {
          ...prev.status,
          has_master_resume: value,
          database_stats: {
            ...prev.status.database_stats,
            has_master_resume: value,
          },
        },
      };
    });
  }, []);

  // Initial fetch on mount
  useEffect(() => {
    void refreshStatus();

    return () => {
      latestRequest.current = null;
    };
  }, [refreshStatus]);

  useEffect(() => {
    const refreshOnReturn = () => {
      if (!document.hidden) void refreshLlmHealth();
    };
    window.addEventListener('focus', refreshOnReturn);
    document.addEventListener('nimi:slot-change', refreshOnReturn);
    document.addEventListener('visibilitychange', refreshOnReturn);
    return () => {
      window.removeEventListener('focus', refreshOnReturn);
      document.removeEventListener('nimi:slot-change', refreshOnReturn);
      document.removeEventListener('visibilitychange', refreshOnReturn);
    };
  }, [refreshLlmHealth]);

  // Set up periodic LLM health check (every 30 minutes)
  useEffect(() => {
    intervalRef.current = setInterval(() => {
      void refreshLlmHealth();
    }, LLM_HEALTH_CHECK_INTERVAL);

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, [refreshLlmHealth]);

  const value: StatusCacheContextValue = {
    status: cache.status,
    isLoading: cache.isLoading,
    isCheckingModel: connection === 'reconnecting' || cache.isCheckingModel,
    error: cache.error,
    lastFetched: cache.lastFetched ? new Date(cache.lastFetched) : null,
    refreshStatus,
    refreshLlmHealth,
    incrementResumes,
    decrementResumes,
    incrementJobs,
    incrementImprovements,
    setHasMasterResume,
  };

  return <StatusCacheContext.Provider value={value}>{children}</StatusCacheContext.Provider>;
}

export function useStatusCache() {
  const context = useContext(StatusCacheContext);
  if (!context) {
    throw new Error('useStatusCache must be used within a StatusCacheProvider');
  }
  return context;
}

/** The status cache, or null outside a StatusCacheProvider (for optional UI hints). */
export function useOptionalStatusCache() {
  return useContext(StatusCacheContext);
}

/**
 * Hook to check if status data is stale (older than threshold)
 */
export function useIsStatusStale(thresholdMs: number = STATUS_STALE_THRESHOLD): boolean {
  const { lastFetched } = useStatusCache();
  const [isStale, setIsStale] = useState(false);

  useEffect(() => {
    if (!lastFetched) {
      setIsStale(true);
      return;
    }

    const checkStale = () => {
      const elapsed = Date.now() - lastFetched.getTime();
      setIsStale(elapsed > thresholdMs);
    };

    checkStale();
    const interval = setInterval(checkStale, 60000); // Check every minute

    return () => clearInterval(interval);
  }, [lastFetched, thresholdMs]);

  return isStale;
}
