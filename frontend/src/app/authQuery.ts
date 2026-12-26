import { QueryClient, useQuery } from '@tanstack/react-query'
import { ApiError, authApi } from '../lib/api'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: (failureCount, error) => {
        if (
          error instanceof ApiError &&
          (error.status === 401 || error.status === 403 || error.status === 404)
        ) {
          return false
        }
        return failureCount < 1
      },
    },
  },
})

export function useAuthSession() {
  return useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () => authApi.me(),
    staleTime: 60_000,
    retry: false,
  })
}
