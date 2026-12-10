// Answers /api/:login and /icon/:file on Cloudflare. The public site in pages/ passes lookups here.
import { respond } from './github.js';

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const lookup = pathname.startsWith('/api/');

    // Every lookup spends the site's GitHub allowance, so each visitor gets a fair share. Icons don't count.
    if (lookup) {
      const { success } = await env.LOOKUPS.limit({ key: request.headers.get('cf-connecting-ip') ?? 'local' });
      if (!success) return Response.json({ error: 'That’s a lot of lookups. Wait a minute and try again.' }, { status: 429 });
    }

    const reply = await respond(pathname);
    if (lookup && reply.ok) reply.headers.set('cache-control', 'public, max-age=600');
    return reply;
  },
};
