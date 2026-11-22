import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { supabaseKey, supabaseUrl } from '../../../lib/supabase';

/** Exchange the PKCE code for a session and return to the same-origin workspace. */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  if (code && supabaseUrl && supabaseKey) {
    const jar = cookies();
    const client = createServerClient(supabaseUrl, supabaseKey, {
      cookies: {
        getAll: () => jar.getAll(),
        setAll: values => values.forEach(({ name, value, options }) => jar.set(name, value, options)),
      },
    });
    const { error } = await client.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL('/', request.url));
  }
  return NextResponse.redirect(new URL('/?auth=failed', request.url));
}
