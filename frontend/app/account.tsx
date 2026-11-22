'use client';
import { useEffect, useState } from 'react';
import { Github, LogIn, X } from 'lucide-react';
import { browserClient } from '../lib/supabase';

export function Account() {
  const [client] = useState(browserClient);
  const [email, setEmail] = useState('');
  const [user, setUser] = useState<string>();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (new URLSearchParams(location.search).get('auth') === 'failed') {
      setMessage('The sign-in link could not be verified. Request a new link.');
      setOpen(true);
    }
    if (!client) return;
    const { data } = client.auth.onAuthStateChange((_, session) => setUser(session ? session.user.email || 'Your account' : undefined));
    return () => data.subscription.unsubscribe();
  }, [client]);

  async function signIn(provider: 'email' | 'github') {
    if (!client) return;
    setBusy(true);
    setMessage('');
    const redirectTo = location.origin + '/auth/callback';
    try {
      const result = provider === 'github'
        ? await client.auth.signInWithOAuth({ provider, options: { redirectTo } })
        : await client.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo } });
      setMessage(result.error?.message || (provider === 'email' ? 'Check your inbox for a sign-in link. Open it in this browser.' : 'Opening GitHub…'));
    } catch {
      setMessage('Sign-in is temporarily unavailable.');
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button className="button account-button" onClick={() => setOpen(true)}><LogIn size={16}/>{user || 'Sign in'}</button>
    {open && <div className="modal-backdrop" onClick={() => setOpen(false)}>
      <section className="card modal" role="dialog" aria-modal="true" aria-label="Account" onClick={event => event.stopPropagation()}>
        <button className="icon-button modal-close" aria-label="Close account" onClick={() => setOpen(false)}><X size={20}/></button>
        <h2>{user ? 'Your account' : 'Sign in to CausalLens'}</h2>
        {user ? <><p>{user}</p><button className="button" onClick={async () => {
          const { error } = await client!.auth.signOut();
          if (error) setMessage(error.message); else location.assign('/');
        }}>Sign out</button></> : client ? <>
          <form onSubmit={event => { event.preventDefault(); void signIn('email'); }}>
            <label>Email address<input type="email" required value={email} onChange={event => setEmail(event.target.value)}/></label>
            <button className="button primary" disabled={busy}>Send sign-in link</button>
          </form>
          <button className="button" disabled={busy} onClick={() => void signIn('github')}><Github size={17}/> Continue with GitHub</button>
        </> : <p>Connect a Supabase project to enable email and GitHub sign-in.</p>}
        {message && <p role="status">{message}</p>}
      </section>
    </div>}
  </>;
}
