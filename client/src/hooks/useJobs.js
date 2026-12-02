import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api';

export function useJobs({ minScore = '', search = '' } = {}) {
  const params = new URLSearchParams();
  if (minScore !== '' && minScore !== null) params.set('minScore', minScore);
  if (search.trim()) params.set('search', search.trim());
  const qs = params.toString();

  return useQuery({
    queryKey: ['jobs', { minScore, search }],
    queryFn: () => apiFetch(`/api/jobs${qs ? `?${qs}` : ''}`),
    refetchInterval: 60_000,
  });
}

export function useStats() {
  return useQuery({
    queryKey: ['stats'],
    queryFn: () => apiFetch('/api/stats'),
    refetchInterval: 60_000,
  });
}

export function useUpdateJob() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, updates }) =>
      apiFetch(`/api/jobs/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(updates),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['stats'] });
    },
  });
}

export function useJobDrafts(jobId) {
  return useQuery({
    queryKey: ['drafts', jobId],
    queryFn: () => apiFetch(`/api/jobs/${jobId}/drafts`),
    enabled: Boolean(jobId),
  });
}

export function useUpdateDrafts() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, drafts }) =>
      apiFetch(`/api/jobs/${id}/drafts`, {
        method: 'PATCH',
        body: JSON.stringify(drafts),
      }),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['drafts', variables.id] });
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
  });
}

export function useTailorJob() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id) =>
      apiFetch(`/api/jobs/${id}/tailor`, {
        method: 'POST',
      }),
    onSuccess: (_data, id) => {
      queryClient.invalidateQueries({ queryKey: ['drafts', id] });
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
  });
}

export function useApplyJob() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id) =>
      apiFetch(`/api/jobs/${id}/apply`, {
        method: 'POST',
      }),
    onSuccess: (_data, id) => {
      queryClient.invalidateQueries({ queryKey: ['drafts', id] });
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['stats'] });
    },
  });
}
