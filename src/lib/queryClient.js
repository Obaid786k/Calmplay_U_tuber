import { QueryClient } from '@tanstack/react-query';
import { shouldRetry } from '@/lib/apiErrors';

export const queryKeys = {
  videos: (ids) => ['videos', [...ids].sort().join(',')],
  search: (q, region, safe) => ['search', q, region, safe],
  suggestions: (videoId, region) => ['suggestions', videoId, region],
  trending: (region) => ['trending', region],
};

// Memory cache only — API data is never persisted to disk.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10 * 60 * 1000,
      gcTime: 30 * 60 * 1000,
      refetchOnWindowFocus: false,
      retry: shouldRetry,
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
    },
  },
});
