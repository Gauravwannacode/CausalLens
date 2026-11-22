import { browserClient } from './supabase';

export type Bin = { label: string; count: number };
export type Profile = { rows: number; columns: {name: string; kind: string; missing: number; distribution: Bin[]}[] };
export type Dataset = { name: string; path?: string };

export async function apiResponse(endpoint: string, body?: object, authenticated = false): Promise<Response> {
  const headers: Record<string,string> = {};
  if (authenticated) {
    const session = (await browserClient()?.auth.getSession())?.data.session;
    if (!session) throw new Error('Sign in to work with your own datasets.');
    headers.Authorization = 'Bearer ' + session.access_token;
  }
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch((process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000') + endpoint, {
    method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body), cache: 'no-store',
  }).catch(() => { throw new Error('The analysis service is unavailable. Check the backend connection and try again.'); });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(typeof error?.detail === 'string' ? error.detail : 'The request could not be completed.');
  }
  return response;
}

export async function api<T>(endpoint: string, body?: object, authenticated = false): Promise<T> {
  const response = await apiResponse(endpoint, body, authenticated);
  return response.json() as Promise<T>;
}

export function loadProfile(dataset: Dataset): Promise<Profile> {
  return api('/profile' + (dataset.path ? '?path=' + encodeURIComponent(dataset.path) : ''), undefined, !!dataset.path);
}
