# clickora-lander-edge

Worker Cloudflare para **hosting isolado** de landers (fora do projecto Vercel partilhado).

## Deploy

```bash
cd edge/lander-worker
npx wrangler secret put ORIGIN_API_BASE
# valor: https://clickora-production.up.railway.app/api
npx wrangler deploy
```

No dashboard Cloudflare → Workers → este worker → **Custom Domains** / Routes: ligar `landers.dclickora.com` e, por afiliado, o hostname isolado (ou CNAME do afiliado para `landers.dclickora.com` com SSL no proxy CF).

Variável na API Railway: `ISOLATED_LANDER_CNAME=landers.dclickora.com`.
