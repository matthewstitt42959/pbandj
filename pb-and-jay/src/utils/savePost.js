const pause = ms => new Promise(done => { setTimeout(done, ms); });

/**
 * Saves a post, or throws in words a player can act on. It never pretends.
 * Tries again while the server is away (it restarts with every update). The id is made here, so a
 * post that was saved but whose answer got lost is not saved twice.
 */
export async function savePost(campaignId, post, { request = fetch, token = localStorage.getItem('pb-and-jay-token'), waits = [1500, 3000, 5000] } = {}) {
  const body = JSON.stringify({ ...post, id: crypto.randomUUID() });
  for (let attempt = 0; ; attempt++) {
    const res = await request(`/api/campaigns/${campaignId}/posts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body,
    }).catch(() => null);
    const saved = res?.ok ? await res.json().catch(() => null) : null;
    if (saved?.id) return saved;
    if (res?.status === 401) throw new Error('Not saved: you are signed out. Copy your text, sign in and post it again.');
    if (res && !res.ok && res.status < 500) throw new Error('Not saved. The game would not accept that post.');
    if (attempt >= waits.length) throw new Error('Not saved: the game could not be reached. Your text is still here, so try again in a minute.');
    await pause(waits[attempt]);
  }
}
